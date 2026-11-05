-- Operator-signed actual direct port mapping, independent of declared container metadata.
create table enterprise_ai_native_direct_ingress (
    capture_id uuid primary key,
    source_capture_id uuid not null references enterprise_ai_native_fleet_observation(capture_id),
    enterprise_id uuid not null,
    manifest_sha256 char(64) not null check(manifest_sha256 ~ '^[0-9a-f]{64}$'),
    trust_sha256 char(64) not null check(trust_sha256 ~ '^[0-9a-f]{64}$'),
    route_sha256 char(64) not null check(route_sha256 ~ '^[0-9a-f]{64}$'),
    collector_id varchar(64) not null check(collector_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    public_key_sha256 char(64) not null check(public_key_sha256 ~ '^[0-9a-f]{64}$'),
    ingress_sha256 char(64) not null check(ingress_sha256 ~ '^[0-9a-f]{64}$'),
    signature bytea not null check(octet_length(signature)=64),
    observation_bytes bytea not null check(octet_length(observation_bytes) between 1 and 65536),
    started_at timestamptz not null,
    finished_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp(),
    usable_until timestamptz not null,
    check(started_at<=finished_at and finished_at<started_at+interval '60 seconds'
        and finished_at<usable_until and usable_until<=finished_at+interval '60 seconds')
);

create function enterprise_ai_native_direct_ingress_guard()
returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'original direct ingress observations are immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'direct ingress requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    if new.enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=1)
        or new.finished_at>new.recorded_at or new.usable_until<=new.recorded_at
        or not exists(select 1 from enterprise_ai_native_fleet_observation o
            where o.capture_id=new.source_capture_id and o.enterprise_id=new.enterprise_id
                and o.collector_id=new.collector_id and o.public_key_sha256=new.public_key_sha256
                and o.manifest_sha256=new.manifest_sha256 and o.trust_sha256=new.trust_sha256
                and o.scope='HOST_CONTAINER_METADATA_ONLY' and o.observation_complete
                and o.finished_at<=new.started_at and new.usable_until<=o.usable_until)
        or exists(select 1 from enterprise_ai_native_direct_ingress o where o.collector_id=new.collector_id
            and o.manifest_sha256=new.manifest_sha256 and o.finished_at>=new.started_at)
    then raise exception 'direct ingress scope, source or time ordering mismatch'; end if;
    return new;
end $function$;
create trigger native_direct_ingress_guard before insert or update or delete on enterprise_ai_native_direct_ingress
    for each row execute function enterprise_ai_native_direct_ingress_guard();

-- The checked route/process source must be recorded with the original acceptance, never backfilled after a report.
create table enterprise_ai_native_model_check_fleet_source (
    operation_id uuid primary key references enterprise_ai_native_model_check_cost_source(operation_id),
    check_id uuid not null unique references enterprise_ai_native_model_check_intent(check_id),
    capture_id uuid not null references enterprise_ai_native_direct_ingress(capture_id),
    qualification_binding jsonb not null check(jsonb_typeof(qualification_binding)='object'),
    serving_source jsonb not null check(jsonb_typeof(serving_source)='object'),
    observed_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp()
);
create function enterprise_ai_native_model_check_fleet_source_guard()
returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'original check fleet sources are immutable'; end if;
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
create trigger native_check_fleet_source_guard before insert or update or delete on enterprise_ai_native_model_check_fleet_source
    for each row execute function enterprise_ai_native_model_check_fleet_source_guard();
