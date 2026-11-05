-- Reuse original check source storage for change-time private-channel adoption.
-- A managed channel is not a host/PID proof; legacy source rows and checksums retain their original meanings.
alter table enterprise_ai_native_model_check_fleet_source add column contract_version varchar(40) not null
    default 'NATIVE_DIRECT_INGRESS_V1'
    check(contract_version in ('NATIVE_DIRECT_INGRESS_V1','NATIVE_MANAGED_CONFIGURATION_V2'));
alter table enterprise_ai_native_model_check_fleet_source alter column capture_id drop not null;
alter table enterprise_ai_native_model_check_fleet_source add constraint native_check_source_capture_profile
    check((contract_version='NATIVE_DIRECT_INGRESS_V1')=(capture_id is not null));

-- A newly accepted configuration on this single-worker channel is a known deployment change.
-- Reuse its original check journal; no periodic runtime probe or new deployment ledger is introduced.
create or replace function enterprise_ai_native_confirmation_runtime(channel text, original uuid) returns uuid
language sql stable as $function$
    select coalesce((select (s.serving_source->>'runtimeId')::uuid
        from enterprise_ai_native_model_check_fleet_source s
        where s.contract_version='NATIVE_MANAGED_CONFIGURATION_V2' and s.serving_source->>'channelDigest'=channel
        order by s.observed_at desc,s.operation_id desc limit 1),original)
$function$;

create or replace function enterprise_ai_native_model_check_fleet_source_guard()
returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'original check fleet sources are immutable'; end if;
    if new.contract_version='NATIVE_MANAGED_CONFIGURATION_V2' then
        if current_setting('transaction_isolation')<>'read committed'
            or new.capture_id is not null
            or new.observed_at<clock_timestamp()-interval '10 seconds' or new.observed_at>clock_timestamp()
            or new.serving_source->>'profile' is distinct from new.contract_version
            or not new.serving_source ?& array['profile','channelDigest','runtimeId','checkedAt','adoption','priceRetention','credentialProof','pricingDigest']
            or new.serving_source-array['profile','channelDigest','runtimeId','checkedAt','adoption','priceRetention','credentialProof','pricingDigest']<>'{}'::jsonb
            or (new.serving_source->>'channelDigest' ~ '^[a-f0-9]{64}$') is distinct from true
            or (new.serving_source->>'runtimeId' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') is distinct from true
            or jsonb_typeof(new.serving_source->'adoption') is distinct from 'object'
            or jsonb_typeof(new.serving_source->'priceRetention') is distinct from 'object'
            or jsonb_typeof(new.serving_source->'credentialProof') is distinct from 'object'
            or (new.serving_source->>'checkedAt')::timestamptz is distinct from new.observed_at
            or not exists(select 1 from enterprise_ai_native_model_check_intent d
                join enterprise_ai_operation o on o.id=d.operation_id
                join enterprise_ai_native_model_check_cost_source c on c.operation_id=d.operation_id and c.check_id=d.check_id
                where d.operation_id=new.operation_id and d.check_id=new.check_id and o.state='ACCEPTED' and not o.cancel_requested
                    and d.qualification_binding=new.qualification_binding and c.qualification_binding=new.qualification_binding
                    and d.qualification_binding=enterprise_ai_native_model_business_binding(d.model_id,d.model_revision,d.price_revision)
                    and c.retention_source=new.serving_source and c.observed_at=new.observed_at
                    and new.serving_source->>'pricingDigest'=c.currency_source->>'pricingDigest'
                    and new.serving_source#>>'{adoption,deploymentId}'=d.deployment_id::text
                    and new.serving_source#>>'{adoption,effectiveCostDigest}'=d.effective_cost_digest
                    and new.serving_source#>>'{adoption,modelId}'=d.model_id::text
                    and new.serving_source#>>'{adoption,modelRevision}'=d.model_revision::text
                    and new.serving_source#>>'{adoption,priceRevision}'=d.price_revision::text
                    and new.serving_source#>>'{adoption,route}'='dw-model-'||d.model_id||'-r'||d.model_revision||'-p'||d.price_revision)
            or exists(select 1 from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id)
            or exists(select 1 from enterprise_ai_native_model_check_result where operation_id=new.operation_id)
        then raise exception 'native managed configuration requires original acceptance before Key issuance'; end if;
        new.recorded_at=clock_timestamp();return new;
    end if;
    if current_setting('transaction_isolation')<>'read committed'
        or new.observed_at<clock_timestamp()-interval '10 seconds' or new.observed_at>clock_timestamp()
        or not exists(select 1 from enterprise_ai_native_model_check_intent d
            join enterprise_ai_native_model_check_cost_source c on c.operation_id=d.operation_id and c.check_id=d.check_id
            join enterprise_ai_operation o on o.id=d.operation_id
            join enterprise_ai_native_direct_ingress i on i.capture_id=new.capture_id
            where d.operation_id=new.operation_id and d.check_id=new.check_id and o.state='ACCEPTED' and not o.cancel_requested
                and d.expires_at>clock_timestamp() and i.usable_until>clock_timestamp()
                and d.qualification_binding=new.qualification_binding and c.qualification_binding=new.qualification_binding
                and d.qualification_binding=enterprise_ai_native_model_business_binding(d.model_id,d.model_revision,d.price_revision)
                and new.serving_source->>'captureId'=new.capture_id::text
                and new.serving_source->>'ingressSha256'=i.ingress_sha256
                and new.serving_source->>'routeSha256'=i.route_sha256
                and (new.serving_source->>'observedAt')::timestamptz=new.observed_at and c.observed_at=new.observed_at
                and jsonb_array_length(c.retention_source->'channels'->'workers')=1
                and c.retention_source->'channels'->'workers'->0=new.serving_source->'worker')
        or exists(select 1 from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id)
        or exists(select 1 from enterprise_ai_native_model_check_result where operation_id=new.operation_id)
    then raise exception 'fleet source requires original current acceptance before Key issuance'; end if;
    new.recorded_at:=clock_timestamp();return new;
end $function$;
