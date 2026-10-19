-- A destruction reservation closes future ownership permanently, including after operation cancellation.
-- It freezes original deployment sources only. It is neither a DELETE send claim nor serving-set/drain proof.
create table enterprise_ai_native_model_retirement_intent (
    operation_id uuid primary key references enterprise_ai_operation(id),
    origin_command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
    actor_id bigint not null check(actor_id>0),
    model_id bigint not null, model_revision bigint not null,
    expected_model_version bigint not null check(expected_model_version>0),
    created_at timestamptz not null default clock_timestamp(),
    unique(model_id,model_revision), unique(operation_id,model_id,model_revision),
    foreign key(model_id,model_revision) references enterprise_ai_model_revision(model_id,revision)
);
create table enterprise_ai_native_model_retirement_target (
    operation_id uuid not null,
    model_id bigint not null, model_revision bigint not null, price_revision bigint not null,
    deployment_id uuid not null unique,
    create_operation_id uuid not null unique references enterprise_ai_native_model_intent(operation_id),
    create_command_id varchar(128) not null references enterprise_command(command_id),
    specification_version varchar(32) not null check(specification_version='NATIVE_MODEL_SPEC_V1'),
    specification_digest char(64) not null check(specification_digest ~ '^[0-9a-f]{64}$'),
    effective_cost_digest char(64) not null check(effective_cost_digest ~ '^[0-9a-f]{64}$'),
    creator_disposition varchar(24) not null check(creator_disposition in ('ACKNOWLEDGED','CANCELLED_NOT_SENT')),
    created_at timestamptz not null default clock_timestamp(),
    primary key(operation_id,price_revision),
    foreign key(operation_id,model_id,model_revision)
        references enterprise_ai_native_model_retirement_intent(operation_id,model_id,model_revision),
    foreign key(model_id,model_revision,price_revision)
        references enterprise_ai_native_model_revision(model_id,model_revision,price_revision)
);

create function enterprise_ai_native_retirement_require_reservable(model bigint,mapping bigint,expected_version bigint,own_operation uuid)
returns void language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native retirement reservation requires READ COMMITTED';
    end if;
    if not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id
        where m.id=model and r.revision=mapping and m.version=expected_version and r.retired_at is null
            and not (m.enabled and m.active_revision=mapping))
        or exists(select 1 from enterprise_ai_native_model_retirement_intent where model_id=model and model_revision=mapping)
        or exists(select 1 from enterprise_ai_operation where kind='REVISION_RETIRE' and target_id=model and desired_revision=mapping
            and id<>own_operation and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')) then
        raise exception 'native retirement requires an unreserved current disabled mapping';
    end if;
    if (select count(*) from enterprise_ai_native_model_revision where model_id=model and model_revision=mapping) not between 1 and 4096
        or exists(select 1 from enterprise_ai_native_model_revision n
            left join enterprise_ai_native_model_credential c using(model_id,model_revision,price_revision)
            left join enterprise_ai_native_model_intent i on (i.model_id,i.model_revision,i.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            where n.model_id=model and n.model_revision=mapping and (c.model_id is null or i.operation_id is null
                or not ((i.send_state='SEND_CLAIMED' and i.write_ack_at is not null)
                    or (i.send_state='NOT_STARTED' and i.cancelled_at is not null)))) then
        raise exception 'native retirement requires every original creator to be resolved';
    end if;
    -- The two physical-source entries are exactly the original deployments frozen below. No execution/accounting owner is excluded.
    if exists(select 1 from enterprise_ai_revision_retirement_dependency where model_id=model and revision=mapping
        and dependency_type not in ('NATIVE_MODEL','NATIVE_MODEL_INTENT')) then
        raise exception 'native retirement requires authoritative business dependency completion';
    end if;
end $$;

create function enterprise_ai_native_retirement_intent_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'retained native retirement reservation'; end if;
    perform enterprise_ai_native_retirement_require_reservable(new.model_id,new.model_revision,new.expected_model_version,new.operation_id);
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    if o.id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'REVISION_RETIRE' or o.target_type<>'MODEL'
        or o.target_id<>new.model_id or o.desired_revision is distinct from new.model_revision
        or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id or o.cancel_requested
        or o.state not in ('ACCEPTED','RUNNING') or o.phase not in ('VALIDATING','DRAINING')
        or o.intent->>'modelId' is distinct from new.model_id::text
        or o.intent->>'modelRevision' is distinct from new.model_revision::text
        or o.intent->>'baseVersion' is distinct from new.expected_model_version::text
        or o.intent->>'priceRevision' is not null or o.intent->>'credentialVersion' is not null
        or o.intent->>'secretRef' is not null or o.intent->>'checkId' is not null or o.intent->>'cleanupOf' is not null
        or not exists(select 1 from enterprise_ai_model_revision r where r.model_id=new.model_id and r.revision=new.model_revision
            and o.intent->>'providerId'=r.provider_id::text and o.intent->>'providerConfigVersion'=r.provider_config_version::text)
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=o.origin_session_ref and s.actor_id=o.actor_id
            and s.auth_version=o.actor_auth_version and s.revoked_at is null and s.expires_at>clock_timestamp()) then
        raise exception 'native retirement requires its live immutable original operation';
    end if;
    -- Force older RR/serializable root snapshots to abort, even if they predate this mapping's native classification.
    update enterprise_ai_control_state set version=version+1,updated_at=clock_timestamp() where instance_id=1;
    return new;
end $$;
create trigger enterprise_ai_native_retirement_intent_guard before insert or update or delete on enterprise_ai_native_model_retirement_intent
    for each row execute function enterprise_ai_native_retirement_intent_guard();

create function enterprise_ai_native_retirement_target_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'retained original native retirement target'; end if;
    perform id from enterprise_instance where id=1 for update;
    if not exists(select 1 from enterprise_ai_native_model_retirement_intent p
        join enterprise_ai_operation o on o.id=p.operation_id
        join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision)=(p.model_id,p.model_revision)
        join enterprise_ai_native_model_intent i on (i.model_id,i.model_revision,i.price_revision)=(n.model_id,n.model_revision,n.price_revision)
        where p.operation_id=new.operation_id and (n.model_id,n.model_revision,n.price_revision)=(new.model_id,new.model_revision,new.price_revision)
            and n.deployment_id=new.deployment_id and n.effective_cost_digest=new.effective_cost_digest
            and i.operation_id=new.create_operation_id and i.origin_command_id=new.create_command_id
            and i.specification_version=new.specification_version and i.specification_digest=new.specification_digest
            and ((new.creator_disposition='ACKNOWLEDGED' and i.send_state='SEND_CLAIMED' and i.write_ack_at is not null)
                or (new.creator_disposition='CANCELLED_NOT_SENT' and i.send_state='NOT_STARTED' and i.cancelled_at is not null))
            and o.state in ('ACCEPTED','RUNNING') and not o.cancel_requested) then
        raise exception 'native retirement target must match its original immutable creator';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_retirement_target_guard before insert or update or delete on enterprise_ai_native_model_retirement_target
    for each row execute function enterprise_ai_native_retirement_target_guard();

