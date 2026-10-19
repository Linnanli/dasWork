-- Versioned TRUSTED_MAIN business closure. No independent attestation, money ledger or continuation grant.
-- Physical dispatch must be known; native logical/failure/cost occupancy remains conservative.
create table enterprise_ai_generation_closure_challenge (
    id uuid primary key, operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    generation bigint not null check(generation>0), expected_version bigint not null check(expected_version>0 and expected_version<9223372036854775807),
    preparation_operation_id uuid not null, lifecycle_operation_id uuid not null,
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id), actor_id bigint not null references sys_user(user_id),
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash char(64) not null check(body_hash ~ '^[0-9a-f]{64}$'), nonce char(64) not null check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null, expires_at timestamptz not null, consumed_at timestamptz,
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create index enterprise_ai_generation_closure_pending on enterprise_ai_generation_closure_challenge(session_ref,expires_at) where consumed_at is null;
create table enterprise_ai_generation_closure_receipt (
    operation_id uuid primary key references enterprise_ai_generation_closure_challenge(operation_id),
    task_id uuid not null, generation bigint not null,
    state varchar(8) not null check(state in ('ACCEPTED','REJECTED')), error_code varchar(64),
    created_at timestamptz not null default clock_timestamp(),
    check((state='ACCEPTED' and error_code is null) or (state='REJECTED' and error_code is not null and error_code in (
        'CLOSURE_ALREADY_RECORDED','CLOSURE_TASK_VERSION_CONFLICT','CLOSURE_SOURCE_UNAVAILABLE','CLOSURE_OPERATIONS_UNRESOLVED','CLOSURE_CLOCK_UNAVAILABLE')))
);
create unique index enterprise_ai_generation_closure_accepted on enterprise_ai_generation_closure_receipt(task_id,generation) where state='ACCEPTED';
alter table enterprise_ai_task_generation_clock drop constraint enterprise_ai_task_generation_clock_state_check;
alter table enterprise_ai_task_generation_clock add column closed_at timestamptz,
    add column closure_operation_id uuid references enterprise_ai_generation_closure_receipt(operation_id),
    add constraint enterprise_ai_task_generation_clock_state_check check(state in ('OPEN','UNKNOWN','CLOSED')),
    add constraint enterprise_ai_task_generation_clock_closure_check check(
        (state='CLOSED' and closed_at is not null and closed_at>=opened_at and closure_operation_id is not null)
        or (state in ('OPEN','UNKNOWN') and closed_at is null and closure_operation_id is null));
