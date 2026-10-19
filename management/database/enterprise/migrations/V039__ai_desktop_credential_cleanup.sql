-- Cleanup reduces the original credential's authority. It never adopts material, qualifies a runtime or reopens a binding.
create table enterprise_ai_credential_cleanup_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null references sys_user(user_id),
    credential_operation_id uuid not null,
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash char(64) not null check(body_hash ~ '^[0-9a-f]{64}$'),
    nonce char(64) not null check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create table enterprise_ai_credential_cleanup_receipt (
    operation_id uuid primary key references enterprise_ai_credential_cleanup_challenge(operation_id),
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    state varchar(8) not null check(state in ('ACCEPTED','REJECTED')),
    error_code varchar(64),
    http_status integer not null,
    credential_id uuid references enterprise_ai_native_credential(id),
    -- ISSUE reserves a delivery ID before any native key/copy exists. Cleanup must also cover that unsent intent.
    delivery_id uuid,
    created_at timestamptz not null default clock_timestamp(),
    check((state='ACCEPTED' and error_code is null and http_status=200 and credential_id is not null and delivery_id is not null)
        or (state='REJECTED' and error_code='CREDENTIAL_SOURCE_UNAVAILABLE' and http_status=410 and credential_id is null and delivery_id is null))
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
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_credential_cleanup_namespace before insert on enterprise_ai_credential_cleanup_challenge
    for each row execute function enterprise_ai_control_operation_namespace_guard();

create function enterprise_ai_credential_cleanup_owner_current(c enterprise_ai_credential_cleanup_challenge)
returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_desktop_session s
        join enterprise_ai_execution_instance p on p.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id
        join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=c.session_ref and p.id=c.execution_instance_id and s.actor_id=c.actor_id and o.task_id=c.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and p.expires_at>clock_timestamp()
            and u.auth_version=s.auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null);
$$;
create function enterprise_ai_credential_cleanup_challenge_guard() returns trigger language plpgsql as $$
declare logical text;
begin
    if tg_op='DELETE' then raise exception 'Cleanup challenge history cannot be deleted'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'Cleanup challenge cannot be pre-consumed'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'Cleanup challenge identity and consumption are immutable'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'Cleanup challenge expired'; end if;
    end if;
    if not enterprise_ai_credential_cleanup_owner_current(new)
        or new.expires_at>(select least(s.expires_at,p.expires_at) from enterprise_ai_desktop_session s
            join enterprise_ai_execution_instance p on p.session_ref=s.ref where s.ref=new.session_ref and p.id=new.execution_instance_id)
    then raise exception 'Cleanup challenge lacks a current Desktop owner'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","executionInstanceId":"%s","credentialOperationId":"%s"}',
        new.operation_id,new.task_id,new.execution_instance_id,new.credential_operation_id);
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex')
    then raise exception 'Cleanup challenge differs from its original canonical intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_credential_cleanup_challenge_immutable before insert or update or delete on enterprise_ai_credential_cleanup_challenge
    for each row execute function enterprise_ai_credential_cleanup_challenge_guard();

create function enterprise_ai_credential_cleanup_receipt_guard() returns trigger language plpgsql as $$
declare challenge enterprise_ai_credential_cleanup_challenge; source enterprise_ai_credential_control_receipt;
begin
    if tg_op<>'INSERT' then raise exception 'Cleanup receipt is immutable'; end if;
    select * into challenge from enterprise_ai_credential_cleanup_challenge where operation_id=new.operation_id;
    if challenge.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id
        or not enterprise_ai_credential_cleanup_owner_current(challenge)
    then raise exception 'Cleanup receipt lacks its consumed current owner'; end if;
    new.created_at=clock_timestamp();
    select * into source from enterprise_ai_credential_control_receipt where operation_id=challenge.credential_operation_id;
    if new.state='REJECTED' then
        if source.state='ACCEPTED' and source.task_id=new.task_id then raise exception 'Existing original credential cannot become a false missing-source receipt'; end if;
        return new;
    end if;
    if source.operation_id is null or source.state<>'ACCEPTED' or source.task_id<>new.task_id
        or source.credential_id is distinct from new.credential_id or source.delivery_id is distinct from new.delivery_id
        or not exists(select 1 from enterprise_ai_native_credential where id=new.credential_id and delivery_id=new.delivery_id and state in ('REVOKED','EXPIRED'))
        or exists(select 1 from enterprise_ai_native_delivery where id=new.delivery_id and state<>'INVALIDATED')
    then raise exception 'Cleanup cannot retarget a credential or precede its enterprise revocation'; end if;
    return new;
end $$;
create trigger enterprise_ai_credential_cleanup_receipt_immutable before insert or update or delete on enterprise_ai_credential_cleanup_receipt
    for each row execute function enterprise_ai_credential_cleanup_receipt_guard();
create function enterprise_ai_credential_cleanup_commit_guard() returns trigger language plpgsql as $$
declare challenge enterprise_ai_credential_cleanup_challenge;
begin
    select * into challenge from enterprise_ai_credential_cleanup_challenge where operation_id=new.operation_id;
    if not enterprise_ai_credential_cleanup_owner_current(challenge)
        or (tg_table_name='enterprise_ai_credential_cleanup_challenge' and challenge.consumed_at is not null
            and not exists(select 1 from enterprise_ai_credential_cleanup_receipt where operation_id=challenge.operation_id))
    then raise exception 'Cleanup lacks its original committed current owner and receipt'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_credential_cleanup_consumption_receipt after update on enterprise_ai_credential_cleanup_challenge
    deferrable initially deferred for each row execute function enterprise_ai_credential_cleanup_commit_guard();
create constraint trigger enterprise_ai_credential_cleanup_receipt_commit after insert on enterprise_ai_credential_cleanup_receipt
    deferrable initially deferred for each row execute function enterprise_ai_credential_cleanup_commit_guard();
