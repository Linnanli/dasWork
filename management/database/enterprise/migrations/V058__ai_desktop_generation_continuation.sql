-- Fresh signed later generations retain the same task, original policy and all unresolved usage.
-- Accepted closure proves the original plain-text activity boundary, never upstream stop or money settlement.
create unique index enterprise_ai_generation_distinct_native_turn on enterprise_ai_generation(task_id,thread_id,native_turn_id) where native_turn_id is not null;

alter table enterprise_ai_generation_preparation drop constraint enterprise_ai_generation_preparation_generation_check;
alter table enterprise_ai_generation_preparation add constraint enterprise_ai_generation_preparation_generation_check check(generation>0 and generation<9223372036854775807);
alter table enterprise_ai_generation_preparation add column predecessor_closure_operation_id uuid references enterprise_ai_generation_closure_receipt(operation_id);
alter table enterprise_ai_generation_preparation add constraint enterprise_ai_generation_predecessor check(
    (generation=1 and predecessor_closure_operation_id is null) or (generation>1 and predecessor_closure_operation_id is not null));
alter table enterprise_ai_generation_control_receipt drop constraint enterprise_ai_generation_control_outcome;
alter table enterprise_ai_generation_control_receipt add constraint enterprise_ai_generation_control_outcome check(
    (state='PREPARED' and error_code is null and http_status=200 and generation is not null and generation>0 and generation<9223372036854775807)
    or (state='REJECTED' and generation is null and http_status in (409,503) and error_code is not null and error_code in
        ('RUNTIME_NOT_QUALIFIED','RUNTIME_QUALIFICATION_UNAVAILABLE','TASK_VERSION_CONFLICT','TASK_NOT_READY','GENERATION_ACTIVE',
         'MODEL_RESELECT_REQUIRED','GENERATION_RECOVERY_UNAVAILABLE','GENERATION_PREPARATION_UNAVAILABLE',
         'TASK_LIMITS_NOT_CONFIGURED','TASK_COUNTERS_UNAVAILABLE','TASK_PRIOR_EXECUTION_UNRESOLVED',
         'TASK_CALL_LIMIT_EXCEEDED','TASK_FAILURE_LIMIT_EXCEEDED','TASK_ACTIVE_TIME_LIMIT_EXCEEDED')));

-- Historical immutable closure receipts may outlive their old sessions and leases. They are not new admission grants.
-- The candidate generation itself may already exist while preparation/pointer constraint triggers verify this chain.
create function enterprise_ai_generation_prior_closed(task uuid,next_generation bigint,native_thread text)
returns boolean language sql volatile as $$
    select next_generation>1 and next_generation<9223372036854775807
        and (select count(*) from enterprise_ai_generation where task_id=task and generation<next_generation)=next_generation-1
        and not exists(select 1 from enterprise_ai_generation where task_id=task and generation>next_generation)
        and not exists(select 1 from enterprise_ai_task_generation_clock where task_id=task and generation>next_generation)
        and not exists(select 1 from enterprise_ai_generation g
            left join enterprise_ai_task_generation_clock k on k.task_id=g.task_id and k.generation=g.generation
            left join enterprise_ai_generation_closure_receipt r on r.operation_id=k.closure_operation_id
            where g.task_id=task and g.generation<next_generation and (g.state<>'CLOSED' or g.thread_id is distinct from native_thread
                or k.state is distinct from 'CLOSED' or k.native_thread_id is distinct from g.thread_id
                or r.state is distinct from 'ACCEPTED' or r.task_id is distinct from g.task_id or r.generation is distinct from g.generation
                or k.closed_at is distinct from r.created_at))
        and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=task and h.generation<next_generation
            and h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN'))
        and not exists(select 1 from enterprise_ai_attempt a join enterprise_ai_request q on q.id=a.request_id
            where q.task_id=task and q.generation<next_generation and a.dispatch_state in ('RESERVED','DISPATCHED','UNKNOWN'))
$$;