create or replace function enterprise_ai_control_operation_namespace_guard() returns trigger language plpgsql as $$
declare candidate uuid;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_table_name='enterprise_ai_operation' then candidate=new.id; else candidate=new.operation_id; end if;
    if (tg_table_name<>'enterprise_ai_operation' and exists(select 1 from enterprise_ai_operation where id=candidate))
        or (tg_table_name<>'enterprise_ai_task_create_challenge' and exists(select 1 from enterprise_ai_task_create_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_challenge' and exists(select 1 from enterprise_ai_generation_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_challenge' and exists(select 1 from enterprise_ai_credential_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_cleanup_challenge' and exists(select 1 from enterprise_ai_credential_cleanup_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_lifecycle_challenge' and exists(select 1 from enterprise_ai_generation_lifecycle_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_closure_challenge' and exists(select 1 from enterprise_ai_generation_closure_challenge where operation_id=candidate))
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_closure_namespace before insert on enterprise_ai_generation_closure_challenge
    for each row execute function enterprise_ai_control_operation_namespace_guard();
create function enterprise_ai_generation_closure_owner_current(c enterprise_ai_generation_closure_challenge) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=c.session_ref and e.id=c.execution_instance_id and s.actor_id=c.actor_id and o.task_id=c.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
            and c.expires_at<=least(s.expires_at,e.expires_at)
            and u.auth_version=s.auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null);
$$;
create function enterprise_ai_generation_closure_challenge_guard() returns trigger language plpgsql as $$
declare logical text; a jsonb;
begin
    if tg_op='DELETE' then raise exception 'CLOSURE_CHALLENGE_RETAINED'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'CLOSURE_CHALLENGE_PRECONSUMED'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'CLOSURE_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();if new.consumed_at>=old.expires_at then raise exception 'CLOSURE_CHALLENGE_EXPIRED'; end if;
    end if;
    if not enterprise_ai_generation_closure_owner_current(new) then raise exception 'CLOSURE_OWNER_UNAVAILABLE'; end if;
    a=new.intent->'activityEvidence';
    if new.intent->>'schemaVersion' is distinct from '1' or new.intent->>'operationId' is distinct from new.operation_id::text
        or new.intent->>'taskId' is distinct from new.task_id::text or new.intent->>'generation' is distinct from new.generation::text
        or new.intent->>'expectedVersion' is distinct from new.expected_version::text
        or new.intent->>'preparationOperationId' is distinct from new.preparation_operation_id::text
        or new.intent->>'lifecycleOperationId' is distinct from new.lifecycle_operation_id::text
        or new.intent->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or coalesce(new.intent->>'nativeThreadId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or coalesce(new.intent->>'nativeTurnId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or coalesce(new.intent->>'nativeResult','') not in ('COMPLETED','FAILED','INTERRUPTED')
        or a->>'schemaVersion' is distinct from '1' or a->>'profile' is distinct from 'MAIN_NATIVE_TEXT_ACTIVITY_V1'
        or a->>'nativeThreadId' is distinct from new.intent->>'nativeThreadId'
        or a->>'nativeTurnId' is distinct from new.intent->>'nativeTurnId' or a->>'nativeResult' is distinct from new.intent->>'nativeResult'
        or coalesce(a->>'digest','') !~ '^[0-9a-f]{64}$'
        or coalesce(a->>'itemCount','') !~ '^[1-9][0-9]{0,3}$' or (a->>'itemCount')::integer>4096
        or coalesce(a->>'observedItemCount','') !~ '^(0|[1-9][0-9]{0,3})$' or (a->>'observedItemCount')::integer>(a->>'itemCount')::integer
    then raise exception 'CLOSURE_INTENT_INVALID'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","expectedVersion":"%s","preparationOperationId":"%s","lifecycleOperationId":"%s","executionInstanceId":"%s","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","activityEvidence":{"schemaVersion":1,"profile":"MAIN_NATIVE_TEXT_ACTIVITY_V1","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","itemCount":%s,"observedItemCount":%s,"digest":"%s"}}',
        new.operation_id,new.task_id,new.generation,new.expected_version,new.preparation_operation_id,new.lifecycle_operation_id,new.execution_instance_id,
        new.intent->>'nativeThreadId',new.intent->>'nativeTurnId',new.intent->>'nativeResult',a->>'nativeThreadId',a->>'nativeTurnId',a->>'nativeResult',a->>'itemCount',a->>'observedItemCount',a->>'digest');
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'CLOSURE_CANONICAL_INTENT_INVALID'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_closure_challenge_guard before insert or update or delete on enterprise_ai_generation_closure_challenge
    for each row execute function enterprise_ai_generation_closure_challenge_guard();

-- Retained immutable original sources, also rechecked at commit after the closure effects.
create function enterprise_ai_generation_closure_source_valid(operation uuid) returns boolean language sql volatile as $$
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
                and a.native_turn_id=c.intent->>'nativeTurnId' and g.native_turn_id=a.native_turn_id
                and a.task_version_before=p.task_version and a.task_version_after=c.expected_version
                and exists(select 1 from enterprise_ai_native_request_hold h where h.id=a.hold_id and h.task_id=c.task_id and h.generation=c.generation
                    and h.credential_id=k.id and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.confirmation_hash=a.confirmation_hash
                    and h.native_thread_id=g.thread_id and h.native_turn_id=a.native_turn_id)
                and (c.intent->>'nativeResult'<>'COMPLETED' or exists(select 1 from enterprise_ai_native_request_hold h where h.id=a.hold_id and h.send_claimed_at is not null)))
            or (a.task_id is null and c.intent->>'nativeResult' in ('FAILED','INTERRUPTED') and c.expected_version=p.task_version
                and (g.native_turn_id is null or g.native_turn_id=c.intent->>'nativeTurnId')
                and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=c.task_id and h.generation=c.generation and h.send_claimed_at is not null))))
