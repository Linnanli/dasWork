-- Shared X01/X03 records. This migration grants no service, diagnostic or inference permission.
create table enterprise_ai_task (
    id uuid primary key,
    instance_id smallint not null references enterprise_instance(id),
    subject_type varchar(8) not null check (subject_type in ('USER','SERVICE')),
    subject_id varchar(64) not null,
    created_session_ref uuid not null,
    created_instance_id uuid not null,
    state varchar(16) not null default 'READY' check (state in ('READY','RUNNING','STOPPING','CLOSED')),
    version bigint not null default 1 check (version>0),
    created_at timestamptz not null default clock_timestamp(),
    unique(id,subject_type,subject_id)
);
create table enterprise_ai_generation (
    task_id uuid not null references enterprise_ai_task(id),
    generation bigint not null check (generation>0),
    session_ref uuid not null,
    execution_instance_id uuid not null,
    thread_id varchar(128),
    native_turn_id varchar(128),
    model_id bigint not null,
    model_revision bigint not null,
    policy_epoch bigint not null check (policy_epoch>0),
    state varchar(16) not null check (state in ('READY','RUNNING','STOPPING','CLOSED')),
    created_at timestamptz not null default clock_timestamp(),
    primary key(task_id,generation),
    unique(task_id,generation,model_id,model_revision),
    foreign key(model_id,model_revision) references enterprise_ai_model_revision(model_id,revision)
);
create unique index enterprise_ai_generation_active on enterprise_ai_generation(task_id) where state in ('READY','RUNNING','STOPPING');
create table enterprise_ai_binding (
    id uuid primary key,
    task_id uuid not null,
    generation bigint not null,
    model_id bigint not null,
    model_revision bigint not null,
    purpose varchar(16) not null check (purpose in ('BUSINESS','DIAGNOSTIC')),
    check_id uuid,
    state varchar(16) not null check (state in ('PENDING','ACTIVE','REVOKED','EXPIRED')),
    created_at timestamptz not null default clock_timestamp(),
    unique(id,task_id,generation,model_id,model_revision,purpose),
    check ((purpose='DIAGNOSTIC')=(check_id is not null)),
    foreign key(task_id,generation,model_id,model_revision) references enterprise_ai_generation(task_id,generation,model_id,model_revision)
);
create table enterprise_ai_request (
    id uuid primary key,
    gateway_id varchar(64) not null,
    exchange_id uuid not null,
    task_id uuid not null,
    generation bigint not null,
    binding_id uuid not null,
    purpose varchar(16) not null,
    model_id bigint not null,
    model_revision bigint not null,
    received_at timestamptz not null,
    payload_hash char(64) not null check (payload_hash ~ '^[0-9a-f]{64}$'),
    admission_hash char(64) not null check (admission_hash ~ '^[0-9a-f]{64}$'),
    organization_snapshot jsonb not null check (jsonb_typeof(organization_snapshot)='object'),
    created_at timestamptz not null default clock_timestamp(),
    unique(gateway_id,exchange_id),
    unique(id,model_id,model_revision),
    foreign key(binding_id,task_id,generation,model_id,model_revision,purpose)
        references enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose)
);
create table enterprise_ai_attempt (
    id uuid primary key,
    request_id uuid not null,
    ordinal integer not null check (ordinal>0),
    model_id bigint not null,
    model_revision bigint not null,
    price_revision bigint not null,
    period char(7) not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
    upper_bound numeric(38,18) not null check (upper_bound>=0),
    confirmed_cost numeric(38,18) check (confirmed_cost>=0),
    dispatch_state varchar(16) not null default 'RESERVED' check (dispatch_state in ('RESERVED','DISPATCHED','REJECTED','UNKNOWN','SUCCEEDED','FAILED','CANCELLED')),
    accounting_state varchar(16) not null default 'RESERVED' check (accounting_state in ('RESERVED','UNKNOWN','SETTLED','RELEASED','REVIEW_REQUIRED')),
    version bigint not null default 1 check (version>0),
    created_at timestamptz not null default clock_timestamp(),
    unique(request_id,ordinal),
    foreign key(request_id,model_id,model_revision) references enterprise_ai_request(id,model_id,model_revision),
    foreign key(model_id,model_revision,price_revision) references enterprise_ai_price_revision(model_id,model_revision,revision),
    check ((accounting_state='SETTLED')=(confirmed_cost is not null))
);
create table enterprise_ai_attempt_scope (
    attempt_id uuid not null references enterprise_ai_attempt(id),
    scope_type varchar(16) not null check (scope_type in ('ENTERPRISE','DEPARTMENT','USER','SERVICE')),
    scope_id varchar(64) not null,
    organization_version bigint not null check (organization_version>0),
    primary key(attempt_id,scope_type,scope_id)
);
create index enterprise_ai_attempt_scope_backfill on enterprise_ai_attempt_scope(scope_type,scope_id,attempt_id);
create table enterprise_ai_budget_account (
    id uuid primary key,
    scope_type varchar(16) not null check (scope_type in ('ENTERPRISE','DEPARTMENT','USER','SERVICE')),
    scope_id varchar(64) not null,
    period char(7) not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
    limit_amount numeric(38,18) not null check (limit_amount>=0),
    settled numeric(38,18) not null default 0 check (settled>=0),
    reserved numeric(38,18) not null default 0 check (reserved>=0),
    version bigint not null default 1 check (version>0),
    unique(scope_type,scope_id,period,currency),
    check (limit_amount>=settled+reserved)
);
create table enterprise_ai_reservation (
    attempt_id uuid not null references enterprise_ai_attempt(id),
    account_id uuid not null references enterprise_ai_budget_account(id),
    amount numeric(38,18) not null check (amount>=0),
    remaining numeric(38,18) not null check (remaining>=0 and remaining<=amount),
    state varchar(16) not null check (state in ('RESERVED','UNKNOWN','SETTLED','RELEASED')),
    primary key(attempt_id,account_id),
    check ((state in ('SETTLED','RELEASED') and remaining=0) or state in ('RESERVED','UNKNOWN'))
);
create table enterprise_ai_ledger_entry (
    id uuid primary key,
    attempt_id uuid not null references enterprise_ai_attempt(id),
    account_id uuid not null references enterprise_ai_budget_account(id),
    event_type varchar(16) not null check (event_type in ('RESERVE','SETTLE','RELEASE','ADJUST')),
    amount numeric(38,18) not null check (amount>=0),
    event_id varchar(128) not null,
    evidence_ref varchar(128) not null,
    created_at timestamptz not null default clock_timestamp(),
    unique(account_id,event_id)
);
create table enterprise_ai_accounting_event (
    attempt_id uuid not null references enterprise_ai_attempt(id),
    event_id uuid not null,
    content_hash char(64) not null check (content_hash ~ '^[0-9a-f]{64}$'),
    result varchar(24) not null check (result in ('SETTLED','RELEASED','UNKNOWN','REVIEW_REQUIRED','EVIDENCE_CONFLICT')),
    evidence_ref varchar(128) not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(attempt_id,event_id)
);
create table enterprise_ai_body_manifest (
    id uuid primary key,
    attempt_id uuid not null references enterprise_ai_attempt(id),
    direction varchar(8) not null check (direction in ('REQUEST','RESPONSE')),
    received_at timestamptz not null,
    retention_days integer not null check (retention_days between 1 and 365),
    expires_at timestamptz not null,
    captured_through bigint not null default 0 check (captured_through>=0),
    next_sequence bigint not null default 0 check (next_sequence>=0),
    integrity varchar(16) not null default 'PARTIAL' check (integrity in ('COMPLETE','PARTIAL','SAVE_FAILED','EXPIRED')),
    terminal boolean not null default false,
    unique(attempt_id,direction),
    check (expires_at=received_at+retention_days*interval '1 day')
);
create table enterprise_ai_body_chunk (
    manifest_id uuid not null references enterprise_ai_body_manifest(id),
    sequence bigint not null check (sequence>=0),
    byte_offset bigint not null check (byte_offset>=0),
    payload bytea not null,
    content_hash char(64) not null check (content_hash ~ '^[0-9a-f]{64}$'),
    terminal boolean not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(manifest_id,sequence)
);
create table enterprise_ai_body_capacity (
    instance_id smallint primary key references enterprise_instance(id),
    limit_bytes bigint not null check (limit_bytes>0),
    occupied_bytes bigint not null default 0 check (occupied_bytes>=0),
    reserved_bytes bigint not null default 0 check (reserved_bytes>=0),
    max_request_bytes bigint not null check (max_request_bytes>0),
    max_response_bytes bigint not null check (max_response_bytes>0),
    max_stream_seconds integer not null check (max_stream_seconds between 1 and 3600),
    retention_days integer not null check (retention_days between 1 and 365),
    version bigint not null default 1 check (version>0),
    check (occupied_bytes+reserved_bytes<=limit_bytes)
);
create table enterprise_ai_capacity_reservation (
    attempt_id uuid primary key references enterprise_ai_attempt(id),
    request_bytes bigint not null check (request_bytes>=0),
    response_bound bigint not null check (response_bound>0),
    response_saved bigint not null default 0 check (response_saved>=0 and response_saved<=response_bound),
    remaining bigint not null check (remaining>=0 and remaining<=response_bound),
    state varchar(16) not null check (state in ('RESERVED','CAPTURED','RELEASED'))
);
create trigger enterprise_ai_request_immutable before update or delete on enterprise_ai_request for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_attempt_scope_immutable before update or delete on enterprise_ai_attempt_scope for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_ledger_entry_immutable before update or delete on enterprise_ai_ledger_entry for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_accounting_event_immutable before update or delete on enterprise_ai_accounting_event for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_body_chunk_immutable before update or delete on enterprise_ai_body_chunk for each row execute function enterprise_ai_reject_snapshot_mutation();