create or replace function enterprise_ai_task_pointer_guard() returns trigger language plpgsql as $$
declare expected bigint; thread varchar(128);
begin
    if tg_op='DELETE' then raise exception 'TASK_EXECUTION_POINTER_RETAINED'; end if;
    if tg_op='INSERT' then
        if new.generation is not null or new.native_thread_id is not null or new.version<>1 then raise exception 'TASK_EXECUTION_POINTER_INITIAL_INVALID'; end if;
    else
        if new.task_id<>old.task_id or new.version<>old.version+1 then raise exception 'TASK_EXECUTION_POINTER_IMMUTABLE'; end if;
        select max(generation) into expected from enterprise_ai_task_generation_clock where task_id=new.task_id;
        select native_thread_id into thread from enterprise_ai_task_generation_clock where task_id=new.task_id and generation=expected;
        if expected is null or new.generation is distinct from expected or new.native_thread_id is distinct from thread
            or (old.generation is null and (expected<>1 or old.version<>1))
            or (old.generation is not null and (expected<>old.generation+1 or old.version<>old.generation+1
                or not enterprise_ai_generation_prior_closed(new.task_id,expected,thread)))
            or new.version<>new.generation+1 then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $$;

create or replace function enterprise_ai_task_generation_tracking() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id) then return new; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.thread_id is null or new.state not in ('PREPARED','READY','RUNNING')
            or (new.generation=1 and (exists(select 1 from enterprise_ai_task_generation_clock where task_id=new.task_id)
                or not exists(select 1 from enterprise_ai_task_execution_pointer where task_id=new.task_id and generation is null and version=1)))
            or (new.generation>1 and (new.state<>'PREPARED' or not enterprise_ai_generation_prior_closed(new.task_id,new.generation,new.thread_id)
                or not exists(select 1 from enterprise_ai_task_execution_pointer where task_id=new.task_id and generation=new.generation-1 and version=new.generation)))
        then raise exception 'TASK_PRIOR_EXECUTION_UNRESOLVED'; end if;
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            and not exists(select 1 from enterprise_ai_task_thread where task_id=new.task_id and native_thread_id=new.thread_id)
        then raise exception 'TASK_THREAD_NOT_OWNED'; end if;
        insert into enterprise_ai_task_generation_clock(task_id,generation,native_thread_id) values(new.task_id,new.generation,new.thread_id);
        update enterprise_ai_task_execution_pointer set generation=new.generation,native_thread_id=new.thread_id,version=version+1 where task_id=new.task_id;
    elsif new.state in ('STOPPING','CLOSED') then
        update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=new.task_id and generation=new.generation and state='OPEN';
    end if;
    return new;
end $$;

create or replace function enterprise_ai_generation_preparation_guard() returns trigger language plpgsql as $$
declare c enterprise_ai_generation_challenge; s enterprise_ai_desktop_session; e enterprise_ai_execution_instance;
    g enterprise_ai_generation; t enterprise_ai_task; b enterprise_ai_binding; control enterprise_ai_control_state;
