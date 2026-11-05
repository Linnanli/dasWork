-- Preserve verified configuration facts with the original check acceptance, never a second price calculator.
create table enterprise_ai_native_model_check_cost_source (
    operation_id uuid primary key references enterprise_ai_native_model_check_intent(operation_id),
    check_id uuid not null unique references enterprise_ai_native_model_check_intent(check_id),
    qualification_binding jsonb not null check(jsonb_typeof(qualification_binding)='object'),
    deployment_id uuid not null,
    config_digest char(64) not null check(config_digest ~ '^[0-9a-f]{64}$'),
    effective_cost_digest char(64) not null check(effective_cost_digest ~ '^[0-9a-f]{64}$'),
    cost_expectation jsonb not null check(jsonb_typeof(cost_expectation)='object'),
    currency_source jsonb not null check(jsonb_typeof(currency_source)='object'),
    retention_source jsonb not null check(jsonb_typeof(retention_source)='object'),
    observed_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp()
);

create function enterprise_ai_native_model_check_cost_source_guard()
returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'native check cost sources are immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed'
        or new.observed_at<clock_timestamp()-interval '10 seconds' or new.observed_at>clock_timestamp()
        or not exists(select 1 from enterprise_ai_native_model_check_intent d
            join enterprise_ai_operation o on o.id=d.operation_id
            join enterprise_ai_native_model_revision n
                on (n.model_id,n.model_revision,n.price_revision)=(d.model_id,d.model_revision,d.price_revision)
            where d.operation_id=new.operation_id and d.check_id=new.check_id and o.state='ACCEPTED' and not o.cancel_requested
                and d.qualification_binding=new.qualification_binding
                and d.qualification_binding=enterprise_ai_native_model_business_binding(d.model_id,d.model_revision,d.price_revision)
                and d.deployment_id=new.deployment_id and n.deployment_id=new.deployment_id
                and d.config_digest=new.config_digest and d.effective_cost_digest=new.effective_cost_digest
                and n.effective_cost_digest=new.effective_cost_digest
                and new.cost_expectation->>'effectiveCostDigest'=new.effective_cost_digest
                and new.cost_expectation->'pricing'=n.effective_cost_snapshot
                and new.currency_source->>'enterpriseId'=(select public_id::text from enterprise_ai_desktop_identity where instance_id=1)
                and new.currency_source->>'modelId'=d.model_id::text
                and new.currency_source->>'modelRevision'=d.model_revision::text
                and new.currency_source->>'priceRevision'=d.price_revision::text
                and new.currency_source->>'configDigest'=d.config_digest
                and new.currency_source->>'effectiveCostDigest'=d.effective_cost_digest
                and (new.currency_source->>'validUntil')::timestamptz>=d.expires_at
                and d.expires_at>clock_timestamp())
        or exists(select 1 from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id)
        or exists(select 1 from enterprise_ai_native_model_check_result where operation_id=new.operation_id)
    then raise exception 'native check cost source requires the current original acceptance before Key issuance'; end if;
    new.recorded_at:=clock_timestamp();
    return new;
end $function$;
create trigger native_check_cost_source_guard before insert or update or delete
    on enterprise_ai_native_model_check_cost_source for each row
    execute function enterprise_ai_native_model_check_cost_source_guard();
