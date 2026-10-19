-- Signed generation control is available before execution qualification. This version records rejections only;
-- no PREPARED generation, binding, lease, native credential or inference permission is created by it.
do $$ begin
    if exists(select 1 from enterprise_ai_task_create_challenge t join enterprise_ai_operation o on o.id=t.operation_id)
    then raise exception 'Desktop/control operation IDs must be reconciled before upgrade'; end if;
end $$;

create table enterprise_ai_generation_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null references sys_user(user_id),
    native_thread_id varchar(128) not null,
    expected_version bigint not null check(expected_version>0),
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash varchar(64) not null check(body_hash ~ '^[0-9a-f]{64}$'),
    nonce varchar(64) not null check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    foreign key(task_id,native_thread_id) references enterprise_ai_task_thread(task_id,native_thread_id),
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create index enterprise_ai_generation_challenge_pending on enterprise_ai_generation_challenge(session_ref,expires_at) where consumed_at is null;
create table enterprise_ai_generation_control_receipt (
    operation_id uuid primary key references enterprise_ai_generation_challenge(operation_id),
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    task_version bigint not null check(task_version>0),
    state varchar(16) not null check(state='REJECTED'),
    error_code varchar(64) not null check(error_code in ('RUNTIME_NOT_QUALIFIED','RUNTIME_QUALIFICATION_UNAVAILABLE','TASK_VERSION_CONFLICT',
        'TASK_NOT_READY','GENERATION_ACTIVE','MODEL_RESELECT_REQUIRED','GENERATION_RECOVERY_UNAVAILABLE','GENERATION_PREPARATION_UNAVAILABLE')),
    http_status integer not null check(http_status in (409,503)),
    created_at timestamptz not null default clock_timestamp()
);

-- All three operation namespaces take the same short control lock before checking cross-table collisions.
create function enterprise_ai_control_operation_namespace_guard() returns trigger language plpgsql as $$
declare candidate uuid;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_table_name='enterprise_ai_operation' then candidate=new.id; else candidate=new.operation_id; end if;
    if (tg_table_name<>'enterprise_ai_operation' and exists(select 1 from enterprise_ai_operation where id=candidate))
       or (tg_table_name<>'enterprise_ai_task_create_challenge' and exists(select 1 from enterprise_ai_task_create_challenge where operation_id=candidate))
       or (tg_table_name<>'enterprise_ai_generation_challenge' and exists(select 1 from enterprise_ai_generation_challenge where operation_id=candidate))
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_operation_namespace before insert on enterprise_ai_operation for each row execute function enterprise_ai_control_operation_namespace_guard();
create trigger enterprise_ai_task_create_namespace before insert on enterprise_ai_task_create_challenge for each row execute function enterprise_ai_control_operation_namespace_guard();
create trigger enterprise_ai_generation_namespace before insert on enterprise_ai_generation_challenge for each row execute function enterprise_ai_control_operation_namespace_guard();

create function enterprise_ai_generation_challenge_guard() returns trigger language plpgsql as $$
declare owner enterprise_ai_desktop_task_owner; origin enterprise_ai_desktop_session; proof enterprise_ai_execution_instance;
begin
    if tg_op='DELETE' then raise exception 'Generation challenge history is retained'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'New generation challenge cannot be pre-consumed'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'Generation challenge identity and consumption are immutable'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'Generation challenge expired'; end if;
    end if;
    select * into owner from enterprise_ai_desktop_task_owner where task_id=new.task_id;
    select * into origin from enterprise_ai_desktop_session where ref=new.session_ref;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    if owner.task_id is null or origin.ref is null or proof.id is null or owner.actor_id<>new.actor_id or origin.actor_id<>new.actor_id
       or origin.purpose<>'NORMAL' or origin.revoked_at is not null or origin.expires_at<=clock_timestamp()
       or proof.session_ref<>new.session_ref or proof.expires_at<=clock_timestamp()
       or new.expires_at>origin.expires_at or new.expires_at>proof.expires_at
    then raise exception 'Generation challenge lacks current original Desktop proof and permanent owner'; end if;
    if (new.intent->>'schemaVersion') is distinct from '1' or (new.intent->>'operationId') is distinct from new.operation_id::text
       or (new.intent->>'taskId') is distinct from new.task_id::text or (new.intent->>'executionInstanceId') is distinct from new.execution_instance_id::text
       or (new.intent->>'expectedVersion') is distinct from new.expected_version::text or (new.intent->>'nativeThreadId') is distinct from new.native_thread_id
    then raise exception 'Generation challenge columns differ from original logical intent'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_challenge_immutable before insert or update or delete on enterprise_ai_generation_challenge
    for each row execute function enterprise_ai_generation_challenge_guard();
create function enterprise_ai_generation_receipt_guard() returns trigger language plpgsql as $$
declare challenge enterprise_ai_generation_challenge; task enterprise_ai_task;
begin
    if tg_op<>'INSERT' then raise exception 'Generation control receipt is immutable'; end if;
    select * into challenge from enterprise_ai_generation_challenge where operation_id=new.operation_id;
    select * into task from enterprise_ai_task where id=new.task_id;
    if challenge.id is null or task.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id or task.version<>new.task_version
    then raise exception 'Generation receipt lacks consumed original challenge and observed task version'; end if;
    if (new.http_status=503)<>(new.error_code in ('RUNTIME_QUALIFICATION_UNAVAILABLE','GENERATION_PREPARATION_UNAVAILABLE'))
    then raise exception 'Generation receipt error status is inconsistent'; end if;
    return new;
end $$;
create trigger enterprise_ai_generation_control_receipt_immutable before insert or update or delete on enterprise_ai_generation_control_receipt
    for each row execute function enterprise_ai_generation_receipt_guard();
-- A consumed control challenge cannot commit without its durable original outcome, even after an audit failure.
create function enterprise_ai_generation_consumption_guard() returns trigger language plpgsql as $$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_generation_control_receipt where operation_id=new.operation_id)
    then raise exception 'Consumed generation challenge requires its original receipt'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_generation_consumption_receipt after update on enterprise_ai_generation_challenge
    deferrable initially deferred for each row execute function enterprise_ai_generation_consumption_guard();
