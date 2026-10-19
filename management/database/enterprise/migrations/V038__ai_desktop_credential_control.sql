-- Public signed credential operations retain only original metadata. No SQL fixture or possession proof issues independent qualification.
create table enterprise_ai_credential_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null references sys_user(user_id),
    preparation_operation_id uuid not null,
    expected_version bigint not null check(expected_version>0),
    action varchar(8) not null check(action in ('ISSUE','CLAIM')),
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash char(64) not null check(body_hash ~ '^[0-9a-f]{64}$'),
    nonce char(64) not null check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create index enterprise_ai_credential_challenge_pending on enterprise_ai_credential_challenge(session_ref,expires_at) where consumed_at is null;
create table enterprise_ai_credential_control_receipt (
    operation_id uuid primary key references enterprise_ai_credential_challenge(operation_id),
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    task_version bigint not null check(task_version>0),
    action varchar(8) not null check(action in ('ISSUE','CLAIM')),
    state varchar(16) not null,
    error_code varchar(64),
    http_status integer not null,
    preparation_operation_id uuid references enterprise_ai_generation_preparation(operation_id),
    credential_id uuid references enterprise_ai_native_credential(id),
    delivery_id uuid,
    created_at timestamptz not null default clock_timestamp(),
    check((state='ACCEPTED' and error_code is null and http_status=200 and preparation_operation_id is not null and credential_id is not null and delivery_id is not null)
        or (state='REJECTED' and error_code is not null and preparation_operation_id is null and credential_id is null and delivery_id is null and http_status in (409,410,503)
            and error_code in ('RUNTIME_NOT_QUALIFIED','RUNTIME_QUALIFICATION_UNAVAILABLE','TASK_VERSION_CONFLICT','TASK_NOT_READY',
                'CREDENTIAL_PREPARATION_UNAVAILABLE','CREDENTIAL_SOURCE_UNAVAILABLE','CREDENTIAL_OPERATION_EXISTS','MODEL_RESELECT_REQUIRED','MODEL_CATALOG_UNAVAILABLE','NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE')))
);
create unique index enterprise_ai_credential_one_action on enterprise_ai_credential_control_receipt(preparation_operation_id,action) where state='ACCEPTED';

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
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_credential_namespace before insert on enterprise_ai_credential_challenge for each row execute function enterprise_ai_control_operation_namespace_guard();

create function enterprise_ai_credential_challenge_guard() returns trigger language plpgsql as $$
declare origin enterprise_ai_desktop_session; proof enterprise_ai_execution_instance; logical text;
begin
    if tg_op='DELETE' then raise exception 'Credential challenge history is retained'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'Credential challenge cannot be pre-consumed'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'Credential challenge identity and consumption are immutable'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'Credential challenge expired'; end if;
    end if;
    select * into origin from enterprise_ai_desktop_session where ref=new.session_ref;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    if origin.ref is null or proof.id is null or origin.actor_id<>new.actor_id or origin.purpose<>'NORMAL'
        or origin.revoked_at is not null or origin.expires_at<=clock_timestamp() or proof.session_ref<>origin.ref or proof.expires_at<=clock_timestamp()
        or new.expires_at>least(origin.expires_at,proof.expires_at)
        or not exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id and actor_id=new.actor_id)
        or not exists(select 1 from sys_user where user_id=new.actor_id and del_flag='0' and status='0' and account_status='ACTIVE'
            and credential_kind is null and auth_version=origin.auth_version)
    then raise exception 'Credential challenge lacks original current Desktop owner'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","expectedVersion":"%s","executionInstanceId":"%s","preparationOperationId":"%s","action":"%s"}',
        new.operation_id,new.task_id,new.expected_version,new.execution_instance_id,new.preparation_operation_id,new.action);
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex')
    then raise exception 'Credential challenge differs from its original canonical intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_credential_challenge_immutable before insert or update or delete on enterprise_ai_credential_challenge for each row execute function enterprise_ai_credential_challenge_guard();

create function enterprise_ai_credential_receipt_guard() returns trigger language plpgsql as $$
declare challenge enterprise_ai_credential_challenge; original enterprise_ai_generation_preparation;
begin
    if tg_op<>'INSERT' then raise exception 'Credential control receipt is immutable'; end if;
    select * into challenge from enterprise_ai_credential_challenge where operation_id=new.operation_id;
    if challenge.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id or challenge.action<>new.action
        or new.task_version is distinct from (select version from enterprise_ai_task where id=new.task_id)
    then raise exception 'Credential receipt lacks consumed original challenge and task version'; end if;
    if new.state='REJECTED' then
        if (new.http_status=503)<>(new.error_code in ('RUNTIME_QUALIFICATION_UNAVAILABLE','MODEL_CATALOG_UNAVAILABLE','NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'))
            or (new.http_status=410)<>(new.error_code='CREDENTIAL_SOURCE_UNAVAILABLE')
        then raise exception 'Credential refusal status is inconsistent'; end if;
        return new;
    end if;
    select * into original from enterprise_ai_generation_preparation where operation_id=challenge.preparation_operation_id;
    if original.operation_id is null or new.preparation_operation_id<>original.operation_id or original.task_id<>new.task_id
        or original.task_version<>challenge.expected_version or original.task_version<>new.task_version
        or original.runtime_actor_id<>challenge.actor_id or original.runtime_session_ref<>challenge.session_ref
        or original.runtime_execution_instance_id<>challenge.execution_instance_id or new.credential_id<>original.credential_id or new.delivery_id<>original.delivery_id
        or not enterprise_ai_prepared_credential_source_is_current(original.binding_id)
        or not exists(select 1 from enterprise_ai_binding_lease where id=original.lease_id and state='LIVE' and sequence=1 and expires_at>clock_timestamp())
        or (new.action='ISSUE' and not exists(select 1 from enterprise_ai_native_credential where id=original.credential_id and state='ISSUING'))
        or (new.action='CLAIM' and not exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_native_delivery d on d.id=c.delivery_id
            where c.id=original.credential_id and c.state='ACTIVE' and c.native_expires_at>clock_timestamp() and d.state='AVAILABLE' and d.expires_at>clock_timestamp()))
    then raise exception 'Credential acceptance lacks its original current prepared source'; end if;
    return new;
end $$;
create trigger enterprise_ai_credential_control_receipt_immutable before insert or update or delete on enterprise_ai_credential_control_receipt for each row execute function enterprise_ai_credential_receipt_guard();
create constraint trigger enterprise_ai_credential_control_receipt_commit after insert on enterprise_ai_credential_control_receipt deferrable initially deferred for each row execute function enterprise_ai_credential_receipt_guard();
create function enterprise_ai_credential_consumption_guard() returns trigger language plpgsql as $$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_credential_control_receipt where operation_id=new.operation_id)
    then raise exception 'Consumed credential challenge requires its original receipt'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_credential_consumption_receipt after update on enterprise_ai_credential_challenge deferrable initially deferred for each row execute function enterprise_ai_credential_consumption_guard();
