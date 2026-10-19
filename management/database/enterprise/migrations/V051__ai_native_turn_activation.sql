-- Real-turn activation is a distinct immutable fact, separate from the original PREPARED receipt.
-- This migration provides no runtime/process/logical-request issuer or HTTP authority.
create table enterprise_ai_native_turn_activation (
    task_id uuid not null,
    generation bigint not null,
    preparation_operation_id uuid not null unique references enterprise_ai_generation_preparation(operation_id),
    hold_id uuid not null unique references enterprise_ai_native_request_hold(id),
    task_version_before bigint not null check(task_version_before>1),
    task_version_after bigint not null check(task_version_after=task_version_before+1),
    native_thread_id varchar(128) not null,
    native_turn_id varchar(128) not null,
    confirmation_hash char(64) not null check(confirmation_hash ~ '^[0-9a-f]{64}$'),
    activated_at timestamptz not null default clock_timestamp(),
    primary key(task_id,generation),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation)
);
create trigger enterprise_ai_native_turn_activation_control before insert on enterprise_ai_native_turn_activation
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_turn_activation_immutable before update or delete on enterprise_ai_native_turn_activation
    for each row execute function enterprise_ai_reject_snapshot_mutation();

-- Checks the frozen original Owner against actual PG sources; process generation/logical ID still need the caller's independent Authority.
create function enterprise_ai_native_turn_hold_source_is_current(hold uuid,active boolean) returns boolean language sql volatile as $$
    with moment as materialized(select clock_timestamp() now)
    select exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_native_credential c on c.id=p.credential_id
        join enterprise_ai_native_delivery d on d.id=p.delivery_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        cross join moment
        where h.id=hold and h.state in ('CONFIRMED','SEND_CLAIMED') and h.expires_at>moment.now
        and h.credential_id=p.credential_id and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.native_thread_id=g.thread_id
        and c.contract_version='LITELLM_NATIVE_V1' and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED'
        and c.native_expires_at>moment.now and c.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
        and d.credential_id=c.id and c.delivery_id=d.id and c.binding_id=p.binding_id and c.lease_id=p.lease_id
        and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
        and l.binding_id=p.binding_id and l.task_id=p.task_id and l.generation=p.generation and l.state='LIVE'
        and l.policy_epoch=p.policy_epoch and l.expires_at>moment.now and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
        and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>moment.now
        and exists(select 1 from enterprise_instance i join enterprise_ai_desktop_identity di on di.instance_id=i.id where i.id=1 and i.state='READY' and di.public_id=p.runtime_enterprise_id)
        and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
        and (h.owner->>'enterpriseId')=p.runtime_enterprise_id::text and (h.owner->>'credentialId')=c.id::text
        and (h.owner->>'logicalRequestId')=h.logical_request_id::text and (h.owner->>'taskId')=p.task_id::text
        and (h.owner->>'generation')=p.generation::text and (h.owner->>'authVersion')=p.runtime_auth_version::text
        and (h.owner->>'policyEpoch')=p.policy_epoch::text and (h.owner->>'bindingId')=p.binding_id::text
        and (h.owner->>'leaseId')=p.lease_id::text and (h.owner->>'leaseSequence')=l.sequence::text
        and (h.owner->>'sessionRef')=p.runtime_session_ref::text and (h.owner->>'executionInstanceId')=p.runtime_execution_instance_id::text
        and (h.owner->>'nativeThreadId')=g.thread_id and (h.owner->>'nativeKeyFingerprint')=c.native_fingerprint
        and (h.owner->>'proofKeyFingerprint')=p.runtime_key_fingerprint and (h.owner->>'publicKey')=e.public_key
        and (h.owner->>'expiresAt')::timestamptz<=least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at)
        and p.runtime_qualified_at<=moment.now and p.runtime_expires_at>moment.now
        and enterprise_ai_native_execution_key_is_current(c.id)
        and ((not active and l.sequence=1 and (h.owner->>'taskVersion')=p.task_version::text
                and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
            or (active and a.hold_id is not null and g.state='RUNNING' and g.native_turn_id=a.native_turn_id
                and h.native_turn_id=a.native_turn_id and g.thread_id=a.native_thread_id
                and t.state='RUNNING' and t.version=a.task_version_after
                and (h.owner->>'taskVersion')=(case when h.id=a.hold_id then a.task_version_before else a.task_version_after end)::text
                and exists(select 1 from enterprise_ai_binding b where b.id=p.binding_id and b.state='ACTIVE')
                and exists(select 1 from enterprise_ai_control_state cs where cs.instance_id=1 and cs.policy_epoch=p.policy_epoch and cs.catalog_version=p.catalog_version)
                and exists(select 1 from sys_user u where u.user_id=p.runtime_actor_id and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                and exists(select 1 from enterprise_ai_model m where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision and m.active_release_id is not null)
                and not exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)))
    );