create function enterprise_ai_native_retirement_complete_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
        and c.command_type='AI_NATIVE_REVISION_RETIRE' and c.target=(new.model_id::text||':'||new.model_revision::text)
        and c.result->>'operationId'=new.operation_id::text) then
        raise exception 'native retirement requires its matching committed receipt';
    end if;
    if exists(select 1 from enterprise_ai_native_model_revision n where n.model_id=new.model_id and n.model_revision=new.model_revision
        and not exists(select 1 from enterprise_ai_native_model_retirement_target t where t.operation_id=new.operation_id
            and (t.model_id,t.model_revision,t.price_revision,t.deployment_id)=(n.model_id,n.model_revision,n.price_revision,n.deployment_id))) then
        raise exception 'native retirement must freeze every original deployment';
    end if;
    return null;
end $$;
create constraint trigger enterprise_ai_native_retirement_complete_guard after insert on enterprise_ai_native_model_retirement_intent
    deferrable initially deferred for each row execute function enterprise_ai_native_retirement_complete_guard();

create function enterprise_ai_native_retirement_operation_identity_guard() returns trigger language plpgsql as $$
begin
    if (old.kind='REVISION_RETIRE' and old.execution_backend='LITELLM_DB_API')
        or (new.kind='REVISION_RETIRE' and new.execution_backend='LITELLM_DB_API') then
        if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
            new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
            is distinct from
            (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
            old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at) then
            raise exception 'immutable native retirement operation identity';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_retirement_operation_identity_guard before update on enterprise_ai_operation
    for each row execute function enterprise_ai_native_retirement_operation_identity_guard();

-- This closure survives worker/session expiry, cancellation, operation terminal state and original create ACK arrival.
create or replace function enterprise_ai_revision_require_available(model bigint,mapping bigint) returns void language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if model is null or mapping is null then raise exception 'mapping identity is unavailable'; end if;
    if current_setting('transaction_isolation')<>'read committed'
        and exists(select 1 from enterprise_ai_native_model_revision where model_id=model and model_revision=mapping) then
        raise exception 'native mapping admission requires READ COMMITTED';
    end if;
    if not exists(select 1 from enterprise_ai_model_revision where model_id=model and revision=mapping and retired_at is null)
        or exists(select 1 from enterprise_ai_operation where kind='REVISION_RETIRE' and target_id=model and desired_revision=mapping
            and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
        or exists(select 1 from enterprise_ai_native_model_retirement_intent where model_id=model and model_revision=mapping) then
        raise exception 'retired or retiring mapping cannot receive new ownership';
    end if;
end $$;

-- No send phase is enabled here. A later migration must add the once-send claim and current serving-set proof before DELETE.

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
 or (execution_backend='LITELLM_DB_API' and kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING')));

create or replace function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $$
begin
 if new.execution_backend='LITELLM_DB_API' and not
  ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
   or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id))
   or (new.kind='BUDGET_ADJUST' and exists(select 1 from enterprise_ai_native_budget_intent i where i.operation_id=new.id))
   or (new.kind='REVISION_RETIRE' and exists(select 1 from enterprise_ai_native_model_retirement_intent i where i.operation_id=new.id)))
 then raise exception 'native operation requires its matching durable intent'; end if;
 return new;
end $$;

create index enterprise_ai_native_retirement_reserved_at on enterprise_ai_native_model_retirement_intent(created_at,operation_id);
