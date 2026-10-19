-- Pricing evidence uses the original attempt/accounting chain. No admission, diagnostic or dispatch permission is created.
create table enterprise_ai_attempt_pricing (
    attempt_id uuid primary key references enterprise_ai_attempt(id),
    price_snapshot_hash char(64) not null check (price_snapshot_hash ~ '^[0-9a-f]{64}$'),
    config_digest char(64) not null check (config_digest ~ '^[0-9a-f]{64}$'),
    wire_profile varchar(32) not null check (wire_profile in ('CHAT_JSON','CHAT_SSE','RESPONSES_JSON','RESPONSES_SSE')),
    usage_profile varchar(40) not null check (usage_profile in ('DEEPSEEK_CHAT_USAGE_V1','DEEPSEEK_RESPONSES_USAGE_V1')),
    upstream_model varchar(256) not null,
    input_bound bigint not null check (input_bound>0),
    output_bound bigint not null check (output_bound>0),
    quantity_profile varchar(40) not null check (quantity_profile='INPUT_EXCLUDES_CACHE_READ_V1'),
    rounding_profile varchar(16) not null check (rounding_profile='PRICE_V1'),
    created_at timestamptz not null default clock_timestamp(),
    check ((wire_profile in ('CHAT_JSON','CHAT_SSE'))=(usage_profile='DEEPSEEK_CHAT_USAGE_V1'))
);
create trigger enterprise_ai_attempt_pricing_immutable before update or delete on enterprise_ai_attempt_pricing
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_attempt_pricing_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_attempt a join enterprise_ai_price_revision p on p.model_id=a.model_id
        and p.model_revision=a.model_revision and p.revision=a.price_revision join enterprise_ai_model_revision m
        on m.model_id=a.model_id and m.revision=a.model_revision where a.id=new.attempt_id and
        new.price_snapshot_hash=encode(sha256(convert_to(p.snapshot::text,'UTF8')),'hex') and new.config_digest=m.config_digest
        and new.upstream_model=m.snapshot->>'upstreamModel' and new.input_bound=(m.snapshot->>'contextTokens')::bigint
        and new.output_bound=(m.snapshot->>'maxOutputTokens')::bigint) then
        raise exception 'pricing context requires original immutable price and complete model bounds'; end if;
    return new;
end $$;
create trigger enterprise_ai_attempt_pricing_guard before insert on enterprise_ai_attempt_pricing
    for each row execute function enterprise_ai_attempt_pricing_guard();
create table enterprise_ai_usage_evidence (
    attempt_id uuid not null references enterprise_ai_attempt_pricing(attempt_id),
    event_id uuid not null,
    content_hash char(64) not null check (content_hash ~ '^[0-9a-f]{64}$'),
    provider_request_id varchar(128) not null,
    response_hash char(64) not null check (response_hash ~ '^[0-9a-f]{64}$'),
    terminal_sequence bigint not null check (terminal_sequence>=0),
    captured_through bigint not null check (captured_through>=0),
    normalized_usage jsonb check (jsonb_typeof(normalized_usage)='object'),
    observed_cost enterprise_ai_money_v1,
    cost_source varchar(16) not null check (cost_source in ('USAGE_PRICED','UNKNOWN')),
    result varchar(24) not null check (result in ('SETTLED','UNKNOWN','REVIEW_REQUIRED','EVIDENCE_CONFLICT')),
    reason varchar(40),
    provider_billing_evidence varchar(16) not null default 'UNVERIFIED' check (provider_billing_evidence='UNVERIFIED'),
    created_at timestamptz not null default clock_timestamp(),
    primary key(attempt_id,event_id),
    foreign key(attempt_id,event_id) references enterprise_ai_accounting_event(attempt_id,event_id),
    check ((cost_source='USAGE_PRICED' and observed_cost is not null and normalized_usage is not null and reason is null)
        or (cost_source='UNKNOWN' and observed_cost is null and normalized_usage is null and reason is not null and result='UNKNOWN'))
);
create trigger enterprise_ai_usage_evidence_immutable before update or delete on enterprise_ai_usage_evidence
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_usage_evidence_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_accounting_event e where e.attempt_id=new.attempt_id and e.event_id=new.event_id and e.result=new.result and e.evidence_ref='response:'||new.response_hash)
        or not exists(select 1 from enterprise_ai_body_manifest m where m.attempt_id=new.attempt_id and m.direction='RESPONSE'
            and m.terminal and m.integrity='COMPLETE' and m.next_sequence=new.terminal_sequence+1 and m.captured_through=new.captured_through
            and new.response_hash=(select encode(sha256(coalesce(string_agg(c.payload,''::bytea order by c.sequence),''::bytea)),'hex') from enterprise_ai_body_chunk c where c.manifest_id=m.id)) then
        raise exception 'usage evidence requires original committed terminal response and accounting event'; end if;
    return new;