-- This common lock also covers creation of an optional account where no account row exists yet.
create function enterprise_ai_accounting_control_lock() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'accounting control is unavailable'; end if;
    return new;
end $$;
create trigger enterprise_ai_budget_control_lock before insert or update on enterprise_ai_budget_account for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_attempt_control_lock before insert or update on enterprise_ai_attempt for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_capacity_control_lock before insert or update on enterprise_ai_body_capacity for each row execute function enterprise_ai_accounting_control_lock();

create function enterprise_ai_accounting_identity_guard() returns trigger language plpgsql as $$
declare allowed text[];
begin
    if tg_op='DELETE' then raise exception 'retained accounting identity'; end if;
    allowed=case tg_table_name
        when 'enterprise_ai_task' then array['state','version']
        when 'enterprise_ai_generation' then array['state','thread_id','native_turn_id']
        when 'enterprise_ai_binding' then array['state']
        when 'enterprise_ai_attempt' then array['dispatch_state','accounting_state','confirmed_cost','version']
        when 'enterprise_ai_budget_account' then array['limit_amount','settled','reserved','version']
        when 'enterprise_ai_reservation' then array['remaining','state']
        when 'enterprise_ai_body_manifest' then array['captured_through','next_sequence','integrity','terminal']
        when 'enterprise_ai_capacity_reservation' then array['response_saved','remaining','state'] end;
    if (to_jsonb(new)-allowed)<>(to_jsonb(old)-allowed) then raise exception 'immutable accounting snapshot'; end if;
    if tg_table_name='enterprise_ai_generation' then
        if (old.thread_id is not null and new.thread_id is distinct from old.thread_id)
            or (old.native_turn_id is not null and new.native_turn_id is distinct from old.native_turn_id) then
            raise exception 'native context cannot be rebound'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_task_identity before update or delete on enterprise_ai_task for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_generation_identity before update or delete on enterprise_ai_generation for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_binding_identity before update or delete on enterprise_ai_binding for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_attempt_identity before update or delete on enterprise_ai_attempt for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_budget_identity before update or delete on enterprise_ai_budget_account for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_reservation_identity before update or delete on enterprise_ai_reservation for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_body_manifest_identity before update or delete on enterprise_ai_body_manifest for each row execute function enterprise_ai_accounting_identity_guard();