$$;

create function enterprise_ai_native_turn_activation_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_native_request_hold h join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        where h.id=new.hold_id and h.state='CONFIRMED' and h.task_id=new.task_id and h.generation=new.generation
        and p.operation_id=new.preparation_operation_id and p.task_version=new.task_version_before
        and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id and h.confirmation_hash=new.confirmation_hash)
        or not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,false)
    then raise exception 'NATIVE_TURN_ACTIVATION_SOURCE_UNAVAILABLE'; end if;
    new.activated_at=clock_timestamp();return new;
end $$;
create trigger enterprise_ai_native_turn_activation_origin before insert on enterprise_ai_native_turn_activation
    for each row execute function enterprise_ai_native_turn_activation_guard();

create or replace function enterprise_ai_prepared_generation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='INSERT' and new.state='PREPARED' then
        if new.generation<>1 or new.thread_id is null or new.native_turn_id is not null
            or not exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            or not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id)
        then raise exception 'GENERATION_PREPARATION_SOURCE_REQUIRED'; end if;
    elsif tg_op='UPDATE' and (old.state='PREPARED' or new.state='PREPARED') then
        if (to_jsonb(new)-array['state','native_turn_id'])<>(to_jsonb(old)-array['state','native_turn_id']) or old.state<>'PREPARED' or new.state<>'RUNNING' or old.native_turn_id is not null or new.native_turn_id is null
            or not exists(select 1 from enterprise_ai_native_turn_activation a where a.task_id=new.task_id and a.generation=new.generation
                and a.native_thread_id=new.thread_id and a.native_turn_id=new.native_turn_id
                and enterprise_ai_native_turn_hold_source_is_current(a.hold_id,false))
        then raise exception 'GENERATION_ACTIVATION_UNAVAILABLE'; end if;
    elsif tg_op='UPDATE' and exists(select 1 from enterprise_ai_native_turn_activation a where a.task_id=new.task_id and a.generation=new.generation) then
        if (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') or new.state not in ('RUNNING','STOPPING','CLOSED') or (old.state='STOPPING' and new.state not in ('STOPPING','CLOSED')) or (old.state='CLOSED' and new.state<>'CLOSED')
        then raise exception 'NATIVE_TURN_CANNOT_REOPEN'; end if;
    end if;
    return new;
end $$;

create function enterprise_ai_native_turn_activation_complete() returns trigger language plpgsql as $$
begin
    if not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,true)
        or not exists(select 1 from enterprise_ai_native_request_hold h where h.id=new.hold_id and h.state='CONFIRMED'
            and h.confirmation_hash=new.confirmation_hash)
    then raise exception 'NATIVE_TURN_ACTIVATION_INCOMPLETE'; end if;
    perform enterprise_ai_require_task_call_room(new.task_id,new.generation,0,false);
    return null;
end $$;
create constraint trigger enterprise_ai_native_turn_activation_complete after insert on enterprise_ai_native_turn_activation
    deferrable initially deferred for each row execute function enterprise_ai_native_turn_activation_complete();
