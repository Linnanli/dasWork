-- A retained one-shot stop intent for a known native process, never a fleet inventory or retirement permit.
-- No public command, automatic stop, business dependency removal or physical DELETE is enabled here.
create table enterprise_ai_native_process_quiesce (
    id uuid primary key,
    channel_digest varchar(64) not null check(channel_digest ~ '^[0-9a-f]{64}$'),
    process_id uuid not null unique,
    quiesce_id uuid not null unique,
    recorded_at timestamptz not null default clock_timestamp(),
    unique(channel_digest,process_id), unique(id,process_id)
);
create table enterprise_ai_native_process_quiesce_fact (
    id uuid primary key, intent_id uuid not null references enterprise_ai_native_process_quiesce(id),
    kind varchar(16) not null check(kind in ('ACK','OBSERVATION','UNKNOWN')),
    scope varchar(32) not null check(scope='PROCESS_LOCAL_HANDLERS'),
    observed_process_id uuid, observed_quiesce_id uuid,
    native_state varchar(16), active_handlers bigint, uncertain_handlers bigint,
    handler_drained boolean, observed_at timestamptz,
    recorded_at timestamptz not null default clock_timestamp(),
    foreign key(intent_id,observed_process_id) references enterprise_ai_native_process_quiesce(id,process_id),
    check (
        (kind='UNKNOWN' and observed_process_id is null and observed_quiesce_id is null
            and native_state is null and active_handlers is null and uncertain_handlers is null
            and handler_drained is null and observed_at is null)
        or
        (kind in ('ACK','OBSERVATION') and observed_process_id is not null
            and native_state is not null and native_state in ('STARTING','ACCEPTING','QUIESCING','STOPPED','FAILED')
            and active_handlers is not null and active_handlers>=0
            and uncertain_handlers is not null and uncertain_handlers>=0
            and handler_drained is not null and observed_at is not null
            and (native_state<>'QUIESCING' or observed_quiesce_id is not null)
            and (native_state<>'ACCEPTING' or observed_quiesce_id is null)
            and handler_drained=(native_state='QUIESCING' and active_handlers=0 and uncertain_handlers=0)
            and (kind<>'ACK' or native_state='QUIESCING'))
    )
);
create function enterprise_ai_native_process_quiesce_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'original native process quiesce cannot be reset, replaced or removed'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'native process quiesce requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_process_quiesce_guard before insert or update or delete on enterprise_ai_native_process_quiesce
    for each row execute function enterprise_ai_native_process_quiesce_guard();
create function enterprise_ai_native_process_quiesce_fact_guard() returns trigger language plpgsql as $$
declare original enterprise_ai_native_process_quiesce%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'retained original native process fact'; end if;
    perform id from enterprise_instance where id=1 for update;
    select * into original from enterprise_ai_native_process_quiesce where id=new.intent_id for share;
    if original.id is null or (new.observed_quiesce_id is not null and new.observed_quiesce_id<>original.quiesce_id) then
        raise exception 'native process fact differs from original stop intent';
    end if;
    new.recorded_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_process_quiesce_fact_guard before insert or update or delete on enterprise_ai_native_process_quiesce_fact
    for each row execute function enterprise_ai_native_process_quiesce_fact_guard();
create unique index enterprise_ai_native_process_quiesce_original_ack on enterprise_ai_native_process_quiesce_fact(intent_id) where kind='ACK';
create index enterprise_ai_native_process_quiesce_fact_order on enterprise_ai_native_process_quiesce_fact(intent_id,recorded_at,id);