end $$;
create trigger enterprise_ai_usage_evidence_guard before insert on enterprise_ai_usage_evidence
    for each row execute function enterprise_ai_usage_evidence_guard();

-- Durable fail-closed pause; resolving a review needs a future explicit evidence-authorized owner, not a startup/reset path.
create table enterprise_ai_billing_model_pause (
    model_id bigint primary key references enterprise_ai_model(id),
    first_attempt_id uuid not null references enterprise_ai_attempt(id),
    reason varchar(32) not null check (reason in ('UPPER_BOUND_EXCEEDED','LEGACY_REVIEW_REQUIRED')),
    created_at timestamptz not null default clock_timestamp()
);
create table enterprise_ai_cost_anomaly (
    attempt_id uuid primary key references enterprise_ai_attempt(id),
    event_id uuid not null,
    observed_cost enterprise_ai_money_v1 not null,
    evidence_ref varchar(128) not null,
    created_at timestamptz not null default clock_timestamp(),
    foreign key(attempt_id,event_id) references enterprise_ai_accounting_event(attempt_id,event_id) deferrable initially deferred
);
create trigger enterprise_ai_billing_pause_immutable before update or delete on enterprise_ai_billing_model_pause
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_cost_anomaly_immutable before update or delete on enterprise_ai_cost_anomaly
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_billing_pause_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_table_name='enterprise_ai_billing_model_pause' then
        if not exists(select 1 from enterprise_ai_attempt a where a.id=new.first_attempt_id and a.model_id=new.model_id and a.accounting_state='REVIEW_REQUIRED') then
            raise exception 'billing pause requires retained review'; end if;
    elsif not exists(select 1 from enterprise_ai_attempt a where a.id=new.attempt_id and a.accounting_state='REVIEW_REQUIRED' and new.observed_cost>a.upper_bound) then
        raise exception 'cost anomaly requires over-bound review'; end if;
    return new;
end $$;
create trigger enterprise_ai_billing_pause_guard before insert on enterprise_ai_billing_model_pause
    for each row execute function enterprise_ai_billing_pause_guard();
create trigger enterprise_ai_cost_anomaly_guard before insert on enterprise_ai_cost_anomaly
    for each row execute function enterprise_ai_billing_pause_guard();
create function enterprise_ai_billing_admission_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_billing_model_pause where model_id=new.model_id) then raise exception 'billing model paused'; end if;
    return new;
end $$;
create trigger enterprise_ai_billing_admission_guard before insert on enterprise_ai_attempt
    for each row execute function enterprise_ai_billing_admission_guard();
create function enterprise_ai_billing_review_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_attempt a where a.accounting_state='REVIEW_REQUIRED' and not exists
        (select 1 from enterprise_ai_billing_model_pause p where p.model_id=a.model_id)) then raise exception 'review requires model pause'; end if;
    if exists(select 1 from enterprise_ai_cost_anomaly x join enterprise_ai_accounting_event e on e.attempt_id=x.attempt_id and e.event_id=x.event_id
        where e.result<>'REVIEW_REQUIRED' or e.evidence_ref<>x.evidence_ref) then raise exception 'cost anomaly requires original review evidence'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_billing_review after insert or update on enterprise_ai_attempt
    deferrable initially deferred for each row execute function enterprise_ai_billing_review_guard();
create constraint trigger enterprise_ai_cost_anomaly_review after insert on enterprise_ai_cost_anomaly
    deferrable initially deferred for each row execute function enterprise_ai_billing_review_guard();
alter table enterprise_ai_control_outbox drop constraint enterprise_ai_control_outbox_event_type_check;
alter table enterprise_ai_control_outbox add constraint enterprise_ai_control_outbox_event_type_check check
    (event_type in ('GRANT_CHANGED','DEFAULT_CHANGED','MODEL_DISABLED','PROVIDER_DISABLED','ORGANIZATION_CHANGED','CATALOG_CHANGED','BILLING_MODEL_PAUSED'));
-- Old reviews remain unresolved; no amount is invented from a hash or a missing historical usage field.
do $$
declare paused record;
begin
    for paused in select distinct on(model_id) model_id,id from enterprise_ai_attempt where accounting_state='REVIEW_REQUIRED' order by model_id,created_at,id loop
        insert into enterprise_ai_billing_model_pause(model_id,first_attempt_id,reason) values(paused.model_id,paused.id,'LEGACY_REVIEW_REQUIRED');
        update enterprise_ai_control_state set version=version+1,policy_epoch=policy_epoch+1,catalog_version=catalog_version+1,updated_at=clock_timestamp() where instance_id=1;
        insert into enterprise_ai_control_outbox(id,event_type,target_type,target_id,aggregate_version,control_version,policy_epoch,organization_version)
            select gen_random_uuid(),'BILLING_MODEL_PAUSED','MODEL',paused.model_id,1,version,policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1;
    end loop;
end $$;
