-- A call slot is consumed before upstream dispatch and is never reopened by a lost reply.
-- The gateway still requires a separate trusted Main confirmation; this journal alone grants no HTTP authority.
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_phase;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_phase check (
 (execution_backend='LEGACY_PACKAGE' and (
  (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and phase in ('STAGING_SECRET','VERIFYING_SECRET','COMMITTING','CLEANUP')) or
  (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP')) or
  (kind='MODEL_ACTIVATE' and phase in ('VALIDATING','BUILDING','STAGING','VERIFYING','COMMITTING','DRAINING','CLEANUP')) or
  (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP','COMMITTING')) or
  (kind='RESOURCE_CLEANUP' and phase='CLEANUP')))
 or (execution_backend='LITELLM_DB_API' and kind='CREDENTIAL_REPLACE' and
     phase in ('VALIDATING','APPLYING_NATIVE','WAITING_FOR_SECRET','VERIFYING_NATIVE','COMMITTING','CLEANUP'))
 or (execution_backend='LITELLM_DB_API' and kind='MODEL_REGISTER' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE','CLEANUP'))
 or (execution_backend='LITELLM_DB_API' and kind='BUDGET_ADJUST' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE'))
 or (execution_backend='LITELLM_DB_API' and kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING'))
 or (execution_backend='LITELLM_DB_API' and kind='MODEL_CHECK' and
     phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP')));

create table enterprise_ai_native_model_check_call_claim (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_native_model_check_intent(operation_id),
    case_id varchar(64) not null check(case_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    logical_request_id uuid not null unique,
    native_thread_id varchar(128) not null check(native_thread_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    native_turn_id varchar(128) not null check(native_turn_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    authenticated_key_fingerprint char(64) not null check(authenticated_key_fingerprint ~ '^[0-9a-f]{64}$'),
    request_digest char(64) not null check(request_digest ~ '^[0-9a-f]{64}$'),
    ordinal integer not null check(ordinal between 1 and 32),
    claimed_at timestamptz not null default clock_timestamp(),
    unique(operation_id,case_id),
    unique(operation_id,ordinal)
);
create index enterprise_ai_native_model_check_call_history
    on enterprise_ai_native_model_check_call_claim(operation_id,claimed_at,id);

create function enterprise_ai_native_model_check_call_claim_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype;
        i enterprise_ai_native_model_check_intent%rowtype;
        k enterprise_ai_native_model_check_key_ack%rowtype;
        latest enterprise_ai_native_model_check_key_observation%rowtype;
        prior_count integer;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic call claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic call claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into k from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if o.id is null or i.operation_id is null or k.operation_id is null
        or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.state<>'RUNNING' or o.phase<>'CHECKING' or o.cancel_requested
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or i.expires_at<=clock_timestamp()+interval '5 seconds'
        or k.native_expires_at<=clock_timestamp()+interval '5 seconds'
        or new.authenticated_key_fingerprint<>k.fingerprint
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>k.fingerprint or latest.native_expires_at<>k.native_expires_at
        or latest.native_spend is null or latest.native_spend>=i.max_budget
        or latest.recorded_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=i.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            where m.id=i.model_id and m.version=i.expected_model_version and r.retired_at is null
                and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                and n.effective_cost_digest=i.effective_cost_digest) then
        raise exception 'native diagnostic call requires current candidate, Key and spend observation';
    end if;
    select count(*) into prior_count from enterprise_ai_native_model_check_call_claim
        where operation_id=new.operation_id;
    if prior_count>=i.max_calls then raise exception 'native diagnostic call limit exhausted'; end if;
    if new.ordinal<>prior_count+1 then raise exception 'native diagnostic call ordinal mismatch'; end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_model_check_call_claim_guard
    before insert or update or delete on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_model_check_call_claim_guard();
