-- A native check freezes its original candidate, suite, subject and bounded cost before any Key or call.
-- There is deliberately no diagnostic send claim, worker or public admission in this migration.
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
 or (execution_backend='LITELLM_DB_API' and kind='MODEL_CHECK' and phase='CHECK_DEPLOYING'));

create table enterprise_ai_native_model_check_intent (
    operation_id uuid primary key references enterprise_ai_operation(id),
    check_id uuid not null unique,
    origin_command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
    actor_id bigint not null check(actor_id>0),
    model_id bigint not null, model_revision bigint not null, price_revision bigint not null,
    expected_model_version bigint not null check(expected_model_version>0),
    deployment_id uuid not null,
    config_digest char(64) not null check(config_digest ~ '^[0-9a-f]{64}$'),
    effective_cost_digest char(64) not null check(effective_cost_digest ~ '^[0-9a-f]{64}$'),
    suite_id varchar(64) not null check(suite_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    suite_version varchar(64) not null check(suite_version ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    diagnostic_organization_id varchar(128) not null check(diagnostic_organization_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    diagnostic_user_id varchar(128) not null check(diagnostic_user_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    diagnostic_team_id varchar(128) not null check(diagnostic_team_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    ancestry_tags jsonb not null check(jsonb_typeof(ancestry_tags)='array' and jsonb_array_length(ancestry_tags) between 1 and 64),
    organization_version bigint not null check(organization_version>0),
    policy_epoch bigint not null check(policy_epoch>0),
    max_calls integer not null check(max_calls between 1 and 32),
    max_budget numeric not null check(max_budget>0 and max_budget<1000000 and scale(max_budget) between 0 and 2),
    expires_at timestamptz not null,
    created_at timestamptz not null default clock_timestamp(),
    foreign key(model_id,model_revision,price_revision)
        references enterprise_ai_native_model_revision(model_id,model_revision,price_revision),
    unique(operation_id,model_id,model_revision,price_revision)
);
create index enterprise_ai_native_model_check_history
    on enterprise_ai_native_model_check_intent(model_id,created_at desc,check_id);
create unique index enterprise_ai_native_model_one_active_check
    on enterprise_ai_operation(target_id)
    where execution_backend='LITELLM_DB_API' and kind='MODEL_CHECK'
        and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');

create function enterprise_ai_native_model_check_intent_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'original native check intent is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native check reservation requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    if o.id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.target_type<>'MODEL' or o.target_id<>new.model_id or o.origin_command_id<>new.origin_command_id
        or o.actor_id<>new.actor_id or o.cancel_requested or o.state<>'ACCEPTED' or o.phase<>'CHECK_DEPLOYING'
        or o.desired_revision is distinct from new.model_revision
        or o.intent->>'modelId' is distinct from new.model_id::text
        or o.intent->>'modelRevision' is distinct from new.model_revision::text
        or o.intent->>'priceRevision' is distinct from new.price_revision::text
        or o.intent->>'checkId' is distinct from new.check_id::text
        or o.intent->>'baseVersion' is distinct from new.expected_model_version::text
        or o.intent->>'secretRef' is not null or o.intent->>'cleanupOf' is not null
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=o.origin_session_ref
            and s.actor_id=o.actor_id and s.auth_version=o.actor_auth_version
            and s.revoked_at is null and s.expires_at>clock_timestamp())
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=new.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(m.id,r.revision,new.price_revision)
            join enterprise_ai_native_model_intent i
            on (i.model_id,i.model_revision,i.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            where m.id=new.model_id and m.version=new.expected_model_version
                and r.config_digest=new.config_digest and r.retired_at is null
                and n.deployment_id=new.deployment_id and n.effective_cost_digest=new.effective_cost_digest
                and i.send_state='SEND_CLAIMED' and i.write_ack_at is not null and i.cancelled_at is null)
        or new.created_at>clock_timestamp()
        or new.expires_at<=clock_timestamp()+interval '11 seconds'
        or new.expires_at>new.created_at+interval '300 seconds'
        or exists(select 1 from jsonb_array_elements(new.ancestry_tags) tag
            where jsonb_typeof(tag)<>'string' or length(tag #>> '{}') not between 1 and 128
                or (tag #>> '{}') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$')
        or (select count(*) from jsonb_array_elements_text(new.ancestry_tags) tag)
            <> (select count(distinct tag) from jsonb_array_elements_text(new.ancestry_tags) tag)
    then raise exception 'native check requires a current original candidate, actor and bounded diagnostic specification'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_check_intent_guard
    before insert or update or delete on enterprise_ai_native_model_check_intent
    for each row execute function enterprise_ai_native_model_check_intent_guard();

create function enterprise_ai_native_model_check_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id
        and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_MODEL_CHECK'
        and c.target=new.model_id::text and c.result->>'operationId'=new.operation_id::text)
    then raise exception 'native check requires its matching committed command receipt'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_native_model_check_receipt_guard
    after insert on enterprise_ai_native_model_check_intent deferrable initially deferred
    for each row execute function enterprise_ai_native_model_check_receipt_guard();

create function enterprise_ai_native_model_check_operation_identity_guard() returns trigger language plpgsql as $$
begin
    if (old.kind='MODEL_CHECK' and old.execution_backend='LITELLM_DB_API')
        or (new.kind='MODEL_CHECK' and new.execution_backend='LITELLM_DB_API') then
        if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
            new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
            is distinct from
           (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
            old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at)
        then raise exception 'immutable native check operation identity'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_check_operation_identity_guard
    before update on enterprise_ai_operation for each row
    execute function enterprise_ai_native_model_check_operation_identity_guard();

create or replace function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $$
begin
 if new.execution_backend='LITELLM_DB_API' and not
  ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
   or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id))
   or (new.kind='BUDGET_ADJUST' and exists(select 1 from enterprise_ai_native_budget_intent i where i.operation_id=new.id))
   or (new.kind='REVISION_RETIRE' and exists(select 1 from enterprise_ai_native_model_retirement_intent i where i.operation_id=new.id))
   or (new.kind='MODEL_CHECK' and exists(select 1 from enterprise_ai_native_model_check_intent i where i.operation_id=new.id)))
 then raise exception 'native operation requires its matching durable intent'; end if;
 return new;
end $$;
