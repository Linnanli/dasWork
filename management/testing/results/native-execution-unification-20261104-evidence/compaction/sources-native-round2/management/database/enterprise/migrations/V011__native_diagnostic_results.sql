-- Functional Main observations are immutable and distinct from native fees and business qualification.
create table enterprise_ai_native_model_check_result (
    id uuid primary key,
    operation_id uuid not null unique references enterprise_ai_native_model_check_intent(operation_id),
    check_id uuid not null unique references enterprise_ai_native_model_check_intent(check_id),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    actor_id bigint not null check (actor_id>0),
    actor_auth_version bigint not null check (actor_auth_version>0),
    payload_sha256 char(64) not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
    signature_hash char(64) not null check (signature_hash ~ '^[0-9a-f]{64}$'),
    outcome jsonb not null check (jsonb_typeof(outcome)='object' and octet_length(outcome::text)<=32768),
    received_at timestamptz not null default clock_timestamp()
);

create function enterprise_ai_native_model_check_result_guard()
returns trigger language plpgsql as $function$
declare o enterprise_ai_operation%rowtype; i enterprise_ai_native_model_check_intent%rowtype;
    p enterprise_ai_execution_instance%rowtype; s enterprise_ai_desktop_session%rowtype;
    d enterprise_ai_native_model_check_key_delivery%rowtype; item jsonb; expected text[];
    idx integer:=0; h enterprise_ai_native_model_check_request_hold%rowtype;
    c enterprise_ai_native_model_check_case_confirmation%rowtype; instant timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic result is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic result requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into p from enterprise_ai_execution_instance where id=new.execution_instance_id;
    select * into s from enterprise_ai_desktop_session where ref=new.session_ref for share;
    select * into d from enterprise_ai_native_model_check_key_delivery where operation_id=new.operation_id;
    instant:=clock_timestamp();
    if o.id is null or i.operation_id is null or p.id is null or s.ref is null or d.operation_id is null
        or o.kind<>'MODEL_CHECK' or o.execution_backend<>'LITELLM_DB_API'
        or o.actor_id<>new.actor_id or o.actor_auth_version<>new.actor_auth_version
        or i.check_id<>new.check_id or i.diagnostic_protocol<>'RESPONSES'
        or i.suite_id<>'main-client-appserver' or i.suite_version<>'1' or i.max_calls<>7
        or p.session_ref<>new.session_ref or p.expires_at<=instant
        or s.actor_id<>new.actor_id or s.auth_version<>new.actor_auth_version
        or s.purpose<>'NORMAL' or s.revoked_at is not null or s.expires_at<=instant
        or new.outcome->>'profile' is distinct from 'NATIVE_DIAGNOSTIC_SUITE_OUTCOME_V1'
        or new.outcome->>'schemaVersion' is distinct from '1' or new.outcome->>'operationId' is distinct from new.operation_id::text
        or new.outcome->>'checkId' is distinct from new.check_id::text
        or new.outcome->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or new.outcome->>'sessionRef' is distinct from new.session_ref::text
        or new.outcome->>'authenticatedKeyFingerprint' is distinct from d.fingerprint
        or new.outcome->>'suiteId' is distinct from i.suite_id or new.outcome->>'suiteVersion' is distinct from i.suite_version
        or not exists(select 1 from enterprise_ai_native_model_check_key_ack a
            where a.operation_id=new.operation_id and a.fingerprint=d.fingerprint)
        or d.state<>'AVAILABLE' and (d.session_ref<>new.session_ref or d.execution_instance_id<>new.execution_instance_id)
        or not (new.outcome ?& array['schemaVersion','profile','operationId','checkId','executionInstanceId','sessionRef',
            'authenticatedKeyFingerprint','suiteId','suiteVersion','state','nativeThreadId','runtimeClosed','startedAt','completedAt','failureStage','cases'])
        or new.outcome-array['schemaVersion','profile','operationId','checkId','executionInstanceId','sessionRef',
            'authenticatedKeyFingerprint','suiteId','suiteVersion','state','nativeThreadId','runtimeClosed','startedAt','completedAt','failureStage','cases']<>'{}'::jsonb
        or coalesce(new.outcome->>'state','') not in ('PASSED','FAILED','CANCELLED','EXPIRED','UNKNOWN')
        or jsonb_typeof(new.outcome->'runtimeClosed') is distinct from 'boolean'
        or jsonb_typeof(new.outcome->'cases') is distinct from 'array' or jsonb_array_length(new.outcome->'cases')<>8
    then raise exception 'native diagnostic result requires original Main and check identities'; end if;
    expected:=array['connection','chinese','tools_request','tools_result','multi_turn_first','multi_turn_second','streaming','input_limit'];
    for item in select value from jsonb_array_elements(new.outcome->'cases') loop
        idx:=idx+1;
        if not (item ?& array['caseId','state','nativeTurnId','holdId','logicalRequestId','confirmationId','outputSha256','textDeltaCount','reason','startedAt','completedAt'])
            or item-array['caseId','state','nativeTurnId','holdId','logicalRequestId','confirmationId','outputSha256','textDeltaCount','reason','startedAt','completedAt']<>'{}'::jsonb
            or item->>'caseId' is distinct from expected[idx]
            or coalesce(item->>'state','') not in ('PASSED','FAILED','CANCELLED','EXPIRED','UNKNOWN','NOT_RUN')
            or d.state<>'CLAIMED' and (item->>'nativeTurnId' is not null or item->>'state'='PASSED')
            or idx=8 and (item->>'nativeTurnId' is not null or item->>'holdId' is not null
                or item->>'logicalRequestId' is not null or item->>'confirmationId' is not null
                or item->>'outputSha256' is not null or item->>'textDeltaCount' is not null)
        then raise exception 'native diagnostic result case differs from original suite'; end if;
        if item->>'holdId' is not null then
            select * into h from enterprise_ai_native_model_check_request_hold where id=(item->>'holdId')::uuid;
            if h.id is null or h.operation_id<>new.operation_id
                or h.native_thread_id is distinct from new.outcome->>'nativeThreadId'
                or h.native_turn_id is distinct from item->>'nativeTurnId'
                or h.logical_request_id::text is distinct from item->>'logicalRequestId'
                or h.authenticated_key_fingerprint<>d.fingerprint
            then raise exception 'native diagnostic result requires original held request'; end if;
        end if;
        if item->>'confirmationId' is not null then
            select * into c from enterprise_ai_native_model_check_case_confirmation where id=(item->>'confirmationId')::uuid;
            if c.id is null or c.operation_id<>new.operation_id or c.case_id<>expected[idx]
                or c.hold_id::text is distinct from item->>'holdId'
                or c.execution_instance_id<>new.execution_instance_id or c.session_ref<>new.session_ref
            then raise exception 'native diagnostic result requires original Main confirmation'; end if;
        end if;
        if item->>'state'='PASSED' then
            if idx<8 and (item->>'holdId' is null or item->>'confirmationId' is null
                or not exists(select 1 from enterprise_ai_native_model_check_call_claim claim
                    where claim.operation_id=new.operation_id and claim.case_id=expected[idx]
                        and claim.logical_request_id::text=item->>'logicalRequestId'
                        and claim.native_thread_id=new.outcome->>'nativeThreadId'
                        and claim.native_turn_id=item->>'nativeTurnId'))
                or idx=8 and item->>'reason' is distinct from 'LOCAL_INPUT_REJECTED'
            then raise exception 'native diagnostic successful case requires its original send claim'; end if;
        elsif new.outcome->>'state'='PASSED' then
            raise exception 'native diagnostic suite passed requires every case passed';
        end if;
    end loop;
    if new.outcome->>'state'='PASSED' and (new.outcome->>'runtimeClosed'<>'true'
        or new.outcome->>'failureStage' is not null) then
        raise exception 'native diagnostic passed requires closed runtime';
    end if;
    new.received_at:=instant;
    return new;
end $function$;

create trigger enterprise_ai_native_model_check_result_guard before insert or update or delete
    on enterprise_ai_native_model_check_result for each row execute function enterprise_ai_native_model_check_result_guard();

-- An accepted terminal result closes further dispatch in the same serialized transaction,
-- without waiting for the next worker poll or claiming that the supplier has stopped.
create function enterprise_ai_native_model_check_result_closes_calls()
returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op='UPDATE' then
        if old.state<>'AVAILABLE' or new.state<>'CLAIMING' then return new; end if;
    end if;
    if exists(select 1 from enterprise_ai_native_model_check_result where operation_id=new.operation_id) then
        raise exception 'native diagnostic result closed original call authority';
    end if;
    return new;
end $function$;
create trigger z_native_check_result_closes_confirmation before insert on enterprise_ai_native_model_check_case_confirmation
    for each row execute function enterprise_ai_native_model_check_result_closes_calls();
create trigger z_native_check_result_closes_send before insert on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_model_check_result_closes_calls();
create trigger z_native_check_result_closes_delivery before update on enterprise_ai_native_model_check_key_delivery
    for each row execute function enterprise_ai_native_model_check_result_closes_calls();
