-- Retain read-only native fee observations for original diagnostic claims; no local settlement or totals.
create table enterprise_ai_native_model_check_fee_observation (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_native_model_check_intent(operation_id),
    check_id uuid not null references enterprise_ai_native_model_check_intent(check_id),
    call_claim_id uuid not null references enterprise_ai_native_model_check_call_claim(id),
    case_id varchar(32) not null,
    ordinal integer not null check(ordinal between 1 and 7),
    logical_request_id uuid not null,
    fingerprint char(64) not null check(fingerprint ~ '^[0-9a-f]{64}$'),
    deployment_id uuid not null,
    effective_cost_digest char(64) not null check(effective_cost_digest ~ '^[0-9a-f]{64}$'),
    report_payload_sha256 char(64) not null check(report_payload_sha256 ~ '^[0-9a-f]{64}$'),
    qualification_binding jsonb not null check(jsonb_typeof(qualification_binding)='object'),
    channel_digest char(64) not null check(channel_digest ~ '^[0-9a-f]{64}$'),
    state varchar(16) not null check(state in ('PRESENT','MISSING','UNKNOWN')),
    native_request_id varchar(256),
    raw_amount numeric check(raw_amount>=0 and raw_amount<>'NaN'::numeric and raw_amount<>'Infinity'::numeric),
    native_status varchar(64),
    native_started_at timestamptz,
    native_ended_at timestamptz,
    observed_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp(),
    check((state='PRESENT' and native_request_id is not null and length(native_request_id) between 1 and 256
        and native_request_id ~ '^[A-Za-z0-9._:-]+$' and raw_amount is not null
        and native_started_at is not null and native_ended_at is not null and native_ended_at>=native_started_at
        and native_ended_at<=observed_at+interval '5 seconds'
        and (native_status is null or native_status ~ '^[A-Za-z0-9_-]{1,64}$'))
        or (state<>'PRESENT' and native_request_id is null and raw_amount is null and native_status is null
            and native_started_at is null and native_ended_at is null))
);
create index native_check_fee_latest on enterprise_ai_native_model_check_fee_observation(operation_id,case_id,recorded_at desc,id desc);

create function enterprise_ai_native_model_check_fee_observation_guard()
returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'native diagnostic fee observations are immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed'
        or new.observed_at<clock_timestamp()-interval '10 seconds' or new.observed_at>clock_timestamp()+interval '5 seconds'
        or not exists(select 1 from enterprise_ai_native_model_check_intent d
            join enterprise_ai_native_model_check_call_claim c on c.operation_id=d.operation_id
            join enterprise_ai_native_model_check_key_ack a on a.operation_id=d.operation_id
            join enterprise_ai_native_model_check_result r on r.operation_id=d.operation_id
            where d.operation_id=new.operation_id and d.check_id=new.check_id and c.id=new.call_claim_id
                and c.case_id=new.case_id and c.ordinal=new.ordinal and c.logical_request_id=new.logical_request_id
                and c.authenticated_key_fingerprint=new.fingerprint and a.fingerprint=new.fingerprint
                and d.deployment_id=new.deployment_id and d.effective_cost_digest=new.effective_cost_digest
                and d.qualification_binding=new.qualification_binding and r.payload_sha256=new.report_payload_sha256
                and r.check_id=new.check_id)
        or new.native_request_id is not null and exists(
            select 1 from enterprise_ai_native_model_check_fee_observation f where f.operation_id=new.operation_id
                and f.native_request_id=new.native_request_id and f.case_id<>new.case_id)
        or exists(select 1 from enterprise_ai_native_model_check_fee_observation f
            where f.operation_id=new.operation_id and f.case_id=new.case_id and f.observed_at>new.observed_at)
    then raise exception 'native diagnostic fee observation requires the original report and call claim'; end if;
    new.recorded_at:=clock_timestamp();
    return new;
end $function$;
create trigger native_check_fee_observation_guard before insert or update or delete
    on enterprise_ai_native_model_check_fee_observation for each row
    execute function enterprise_ai_native_model_check_fee_observation_guard();