$$;
create function enterprise_ai_generation_closure_operations_clear(operation uuid) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_generation_closure_challenge c where c.operation_id=operation
        and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=c.task_id and
            (h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN') or (h.generation=c.generation and h.send_claimed_at is not null
                and (h.native_thread_id<>c.intent->>'nativeThreadId' or h.native_turn_id<>c.intent->>'nativeTurnId'))))
        and not exists(select 1 from enterprise_ai_request r where r.task_id=c.task_id and r.generation=c.generation)
        and not exists(select 1 from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where r.task_id=c.task_id and a.dispatch_state in ('RESERVED','DISPATCHED','UNKNOWN'))
        and not exists(select 1 from enterprise_ai_task_generation_clock k where k.task_id=c.task_id and k.generation<>c.generation and k.state<>'CLOSED'))
$$;
create function enterprise_ai_generation_closure_error(operation uuid) returns varchar language plpgsql volatile as $$
declare c enterprise_ai_generation_closure_challenge;
begin
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=operation;
    if c.id is null then return 'CLOSURE_SOURCE_UNAVAILABLE'; end if;
    if exists(select 1 from enterprise_ai_generation_closure_receipt where task_id=c.task_id and generation=c.generation and state='ACCEPTED') then return 'CLOSURE_ALREADY_RECORDED'; end if;
    if not exists(select 1 from enterprise_ai_task where id=c.task_id and version=c.expected_version) then return 'CLOSURE_TASK_VERSION_CONFLICT'; end if;
    if not enterprise_ai_generation_closure_source_valid(operation)
        or not exists(select 1 from enterprise_ai_generation g join enterprise_ai_task t on t.id=g.task_id where g.task_id=c.task_id and g.generation=c.generation
            and ((g.state='RUNNING' and t.state='RUNNING') or (g.state='PREPARED' and g.native_turn_id is null and t.state='READY')))
    then return 'CLOSURE_SOURCE_UNAVAILABLE'; end if;
    if not enterprise_ai_generation_closure_operations_clear(operation) then return 'CLOSURE_OPERATIONS_UNRESOLVED'; end if;
    if not exists(select 1 from enterprise_ai_task_generation_clock k join enterprise_ai_task_execution_pointer p using(task_id)
        where k.task_id=c.task_id and k.generation=c.generation and k.state='OPEN' and k.opened_at<=clock_timestamp()
        and k.native_thread_id=c.intent->>'nativeThreadId' and p.generation=k.generation and p.native_thread_id=k.native_thread_id)
    then return 'CLOSURE_CLOCK_UNAVAILABLE'; end if;
    return null;
end $$;
create function enterprise_ai_generation_closure_receipt_guard() returns trigger language plpgsql as $$
declare c enterprise_ai_generation_closure_challenge; problem varchar;
begin
    if tg_op<>'INSERT' then raise exception 'CLOSURE_RECEIPT_IMMUTABLE'; end if;
    perform id from enterprise_instance where id=1 for update;perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=new.operation_id;
    if c.consumed_at is null then raise exception 'CLOSURE_CHALLENGE_UNCONSUMED'; end if;
    perform id from enterprise_ai_task where id=c.task_id for update;
    problem=enterprise_ai_generation_closure_error(new.operation_id);
    if (new.state='ACCEPTED' and problem is not null) or (new.state='REJECTED' and new.error_code is distinct from problem)
    then raise exception 'CLOSURE_RECEIPT_SOURCE_INVALID'; end if;
    if (new.task_id is not null and new.task_id<>c.task_id) or (new.generation is not null and new.generation<>c.generation) then raise exception 'CLOSURE_RECEIPT_OWNER_INVALID'; end if;
    new.task_id=c.task_id;new.generation=c.generation;new.created_at=clock_timestamp();return new;
end $$;
create trigger enterprise_ai_generation_closure_receipt_guard before insert or update or delete on enterprise_ai_generation_closure_receipt
    for each row execute function enterprise_ai_generation_closure_receipt_guard();
create function enterprise_ai_generation_closure_complete() returns trigger language plpgsql as $$
declare c enterprise_ai_generation_closure_challenge;
begin
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=new.operation_id;
    if new.state='ACCEPTED' and (not enterprise_ai_generation_closure_source_valid(new.operation_id) or not enterprise_ai_generation_closure_operations_clear(new.operation_id)
        or not exists(select 1 from enterprise_ai_generation g join enterprise_ai_task t on t.id=g.task_id
            join enterprise_ai_task_generation_clock k on k.task_id=g.task_id and k.generation=g.generation
            where g.task_id=c.task_id and g.generation=c.generation and g.state='CLOSED' and g.native_turn_id=c.intent->>'nativeTurnId'
            and g.thread_id=c.intent->>'nativeThreadId' and t.state='CLOSED' and t.version=c.expected_version+1
            and k.state='CLOSED' and k.closure_operation_id=new.operation_id and k.closed_at=new.created_at))
    then raise exception 'CLOSURE_EXACT_EFFECTS_REQUIRED'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_generation_closure_complete after insert on enterprise_ai_generation_closure_receipt
    deferrable initially deferred for each row execute function enterprise_ai_generation_closure_complete();
