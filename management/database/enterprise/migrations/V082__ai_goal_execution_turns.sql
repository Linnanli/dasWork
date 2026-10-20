-- A Goal execution owns one generation and credential scope across native turns.
-- Old signed preparations remain TURN; first activation and every original outcome stay immutable.
alter table enterprise_ai_generation_preparation add column execution_mode varchar(8) not null default 'TURN'
    check(execution_mode in ('TURN','GOAL'));
create function enterprise_ai_generation_execution_mode_guard() returns trigger language plpgsql as $$
begin
    if new.execution_mode is distinct from coalesce((select intent->>'executionMode' from enterprise_ai_generation_challenge where operation_id=new.operation_id),'TURN')
    then raise exception 'GENERATION_EXECUTION_MODE_SOURCE_INVALID'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_execution_mode_origin before insert on enterprise_ai_generation_preparation
    for each row execute function enterprise_ai_generation_execution_mode_guard();

-- Additional actual turns are admitted by the existing signed request confirmation.
-- This table grants no new credential, lease, budget or task version.
create table enterprise_ai_goal_turn_activation (
    task_id uuid not null,
    generation bigint not null,
    native_thread_id varchar(128) not null,
    native_turn_id varchar(128) not null,
    hold_id uuid not null unique references enterprise_ai_native_request_hold(id),
    confirmation_hash varchar(64) not null check(confirmation_hash ~ '^[0-9a-f]{64}$'),
    activated_at timestamptz not null default clock_timestamp(),
    primary key(task_id,generation,native_turn_id),
    unique(task_id,native_thread_id,native_turn_id),
    foreign key(task_id,generation) references enterprise_ai_native_turn_activation(task_id,generation)
);
create trigger enterprise_ai_goal_turn_activation_control before insert on enterprise_ai_goal_turn_activation
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_goal_turn_activation_immutable before update or delete on enterprise_ai_goal_turn_activation
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_goal_turn_activation_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        where h.id=new.hold_id and h.state='CONFIRMED' and h.confirmation_hash=new.confirmation_hash
            and p.execution_mode='GOAL' and h.task_id=new.task_id and h.generation=new.generation
            and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id
            and a.native_thread_id=h.native_thread_id and a.native_turn_id<>h.native_turn_id
            and enterprise_ai_native_turn_hold_source_is_current(h.id,false))
        or exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.thread_id=new.native_thread_id and g.native_turn_id=new.native_turn_id)
        or exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=new.task_id and h.generation=new.generation
            and h.native_turn_id<>new.native_turn_id and h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN'))
    then raise exception 'GOAL_TURN_ACTIVATION_SOURCE_INVALID'; end if;
    new.activated_at=clock_timestamp();return new;
end $$;
create trigger enterprise_ai_goal_turn_activation_origin before insert on enterprise_ai_goal_turn_activation
    for each row execute function enterprise_ai_goal_turn_activation_guard();




