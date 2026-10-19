-- Denial only. Main reports are business facts, not process attestation, Provider stop or settled fees.
create table enterprise_ai_generation_lifecycle_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    generation bigint not null check(generation>0),
    preparation_operation_id uuid not null,
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null references sys_user(user_id),
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash char(64) not null check(body_hash ~ '^[0-9a-f]{64}$'),
    nonce char(64) not null check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create index enterprise_ai_generation_lifecycle_pending on enterprise_ai_generation_lifecycle_challenge(session_ref,expires_at) where consumed_at is null;
create index enterprise_ai_generation_lifecycle_scope on enterprise_ai_generation_lifecycle_challenge(task_id,generation);
create table enterprise_ai_generation_lifecycle_receipt (
    operation_id uuid primary key references enterprise_ai_generation_lifecycle_challenge(operation_id),
    state varchar(8) not null check(state in ('ACCEPTED','REJECTED')),
    error_code varchar(64),
    created_at timestamptz not null default clock_timestamp(),
    check((state='ACCEPTED' and error_code is null) or (state='REJECTED' and error_code is not null and error_code in ('LIFECYCLE_SOURCE_UNAVAILABLE','LIFECYCLE_ALREADY_RECORDED')))
);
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
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_lifecycle_namespace before insert on enterprise_ai_generation_lifecycle_challenge
    for each row execute function enterprise_ai_control_operation_namespace_guard();

create function enterprise_ai_generation_lifecycle_owner_current(c enterprise_ai_generation_lifecycle_challenge) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=c.session_ref and e.id=c.execution_instance_id and s.actor_id=c.actor_id and o.task_id=c.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
            and c.expires_at<=least(s.expires_at,e.expires_at)
            and u.auth_version=s.auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null);
$$;
create function enterprise_ai_generation_lifecycle_challenge_guard() returns trigger language plpgsql as $$
declare logical text;
begin
    if tg_op='DELETE' then raise exception 'LIFECYCLE_CHALLENGE_RETAINED'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'LIFECYCLE_CHALLENGE_PRECONSUMED'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'LIFECYCLE_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'LIFECYCLE_CHALLENGE_EXPIRED'; end if;
    end if;
    if not enterprise_ai_generation_lifecycle_owner_current(new) then raise exception 'LIFECYCLE_OWNER_UNAVAILABLE'; end if;
    if (new.intent->>'schemaVersion') is distinct from '1' or (new.intent->>'operationId') is distinct from new.operation_id::text
        or (new.intent->>'taskId') is distinct from new.task_id::text or (new.intent->>'generation') is distinct from new.generation::text
        or (new.intent->>'preparationOperationId') is distinct from new.preparation_operation_id::text
        or (new.intent->>'executionInstanceId') is distinct from new.execution_instance_id::text
        or coalesce(new.intent->>'nativeThreadId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or (new.intent->>'nativeTurnId' is not null and (new.intent->>'nativeTurnId') !~ '^[A-Za-z0-9._:-]{1,128}$')
        or coalesce(new.intent->>'action','') not in ('STOP','NATIVE_TERMINAL')
        or (new.intent->>'action'='STOP' and new.intent->'nativeResult' is distinct from 'null'::jsonb)
        or (new.intent->>'action'='NATIVE_TERMINAL' and (new.intent->>'nativeTurnId' is null or coalesce(new.intent->>'nativeResult','') not in ('COMPLETED','FAILED','INTERRUPTED')))
    then raise exception 'LIFECYCLE_INTENT_INVALID'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","preparationOperationId":"%s","executionInstanceId":"%s","nativeThreadId":"%s","nativeTurnId":%s,"action":"%s","nativeResult":%s}',
        new.operation_id,new.task_id,new.generation,new.preparation_operation_id,new.execution_instance_id,new.intent->>'nativeThreadId',coalesce((new.intent->'nativeTurnId')::text,'null'),new.intent->>'action',coalesce((new.intent->'nativeResult')::text,'null'));
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'LIFECYCLE_CANONICAL_INTENT_INVALID'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_lifecycle_challenge_guard before insert or update or delete on enterprise_ai_generation_lifecycle_challenge
    for each row execute function enterprise_ai_generation_lifecycle_challenge_guard();

