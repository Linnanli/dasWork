-- PRICE_V1 amounts use twelve decimal places. Refuse a lossy upgrade; never round retained evidence in a migration.
do $$
begin
    if exists(select 1 from enterprise_ai_attempt where upper_bound<>trunc(upper_bound,12) or confirmed_cost<>trunc(confirmed_cost,12))
        or exists(select 1 from enterprise_ai_budget_account where limit_amount<>trunc(limit_amount,12) or settled<>trunc(settled,12) or reserved<>trunc(reserved,12))
        or exists(select 1 from enterprise_ai_reservation where amount<>trunc(amount,12) or remaining<>trunc(remaining,12))
        or exists(select 1 from enterprise_ai_ledger_entry where amount<>trunc(amount,12)) then
        raise exception 'PRICE_V1 retained amount requires explicit evidence review; lossy migration refused';
    end if;
end $$;
-- A numeric(38,12) typmod rounds BEFORE a CHECK/trigger can see excess precision. A domain keeps the same
-- value range but rejects excess scale before coercion, including writes from other SQL clients.
create domain enterprise_ai_money_v1 as numeric check (scale(value)<=12 and value>=0 and value<1e26);
alter table enterprise_ai_attempt alter column upper_bound type enterprise_ai_money_v1 using upper_bound::numeric(38,12),
    alter column confirmed_cost type enterprise_ai_money_v1 using confirmed_cost::numeric(38,12);
alter table enterprise_ai_budget_account alter column limit_amount type enterprise_ai_money_v1 using limit_amount::numeric(38,12),
    alter column settled type enterprise_ai_money_v1 using settled::numeric(38,12), alter column reserved type enterprise_ai_money_v1 using reserved::numeric(38,12);
alter table enterprise_ai_reservation alter column amount type enterprise_ai_money_v1 using amount::numeric(38,12),
    alter column remaining type enterprise_ai_money_v1 using remaining::numeric(38,12);
alter table enterprise_ai_ledger_entry alter column amount type enterprise_ai_money_v1 using amount::numeric(38,12);

-- Host-provisioned isolated acceptance limit. This is a projection of the SAME attempts, not a second billing ledger.
-- No period or reset operation exists. Enrolling a gateway backfills its entire retained history.
create table enterprise_ai_acceptance_envelope (
    id varchar(64) primary key check (id ~ '^[A-Za-z0-9._-]{1,64}$'),
    authorization_scope varchar(128) not null check (length(authorization_scope)>0),
    currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
    limit_amount enterprise_ai_money_v1 not null,
    settled enterprise_ai_money_v1 not null default 0,
    reserved enterprise_ai_money_v1 not null default 0,
    version bigint not null default 1 check (version>0),
    created_at timestamptz not null default clock_timestamp(),
    check (settled+reserved<=limit_amount)
);
create table enterprise_ai_acceptance_gateway (
    gateway_id varchar(64) primary key references enterprise_ai_gateway_service_identity(gateway_id),
    envelope_id varchar(64) not null references enterprise_ai_acceptance_envelope(id),
    created_at timestamptz not null default clock_timestamp(),
    unique(gateway_id,envelope_id)
);
create table enterprise_ai_acceptance_attempt (
    attempt_id uuid primary key references enterprise_ai_attempt(id),
    gateway_id varchar(64) not null,
    envelope_id varchar(64) not null,
    created_at timestamptz not null default clock_timestamp(),
    foreign key(gateway_id,envelope_id) references enterprise_ai_acceptance_gateway(gateway_id,envelope_id)
);
create index enterprise_ai_acceptance_attempt_projection on enterprise_ai_acceptance_attempt(envelope_id,attempt_id);
create table enterprise_ai_acceptance_event (
    id uuid primary key,
    envelope_id varchar(64) not null references enterprise_ai_acceptance_envelope(id),
    event_type varchar(24) not null check (event_type in ('ENVELOPE_CONFIGURED','GATEWAY_ENROLLED')),
    gateway_id varchar(64) references enterprise_ai_acceptance_gateway(gateway_id),
    created_at timestamptz not null default clock_timestamp(),
    check ((event_type='GATEWAY_ENROLLED')=(gateway_id is not null))
);
create trigger enterprise_ai_acceptance_gateway_immutable before update or delete on enterprise_ai_acceptance_gateway
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_acceptance_attempt_immutable before update or delete on enterprise_ai_acceptance_attempt
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_acceptance_event_immutable before update or delete on enterprise_ai_acceptance_event
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_acceptance_identity_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' or (to_jsonb(new)-array['settled','reserved','version'])<>(to_jsonb(old)-array['settled','reserved','version']) then
        raise exception 'acceptance authorization cannot be replaced or reset'; end if;
    return new;
end $$;
create trigger enterprise_ai_acceptance_identity before update or delete on enterprise_ai_acceptance_envelope
    for each row execute function enterprise_ai_acceptance_identity_guard();
create trigger enterprise_ai_acceptance_control before insert or update on enterprise_ai_acceptance_envelope
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_acceptance_gateway_control before insert on enterprise_ai_acceptance_gateway
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_acceptance_attempt_control before insert on enterprise_ai_acceptance_attempt
    for each row execute function enterprise_ai_accounting_control_lock();
create function enterprise_ai_acceptance_totals_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_acceptance_attempt x join enterprise_ai_attempt a on a.id=x.attempt_id
        join enterprise_ai_request r on r.id=a.request_id join enterprise_ai_acceptance_envelope e on e.id=x.envelope_id
        where r.gateway_id<>x.gateway_id or a.currency<>e.currency) then
        raise exception 'acceptance reference differs from retained attempt owner or currency'; end if;
    if exists(select 1 from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id
        join enterprise_ai_acceptance_gateway g on g.gateway_id=r.gateway_id where not exists
        (select 1 from enterprise_ai_acceptance_attempt x where x.attempt_id=a.id and x.gateway_id=g.gateway_id and x.envelope_id=g.envelope_id)) then
        raise exception 'acceptance enrollment must include every retained gateway attempt'; end if;
    if exists(select 1 from enterprise_ai_acceptance_envelope e where
        e.settled<>(select coalesce(sum(a.confirmed_cost),0) from enterprise_ai_acceptance_attempt x join enterprise_ai_attempt a on a.id=x.attempt_id
            where x.envelope_id=e.id and a.accounting_state='SETTLED')
        or e.reserved<>(select coalesce(sum(a.upper_bound),0) from enterprise_ai_acceptance_attempt x join enterprise_ai_attempt a on a.id=x.attempt_id
            where x.envelope_id=e.id and a.accounting_state in ('RESERVED','UNKNOWN','REVIEW_REQUIRED'))) then
        raise exception 'acceptance summary differs from retained attempts'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_acceptance_totals after insert or update on enterprise_ai_acceptance_envelope
    deferrable initially deferred for each row execute function enterprise_ai_acceptance_totals_guard();
create constraint trigger enterprise_ai_acceptance_gateway_totals after insert on enterprise_ai_acceptance_gateway
    deferrable initially deferred for each row execute function enterprise_ai_acceptance_totals_guard();
create constraint trigger enterprise_ai_acceptance_reference_totals after insert on enterprise_ai_acceptance_attempt
    deferrable initially deferred for each row execute function enterprise_ai_acceptance_totals_guard();
create constraint trigger enterprise_ai_acceptance_attempt_totals after insert or update on enterprise_ai_attempt
    deferrable initially deferred for each row execute function enterprise_ai_acceptance_totals_guard();