create or replace function enterprise_ai_native_turn_hold_source_is_current(hold uuid,active boolean) returns boolean language sql volatile as $$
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
        and not exists(select 1 from enterprise_ai_generation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
        and not exists(select 1 from enterprise_ai_goal_turn_activation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.native_thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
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
        and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and enterprise_ai_native_execution_key_is_current(c.id)
        and ((not active and l.sequence=1 and (h.owner->>'taskVersion')=p.task_version::text
                and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
            or ((active or p.execution_mode='GOAL') and a.hold_id is not null and g.state='RUNNING' and g.native_turn_id=a.native_turn_id
                and (h.native_turn_id=a.native_turn_id or (p.execution_mode='GOAL' and (not active or exists(
                    select 1 from enterprise_ai_goal_turn_activation ga where ga.task_id=p.task_id and ga.generation=p.generation
                        and ga.native_thread_id=h.native_thread_id and ga.native_turn_id=h.native_turn_id))))
                and g.thread_id=a.native_thread_id
                and t.state='RUNNING' and t.version=a.task_version_after
                and (h.owner->>'taskVersion')=(case when h.id=a.hold_id then a.task_version_before else a.task_version_after end)::text
                and exists(select 1 from enterprise_ai_binding b where b.id=p.binding_id and b.state='ACTIVE')
                and exists(select 1 from enterprise_ai_control_state cs where cs.instance_id=1 and cs.policy_epoch=p.policy_epoch and cs.catalog_version=p.catalog_version)
                and exists(select 1 from sys_user u where u.user_id=p.runtime_actor_id and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                and exists(select 1 from enterprise_ai_model m where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision and m.active_release_id is not null)
                and not exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)))
    );
$$;

create or replace function enterprise_ai_generation_lifecycle_source_is_owned(operation uuid) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_generation_lifecycle_challenge c
        join enterprise_ai_generation_preparation p on p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_desktop_session s on s.ref=c.session_ref
        where c.operation_id=operation and enterprise_ai_generation_lifecycle_owner_current(c) and p.runtime_actor_id=c.actor_id
            and g.thread_id=c.intent->>'nativeThreadId'
            and (c.intent->>'nativeTurnId' is null or g.native_turn_id is null or g.native_turn_id=c.intent->>'nativeTurnId'
                or (p.execution_mode='GOAL' and exists(select 1 from enterprise_ai_goal_turn_activation ga where ga.task_id=p.task_id and ga.generation=p.generation
                    and ga.native_thread_id=g.thread_id and ga.native_turn_id=c.intent->>'nativeTurnId')))
            and (c.intent->>'action'='STOP' or (p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id and p.runtime_auth_version=s.auth_version)));
$$;

create or replace function enterprise_ai_generation_closure_source_valid(operation uuid) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_generation_closure_challenge c
        join enterprise_ai_generation_preparation p on p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_native_credential k on k.id=p.credential_id
        join enterprise_ai_native_delivery d on d.id=p.delivery_id
        join enterprise_ai_generation_lifecycle_challenge lc on lc.operation_id=c.lifecycle_operation_id
        join enterprise_ai_generation_lifecycle_receipt lr on lr.operation_id=lc.operation_id
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        where c.operation_id=operation and c.consumed_at is not null and c.expires_at>clock_timestamp()
        and enterprise_ai_generation_closure_owner_current(c) and p.runtime_actor_id=c.actor_id
        and p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id
        and p.runtime_key_fingerprint=(select key_fingerprint from enterprise_ai_execution_instance where id=c.execution_instance_id)
        and lc.task_id=c.task_id and lc.generation=c.generation and lc.preparation_operation_id=p.operation_id
        and lc.session_ref=c.session_ref and lc.execution_instance_id=c.execution_instance_id and lc.actor_id=c.actor_id
        and lc.consumed_at is not null and lr.state='ACCEPTED' and lc.intent->>'action'='NATIVE_TERMINAL'
        and lc.intent->>'nativeThreadId'=c.intent->>'nativeThreadId' and lc.intent->>'nativeTurnId'=c.intent->>'nativeTurnId'
        and lc.intent->>'nativeResult'=c.intent->>'nativeResult' and g.thread_id=c.intent->>'nativeThreadId'
        and k.contract_version='LITELLM_NATIVE_V1' and k.send_started_at is not null and k.native_fingerprint is not null
        and k.binding_id=p.binding_id and k.lease_id=p.lease_id and k.task_id=p.task_id and k.generation=p.generation
        and k.delivery_id=d.id and d.credential_id=k.id and d.claimed_at is not null
        and k.session_ref=p.runtime_session_ref and k.execution_instance_id=p.runtime_execution_instance_id
        and ((a.task_id is not null and a.preparation_operation_id=p.operation_id and a.native_thread_id=g.thread_id
                and g.native_turn_id=a.native_turn_id and (a.native_turn_id=c.intent->>'nativeTurnId' or
                    (p.execution_mode='GOAL' and exists(select 1 from enterprise_ai_goal_turn_activation ga
                        join enterprise_ai_native_request_hold gh on gh.id=ga.hold_id
                        where ga.task_id=p.task_id and ga.generation=p.generation and ga.native_thread_id=g.thread_id
                            and ga.native_turn_id=c.intent->>'nativeTurnId' and gh.confirmation_hash=ga.confirmation_hash and gh.send_claimed_at is not null)))
                and a.task_version_before=p.task_version and a.task_version_after=c.expected_version
                and exists(select 1 from enterprise_ai_native_request_hold h where h.id=a.hold_id and h.task_id=c.task_id and h.generation=c.generation
                    and h.credential_id=k.id and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.confirmation_hash=a.confirmation_hash
                    and h.native_thread_id=g.thread_id and h.native_turn_id=a.native_turn_id)
                and (c.intent->>'nativeResult'<>'COMPLETED' or exists(select 1 from enterprise_ai_native_request_hold h where h.id=a.hold_id and h.send_claimed_at is not null)))
            or (a.task_id is null and c.intent->>'nativeResult' in ('FAILED','INTERRUPTED') and c.expected_version=p.task_version
                and (g.native_turn_id is null or g.native_turn_id=c.intent->>'nativeTurnId')
                and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=c.task_id and h.generation=c.generation and h.send_claimed_at is not null))))
