-- An authenticated diagnostic Key can be observed at the gateway without granting a send.
-- This immutable record preserves the exact native request identity for a later independent Main confirmation.
create table enterprise_ai_native_model_check_request_hold (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_native_model_check_intent(operation_id),
    service_id varchar(64) not null references enterprise_ai_gateway_service_identity(id),
    gateway_id varchar(64) not null references enterprise_ai_gateway_service_identity(gateway_id),
    logical_request_id uuid not null unique,
    authenticated_key_fingerprint char(64) not null check(authenticated_key_fingerprint ~ '^[0-9a-f]{64}$'),
    native_thread_id varchar(128) not null check(native_thread_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    native_turn_id varchar(128) not null check(native_turn_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    request_digest char(64) not null check(request_digest ~ '^[0-9a-f]{64}$'),
    observed_at timestamptz not null default clock_timestamp(),
    expires_at timestamptz not null default clock_timestamp(),
    check(expires_at>observed_at and expires_at<=observed_at+interval '10 seconds')
);
create index enterprise_ai_native_model_check_request_hold_operation
    on enterprise_ai_native_model_check_request_hold(operation_id,observed_at,id);

create function enterprise_ai_native_model_check_request_hold_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype;
        i enterprise_ai_native_model_check_intent%rowtype;
        k enterprise_ai_native_model_check_key_ack%rowtype;
        latest enterprise_ai_native_model_check_key_observation%rowtype;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic request hold is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic request hold requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into k from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    instant:=clock_timestamp();
    if o.id is null or i.operation_id is null or k.operation_id is null
        or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.state<>'RUNNING' or o.phase<>'CHECKING' or o.cancel_requested
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or i.diagnostic_protocol<>'RESPONSES' or i.suite_id<>'main-client-appserver'
        or i.suite_version<>'1' or i.max_calls<>7
        or i.expires_at<=instant+interval '5 seconds'
        or k.native_expires_at<=instant+interval '5 seconds'
        or new.authenticated_key_fingerprint<>k.fingerprint
        or (select count(*) from enterprise_ai_native_model_check_key_ack
            where fingerprint=new.authenticated_key_fingerprint)<>1
        or exists(select 1 from enterprise_ai_native_credential
            where native_fingerprint=new.authenticated_key_fingerprint)
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>k.fingerprint or latest.native_expires_at<>k.native_expires_at
        or latest.native_spend is null or latest.native_spend>=i.max_budget
        or latest.recorded_at<instant-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_gateway_service_identity g
            where g.id=new.service_id and g.gateway_id=new.gateway_id and g.state='LIVE')
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=i.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            where m.id=i.model_id and m.version=i.expected_model_version and r.retired_at is null
                and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                and n.effective_cost_digest=i.effective_cost_digest)
        or exists(select 1 from enterprise_ai_native_model_check_call_claim
            where logical_request_id=new.logical_request_id)
    then raise exception 'native diagnostic request hold requires current original Key and candidate'; end if;
    new.observed_at:=instant;
    new.expires_at:=least(instant+interval '10 seconds',i.expires_at,k.native_expires_at);
    return new;
end $$;
create trigger enterprise_ai_native_model_check_request_hold_guard
    before insert or update or delete on enterprise_ai_native_model_check_request_hold
    for each row execute function enterprise_ai_native_model_check_request_hold_guard();