create function enterprise_ai_generation_lifecycle_source_is_owned(operation uuid) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_generation_lifecycle_challenge c
        join enterprise_ai_generation_preparation p on p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_desktop_session s on s.ref=c.session_ref
        where c.operation_id=operation and enterprise_ai_generation_lifecycle_owner_current(c) and p.runtime_actor_id=c.actor_id
            and g.thread_id=c.intent->>'nativeThreadId'
            and (c.intent->>'nativeTurnId' is null or g.native_turn_id is null or g.native_turn_id=c.intent->>'nativeTurnId')
            and (c.intent->>'action'='STOP' or (p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id and p.runtime_auth_version=s.auth_version)));
$$;
create function enterprise_ai_native_generation_is_fenced(task uuid,gen bigint) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_generation_lifecycle_challenge c join enterprise_ai_generation_lifecycle_receipt r using(operation_id)
        where c.task_id=task and c.generation=gen and r.state='ACCEPTED');
$$;
create function enterprise_ai_generation_lifecycle_receipt_guard() returns trigger language plpgsql as $$
declare c enterprise_ai_generation_lifecycle_challenge;
begin
    if tg_op<>'INSERT' then raise exception 'LIFECYCLE_RECEIPT_IMMUTABLE'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into c from enterprise_ai_generation_lifecycle_challenge where operation_id=new.operation_id;
    if c.consumed_at is null then raise exception 'LIFECYCLE_CHALLENGE_UNCONSUMED'; end if;
    if new.state='ACCEPTED' then
        if not enterprise_ai_generation_lifecycle_source_is_owned(new.operation_id) then raise exception 'LIFECYCLE_SOURCE_UNAVAILABLE'; end if;
        if exists(select 1 from enterprise_ai_generation_lifecycle_challenge prior_c join enterprise_ai_generation_lifecycle_receipt r using(operation_id)
            where prior_c.task_id=c.task_id and prior_c.generation=c.generation and prior_c.intent->>'action'=c.intent->>'action' and r.state='ACCEPTED')
        then raise exception 'LIFECYCLE_ALREADY_RECORDED'; end if;
    end if;
    new.created_at=clock_timestamp();return new;
end $$;
create trigger enterprise_ai_generation_lifecycle_receipt_guard before insert or update or delete on enterprise_ai_generation_lifecycle_receipt
    for each row execute function enterprise_ai_generation_lifecycle_receipt_guard();
create function enterprise_ai_generation_lifecycle_consumption_guard() returns trigger language plpgsql as $$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_generation_lifecycle_receipt where operation_id=new.operation_id)
    then raise exception 'LIFECYCLE_ORIGINAL_RECEIPT_REQUIRED'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_generation_lifecycle_consumption after update on enterprise_ai_generation_lifecycle_challenge
    deferrable initially deferred for each row execute function enterprise_ai_generation_lifecycle_consumption_guard();

-- Control locks serialize stop/result recording against observe, confirmation, send claim and Key/delivery writers.
create function enterprise_ai_native_lifecycle_dispatch_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED')) and enterprise_ai_native_generation_is_fenced(new.task_id,new.generation)
    then raise exception 'NATIVE_GENERATION_FENCED'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_hold_lifecycle_guard before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_lifecycle_dispatch_guard();
create function enterprise_ai_native_lifecycle_credential_guard() returns trigger language plpgsql as $$
begin
    if new.contract_version='LITELLM_NATIVE_V1' and (tg_op='INSERT' or new.state in ('ISSUE_UNKNOWN','ACTIVE'))
        and enterprise_ai_native_generation_is_fenced(new.task_id,new.generation)
    then raise exception 'NATIVE_GENERATION_FENCED'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_credential_lifecycle_guard before insert or update on enterprise_ai_native_credential
    for each row execute function enterprise_ai_native_lifecycle_credential_guard();
create function enterprise_ai_native_lifecycle_delivery_guard() returns trigger language plpgsql as $$
begin
    if new.state in ('AVAILABLE','CLAIMING','CLAIMED') and exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id
        and c.contract_version='LITELLM_NATIVE_V1' and enterprise_ai_native_generation_is_fenced(c.task_id,c.generation))
    then raise exception 'NATIVE_GENERATION_FENCED'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_delivery_lifecycle_guard before insert or update on enterprise_ai_native_delivery
    for each row execute function enterprise_ai_native_lifecycle_delivery_guard();