$$;

create or replace function enterprise_ai_generation_closure_operations_clear(operation uuid) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_generation_closure_challenge c where c.operation_id=operation
        and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=c.task_id and
            (h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN') or (h.generation=c.generation and h.send_claimed_at is not null
                and (h.native_thread_id<>c.intent->>'nativeThreadId' or (h.native_turn_id<>c.intent->>'nativeTurnId' and not exists(
                    select 1 from enterprise_ai_generation_preparation p join enterprise_ai_native_turn_activation a using(task_id,generation)
                    where p.task_id=c.task_id and p.generation=c.generation and p.execution_mode='GOAL'
                        and (h.native_turn_id=a.native_turn_id or exists(select 1 from enterprise_ai_goal_turn_activation ga
                            where ga.task_id=p.task_id and ga.generation=p.generation and ga.native_turn_id=h.native_turn_id))))))))
        and not exists(select 1 from enterprise_ai_request r where r.task_id=c.task_id and r.generation=c.generation)
        and not exists(select 1 from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where r.task_id=c.task_id and a.dispatch_state in ('RESERVED','DISPATCHED','UNKNOWN'))
        and not exists(select 1 from enterprise_ai_task_generation_clock k where k.task_id=c.task_id and k.generation<>c.generation and k.state<>'CLOSED'))
$$;

create or replace function enterprise_ai_generation_closure_complete() returns trigger language plpgsql as $$
declare c enterprise_ai_generation_closure_challenge;
begin
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=new.operation_id;
    if new.state='ACCEPTED' and (not enterprise_ai_generation_closure_source_valid(new.operation_id) or not enterprise_ai_generation_closure_operations_clear(new.operation_id)
        or not exists(select 1 from enterprise_ai_generation g join enterprise_ai_task t on t.id=g.task_id
            join enterprise_ai_task_generation_clock k on k.task_id=g.task_id and k.generation=g.generation
            where g.task_id=c.task_id and g.generation=c.generation and g.state='CLOSED' and (g.native_turn_id=c.intent->>'nativeTurnId' or exists(select 1 from enterprise_ai_generation_preparation p
                join enterprise_ai_goal_turn_activation ga using(task_id,generation) where p.task_id=g.task_id and p.generation=g.generation
                    and p.execution_mode='GOAL' and ga.native_thread_id=g.thread_id and ga.native_turn_id=c.intent->>'nativeTurnId'))
            and g.thread_id=c.intent->>'nativeThreadId' and t.state='CLOSED' and t.version=c.expected_version+1
            and k.state='CLOSED' and k.closure_operation_id=new.operation_id and k.closed_at=new.created_at))
    then raise exception 'CLOSURE_EXACT_EFFECTS_REQUIRED'; end if;
    return null;
end $$;
