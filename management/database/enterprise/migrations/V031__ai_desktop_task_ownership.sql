-- Signed task creation records metadata only; it grants no generation, lease, credential or dispatch.
create table enterprise_ai_task_create_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null unique,
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null references sys_user(user_id),
    client_task_id uuid not null,
    native_thread_id varchar(128) not null check (native_thread_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    body_hash varchar(64) not null check (body_hash ~ '^[0-9a-f]{64}$'),
    nonce varchar(64) not null check (nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    check (expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check (consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create index enterprise_ai_task_create_pending on enterprise_ai_task_create_challenge(session_ref,expires_at) where consumed_at is null;

create table enterprise_ai_desktop_task_owner (
    task_id uuid primary key references enterprise_ai_task(id),
    actor_id bigint not null references sys_user(user_id),
    operation_id uuid not null unique references enterprise_ai_task_create_challenge(operation_id),
    created_session_ref uuid not null references enterprise_ai_desktop_session(ref),
    created_instance_id uuid not null references enterprise_ai_execution_instance(id),
    client_task_id uuid not null,
    created_at timestamptz not null default clock_timestamp(),
    unique(actor_id,client_task_id)
);
create table enterprise_ai_task_thread (
    instance_id smallint not null references enterprise_instance(id),
    native_thread_id varchar(128) not null check (native_thread_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    subject_type varchar(8) not null check (subject_type='USER'),
    subject_id varchar(64) not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(instance_id,native_thread_id),
    unique(task_id,native_thread_id),
    foreign key(task_id,subject_type,subject_id) references enterprise_ai_task(id,subject_type,subject_id)
);
create table enterprise_ai_task_create_receipt (
    operation_id uuid primary key references enterprise_ai_task_create_challenge(operation_id),
    task_id uuid not null unique references enterprise_ai_desktop_task_owner(task_id),
    task_version bigint not null check (task_version=1),
    created_at timestamptz not null default clock_timestamp()
);

create function enterprise_ai_task_create_challenge_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'Task creation challenge history is retained'; end if;
    if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at')
        or old.consumed_at is not null or new.consumed_at is null
    then raise exception 'Task creation challenge identity and consumption are immutable'; end if;
    new.consumed_at=clock_timestamp();
    if new.consumed_at>=old.expires_at then raise exception 'Task creation challenge expired'; end if;
    return new;
end;
$$;
create trigger enterprise_ai_task_create_challenge_immutable before update or delete on enterprise_ai_task_create_challenge
    for each row execute function enterprise_ai_task_create_challenge_guard();

create function enterprise_ai_desktop_task_owner_guard() returns trigger language plpgsql as $$
declare c enterprise_ai_task_create_challenge; t enterprise_ai_task; origin enterprise_ai_desktop_session; proof enterprise_ai_execution_instance;
begin
    if tg_op<>'INSERT' then raise exception 'Permanent Desktop task owner is immutable'; end if;
    select * into c from enterprise_ai_task_create_challenge where operation_id=new.operation_id;
    select * into t from enterprise_ai_task where id=new.task_id;
    select * into origin from enterprise_ai_desktop_session where ref=c.session_ref;
    select * into proof from enterprise_ai_execution_instance where id=c.execution_instance_id;
    if c.id is null or t.id is null or origin.ref is null or proof.id is null or c.consumed_at is null
       or c.task_id<>new.task_id or c.actor_id<>new.actor_id or c.client_task_id<>new.client_task_id
       or new.created_session_ref<>c.session_ref or new.created_instance_id<>c.execution_instance_id
       or proof.session_ref<>c.session_ref or origin.actor_id<>c.actor_id
       or origin.revoked_at is not null or origin.purpose<>'NORMAL' or origin.expires_at<=clock_timestamp()
       or proof.expires_at<=clock_timestamp() or t.subject_type<>'USER' or t.subject_id<>c.actor_id::text
       or t.instance_id<>origin.instance_id or t.created_session_ref<>c.session_ref or t.created_instance_id<>c.execution_instance_id
    then raise exception 'Task owner does not match its consumed current Desktop proof'; end if;
    return new;
end;
$$;
create trigger enterprise_ai_desktop_task_owner_immutable before insert or update or delete on enterprise_ai_desktop_task_owner
    for each row execute function enterprise_ai_desktop_task_owner_guard();

create function enterprise_ai_task_create_history_guard() returns trigger language plpgsql as $$
declare c enterprise_ai_task_create_challenge;
begin
    if tg_op<>'INSERT' then raise exception 'Task creation history is immutable'; end if;
    select challenge.* into c from enterprise_ai_task_create_challenge challenge
        join enterprise_ai_desktop_task_owner owner on owner.operation_id=challenge.operation_id
        where owner.task_id=new.task_id;
    if c.id is null or c.consumed_at is null then raise exception 'Task creation authority is missing'; end if;
    if tg_table_name='enterprise_ai_task_thread' then
        if new.instance_id<>1 or new.native_thread_id<>c.native_thread_id or new.subject_type<>'USER' or new.subject_id<>c.actor_id::text
        then raise exception 'Native thread cannot be transferred to another task or owner'; end if;
    elsif new.operation_id<>c.operation_id or new.task_version<>1 then raise exception 'Task receipt changed original operation'; end if;
    return new;
end;
$$;
create trigger enterprise_ai_task_thread_immutable before insert or update or delete on enterprise_ai_task_thread
    for each row execute function enterprise_ai_task_create_history_guard();
create trigger enterprise_ai_task_create_receipt_immutable before insert or update or delete on enterprise_ai_task_create_receipt
    for each row execute function enterprise_ai_task_create_history_guard();