create trigger enterprise_ai_capacity_reservation_identity before update or delete on enterprise_ai_capacity_reservation for each row execute function enterprise_ai_accounting_identity_guard();

create function enterprise_ai_budget_totals_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_budget_account b where
        b.reserved<>(select coalesce(sum(r.remaining),0) from enterprise_ai_reservation r where r.account_id=b.id)
        or b.settled<>(select coalesce(sum(a.confirmed_cost),0) from enterprise_ai_reservation r
            join enterprise_ai_attempt a on a.id=r.attempt_id where r.account_id=b.id and a.accounting_state='SETTLED')) then
        raise exception 'budget summary differs from retained attempts'; end if;
    if exists(select 1 from enterprise_ai_attempt a join enterprise_ai_attempt_scope s on s.attempt_id=a.id
        join enterprise_ai_budget_account b on b.scope_type=s.scope_type and b.scope_id=s.scope_id and b.period=a.period and b.currency=a.currency
        where not exists(select 1 from enterprise_ai_reservation r where r.attempt_id=a.id and r.account_id=b.id)) then
        raise exception 'optional budget must backfill retained attempts'; end if;
    if exists(select 1 from enterprise_ai_reservation r join enterprise_ai_attempt a on a.id=r.attempt_id
        join enterprise_ai_budget_account b on b.id=r.account_id where r.amount<>a.upper_bound
        or b.period<>a.period or b.currency<>a.currency or not exists(select 1 from enterprise_ai_attempt_scope s
            where s.attempt_id=a.id and s.scope_type=b.scope_type and s.scope_id=b.scope_id)
        or r.remaining<>case when a.accounting_state in ('RESERVED','UNKNOWN','REVIEW_REQUIRED') then a.upper_bound else 0 end
        or (a.accounting_state='SETTLED' and r.state<>'SETTLED') or (a.accounting_state='RELEASED' and r.state<>'RELEASED')) then
        raise exception 'reservation differs from fixed attempt scope or cost'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_budget_totals after insert or update on enterprise_ai_budget_account deferrable initially deferred for each row execute function enterprise_ai_budget_totals_guard();