begin
    select * into c from enterprise_ai_generation_challenge where operation_id=new.operation_id;
    select * into s from enterprise_ai_desktop_session where ref=c.session_ref;
    select * into e from enterprise_ai_execution_instance where id=c.execution_instance_id;
    select * into g from enterprise_ai_generation where task_id=new.task_id and generation=new.generation;
    select * into t from enterprise_ai_task where id=new.task_id for update;
    select * into b from enterprise_ai_binding where id=new.binding_id;
    select * into control from enterprise_ai_control_state where instance_id=1;
    if c.id is null or c.consumed_at is null or c.task_id<>new.task_id or new.task_version<>c.expected_version+1 or t.version<>new.task_version
        or t.state<>'READY' or g.state<>'PREPARED' or g.native_turn_id is not null or g.thread_id<>c.native_thread_id
        or g.session_ref<>c.session_ref or g.execution_instance_id<>c.execution_instance_id
        or b.task_id<>new.task_id or b.generation<>new.generation or b.state<>'PENDING' or b.purpose<>'BUSINESS'
        or new.policy_epoch<>control.policy_epoch or new.catalog_version<>control.catalog_version or g.policy_epoch<>new.policy_epoch
        or (c.intent->>'contextMode') is distinct from 'REUSE'
        or (new.generation=1 and (c.intent->'resumeFromGeneration') is distinct from 'null'::jsonb)
        or (new.generation>1 and ((c.intent->>'resumeFromGeneration') is distinct from (new.generation-1)::text
            or not enterprise_ai_generation_prior_closed(new.task_id,new.generation,c.native_thread_id)
            or not exists(select 1 from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge previous using(operation_id)
                join enterprise_ai_task_generation_clock k on k.closure_operation_id=r.operation_id
                where r.operation_id=new.predecessor_closure_operation_id and r.state='ACCEPTED' and r.task_id=new.task_id
                and r.generation=new.generation-1 and k.task_id=new.task_id and k.generation=r.generation and k.state='CLOSED'
                and previous.expected_version+1=c.expected_version)))
        or (c.intent->'selection'->>'modelId') is distinct from g.model_id::text
        or (c.intent->'selection'->>'revision') is distinct from g.model_revision::text
        or (c.intent->'selection'->>'priceRevision') is distinct from new.price_revision::text
        or (c.intent->'selection'->>'policyEpoch') is distinct from new.policy_epoch::text
        or (c.intent->'selection'->>'catalogVersion') is distinct from new.catalog_version::text
        or (c.intent->'selection'->>'capabilityDigest') is distinct from new.capability_digest
    then raise exception 'GENERATION_PREPARATION_ORIGIN_INVALID'; end if;
    if s.ref is null or e.id is null or s.purpose<>'NORMAL' or s.revoked_at is not null or s.expires_at<=clock_timestamp()
        or e.session_ref<>s.ref or e.expires_at<=clock_timestamp() or new.runtime_actor_id<>c.actor_id or new.runtime_actor_id<>s.actor_id
        or new.runtime_auth_version<>s.auth_version or new.runtime_session_ref<>s.ref or new.runtime_execution_instance_id<>e.id
        or new.runtime_key_fingerprint<>e.key_fingerprint or coalesce(new.runtime_qualified_at,new.business_checked_at)>clock_timestamp() or new.runtime_expires_at<=clock_timestamp()
        or new.runtime_enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=s.instance_id)
    then raise exception 'GENERATION_PREPARATION_QUALIFICATION_INVALID'; end if;
    if new.admission_profile='TRUSTED_MAIN_V1' and (new.runtime_expires_at>least(s.expires_at,e.expires_at)
        or new.business_checked_at<clock_timestamp()-interval '10 seconds')
    then raise exception 'GENERATION_PREPARATION_BUSINESS_SCOPE_INVALID'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_limit l join enterprise_ai_task_execution_pointer p using(task_id)
        where l.task_id=new.task_id and l.policy_ref=new.limit_policy_ref and p.generation=new.generation and p.native_thread_id=c.native_thread_id and p.version=new.generation+1)
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
            where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=new.price_revision)
        or exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)
    then raise exception 'GENERATION_PREPARATION_CURRENT_SOURCE_INVALID'; end if;
    new.created_at=clock_timestamp();return new;
end $$;