create function enterprise_ai_generation_closure_consumption_guard() returns trigger language plpgsql as $$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_generation_closure_receipt where operation_id=new.operation_id) then raise exception 'CLOSURE_ORIGINAL_RECEIPT_REQUIRED'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_generation_closure_consumption after update on enterprise_ai_generation_closure_challenge
    deferrable initially deferred for each row execute function enterprise_ai_generation_closure_consumption_guard();

-- Original open timestamp and unknown history are immutable. Only the accepted new closure owner can freeze an OPEN clock.
create or replace function enterprise_ai_task_clock_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'TASK_GENERATION_CLOCK_RETAINED'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.closed_at is not null or new.closure_operation_id is not null or not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and g.state in ('PREPARED','READY','RUNNING')) then raise exception 'TASK_GENERATION_CLOCK_OWNER_INVALID'; end if;
        new.opened_at=clock_timestamp();new.state='OPEN';
    elsif new.state='CLOSED' then
        if old.state<>'OPEN' or (to_jsonb(new)-array['state','closed_at','closure_operation_id'])<>(to_jsonb(old)-array['state','closed_at','closure_operation_id'])
            or not exists(select 1 from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge c using(operation_id)
                where r.operation_id=new.closure_operation_id and r.state='ACCEPTED' and r.task_id=new.task_id and r.generation=new.generation
                and c.intent->>'nativeThreadId'=new.native_thread_id and new.closed_at=r.created_at and new.closed_at>=old.opened_at)
        then raise exception 'TASK_GENERATION_CLOCK_CLOSURE_REQUIRED'; end if;
    elsif (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') or old.state<>'OPEN' or new.state<>'UNKNOWN' then raise exception 'TASK_GENERATION_CLOCK_IMMUTABLE';
    end if;
    return new;
end $$;
create or replace function enterprise_ai_prepared_generation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='INSERT' and new.state='PREPARED' then
        if new.generation<>1 or new.thread_id is null or new.native_turn_id is not null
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

create or replace function enterprise_ai_require_task_call_room(task uuid,gen bigint,extra bigint,allow_prepared boolean)
returns void language plpgsql as $$
declare limits enterprise_ai_task_execution_limit; calls record; active_millis numeric;
begin
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    if extra not in (0,1) then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'accounting control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    select * into limits from enterprise_ai_task_execution_limit where task_id=task;
    if not found then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_pointer p join enterprise_ai_generation g
        on g.task_id=p.task_id and g.generation=p.generation join enterprise_ai_task_generation_clock c on c.task_id=g.task_id and c.generation=g.generation
        where p.task_id=task and p.generation=gen and c.state='OPEN' and p.native_thread_id=g.thread_id
        and (g.state in ('READY','RUNNING') or (allow_prepared and g.state='PREPARED')))
        or exists(select 1 from enterprise_ai_task_generation_clock where task_id=task and state='UNKNOWN')
        or not exists(select 1 from enterprise_ai_task where id=task and state in ('READY','RUNNING'))
    then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
    select * into calls from enterprise_ai_task_call_counts(task,clock_timestamp());
    if calls.consumed+calls.held+extra>limits.max_calls then raise exception 'TASK_CALL_LIMIT_EXCEEDED'; end if;
    -- Transport completion cannot erase a native unresolved call, even after a later legacy success.
    if calls.failures+calls.unresolved+calls.held+extra>limits.max_consecutive_failures then raise exception 'TASK_FAILURE_LIMIT_EXCEEDED'; end if;
    select ceil(coalesce(sum(extract(epoch from (coalesce(closed_at,clock_timestamp())-opened_at))*1000),0)) into active_millis
        from enterprise_ai_task_generation_clock where task_id=task;
    if active_millis<0 then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
    if active_millis>=limits.max_active_millis then raise exception 'TASK_ACTIVE_TIME_LIMIT_EXCEEDED'; end if;
end $$;