create constraint trigger enterprise_ai_reservation_totals after insert or update on enterprise_ai_reservation deferrable initially deferred for each row execute function enterprise_ai_budget_totals_guard();
create constraint trigger enterprise_ai_attempt_totals after insert or update on enterprise_ai_attempt deferrable initially deferred for each row execute function enterprise_ai_budget_totals_guard();

create function enterprise_ai_body_chunk_guard() returns trigger language plpgsql as $$
declare m enterprise_ai_body_manifest%rowtype;
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into m from enterprise_ai_body_manifest where id=new.manifest_id for update;
    if not found or m.terminal or m.integrity<>'PARTIAL' or m.expires_at<=clock_timestamp()
        or new.sequence<>m.next_sequence or new.byte_offset<>m.captured_through
        or encode(sha256(new.payload),'hex')<>new.content_hash
        or octet_length(new.payload)>4194304 or (octet_length(new.payload)=0 and not new.terminal) then
        raise exception 'body chunk requires the next exact durable bytes'; end if;
    return new;
end $$;
create trigger enterprise_ai_body_chunk_guard before insert on enterprise_ai_body_chunk for each row execute function enterprise_ai_body_chunk_guard();

create function enterprise_ai_body_totals_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_body_capacity c where
        c.occupied_bytes<>(select coalesce(sum(octet_length(payload)),0) from enterprise_ai_body_chunk)
        or c.reserved_bytes<>(select coalesce(sum(remaining),0) from enterprise_ai_capacity_reservation)) then
        raise exception 'body capacity differs from durable chunks and reservations'; end if;
    if exists(select 1 from enterprise_ai_body_manifest m where
        m.captured_through<>(select coalesce(sum(octet_length(c.payload)),0) from enterprise_ai_body_chunk c where c.manifest_id=m.id)
        or m.next_sequence<>(select count(*) from enterprise_ai_body_chunk c where c.manifest_id=m.id)
        or m.terminal<>exists(select 1 from enterprise_ai_body_chunk c where c.manifest_id=m.id and c.terminal)) then
        raise exception 'body watermark differs from durable bytes'; end if;
    if exists(select 1 from enterprise_ai_capacity_reservation r where
        r.request_bytes<>(select coalesce(sum(m.captured_through),0) from enterprise_ai_body_manifest m where m.attempt_id=r.attempt_id and m.direction='REQUEST')
        or r.response_saved<>(select coalesce(sum(m.captured_through),0) from enterprise_ai_body_manifest m where m.attempt_id=r.attempt_id and m.direction='RESPONSE')
        or r.remaining<>case when r.state='RESERVED' then r.response_bound-r.response_saved else 0 end) then
        raise exception 'attempt capacity differs from captured bytes'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_body_capacity_totals after insert or update on enterprise_ai_body_capacity deferrable initially deferred for each row execute function enterprise_ai_body_totals_guard();
create constraint trigger enterprise_ai_body_manifest_totals after insert or update on enterprise_ai_body_manifest deferrable initially deferred for each row execute function enterprise_ai_body_totals_guard();
create constraint trigger enterprise_ai_body_chunk_totals after insert on enterprise_ai_body_chunk deferrable initially deferred for each row execute function enterprise_ai_body_totals_guard();
create constraint trigger enterprise_ai_body_reservation_totals after insert or update on enterprise_ai_capacity_reservation deferrable initially deferred for each row execute function enterprise_ai_body_totals_guard();