create or replace function enterprise_ai_prepared_generation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='UPDATE' and old.state='CLOSED' and to_jsonb(new)<>to_jsonb(old) then raise exception 'NATIVE_TURN_CANNOT_REOPEN'; end if;
    if tg_op='INSERT' and new.state='PREPARED' then
        if new.generation<1 or new.thread_id is null or new.native_turn_id is not null
            or (new.generation>1 and not enterprise_ai_generation_prior_closed(new.task_id,new.generation,new.thread_id))
            or not exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            or not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id)
        then raise exception 'GENERATION_PREPARATION_SOURCE_REQUIRED'; end if;
    elsif tg_op='UPDATE' and old.state='PREPARED' and new.state='CLOSED' then
        if (to_jsonb(new)-array['state','native_turn_id'])<>(to_jsonb(old)-array['state','native_turn_id']) or old.native_turn_id is not null
            or not exists(select 1 from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge c using(operation_id)
                join enterprise_ai_task_generation_clock k on k.task_id=c.task_id and k.generation=c.generation
                where r.state='ACCEPTED' and c.task_id=new.task_id and c.generation=new.generation and c.intent->>'nativeThreadId'=new.thread_id
                and c.intent->>'nativeTurnId'=new.native_turn_id and c.intent->>'nativeResult' in ('FAILED','INTERRUPTED')
                and k.state='CLOSED' and k.closure_operation_id=r.operation_id)
        then raise exception 'GENERATION_CLOSURE_SOURCE_REQUIRED'; end if;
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

create or replace function enterprise_ai_prepared_credential_source_is_current(binding uuid) returns boolean language sql volatile as $$
    with moment as materialized(select clock_timestamp() now)
    select exists(
        select 1 from enterprise_ai_generation_preparation p
        join enterprise_ai_generation g using(task_id,generation)
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_desktop_task_owner o on o.task_id=p.task_id
        join enterprise_ai_binding b on b.id=p.binding_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join sys_user u on u.user_id=s.actor_id
        join enterprise_ai_desktop_identity i on i.instance_id=s.instance_id
        join enterprise_ai_model m on m.id=g.model_id
        join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
        join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
        join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
        join enterprise_ai_task_generation_clock timer on timer.task_id=p.task_id and timer.generation=p.generation
        cross join enterprise_ai_control_state control cross join moment
        where p.binding_id=binding and control.instance_id=1
        and g.state='PREPARED' and g.native_turn_id is null and g.thread_id=pointer.native_thread_id
        and b.task_id=p.task_id and b.generation=p.generation and b.model_id=g.model_id and b.model_revision=g.model_revision and b.state='PENDING' and b.purpose='BUSINESS'
        and t.state='READY' and t.version=p.task_version and o.actor_id=p.runtime_actor_id
        and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null and u.auth_version=s.auth_version
        and e.session_ref=s.ref and e.id=g.execution_instance_id and g.session_ref=s.ref and e.expires_at>moment.now and e.key_fingerprint=p.runtime_key_fingerprint
        and i.public_id=p.runtime_enterprise_id and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and p.policy_epoch=control.policy_epoch and g.policy_epoch=p.policy_epoch and p.catalog_version=control.catalog_version
        and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision and m.active_release_id is not null
        and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=p.generation+1
        and timer.state='OPEN' and timer.opened_at<=moment.now
        and (p.generation=1 or enterprise_ai_generation_prior_closed(p.task_id,p.generation,g.thread_id))
        and (select ceil(coalesce(sum(extract(epoch from(coalesce(k.closed_at,moment.now)-k.opened_at))*1000),0))
            from enterprise_ai_task_generation_clock k where k.task_id=p.task_id)<caps.max_active_millis
        and not exists(select 1 from enterprise_ai_billing_model_pause pause where pause.model_id=m.id)
        and not exists(select 1 from enterprise_ai_request r where r.task_id=p.task_id)
    );
$$;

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

-- A consumed later-generation signature cannot commit a detached predecessor, revoked current scope or partial preparation.
create function enterprise_ai_generation_continuation_complete() returns trigger language plpgsql as $$
begin
    if new.generation>1 and (not enterprise_ai_generation_prior_closed(new.task_id,new.generation,
            (select native_thread_id from enterprise_ai_generation_challenge where operation_id=new.operation_id))
        or not enterprise_ai_prepared_credential_source_is_current(new.binding_id))
    then raise exception 'GENERATION_CONTINUATION_SOURCE_UNAVAILABLE'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_generation_continuation_complete after insert on enterprise_ai_generation_preparation
    deferrable initially deferred for each row execute function enterprise_ai_generation_continuation_complete();
