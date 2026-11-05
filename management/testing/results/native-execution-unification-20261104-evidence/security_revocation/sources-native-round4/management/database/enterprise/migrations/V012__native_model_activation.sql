-- Business activation is a frozen local operation. It never mutates native prices, credentials or old requests.
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_kind_check;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_kind_check
    check(kind in ('CREDENTIAL_REPLACE','MODEL_CHECK','REVISION_RETIRE','MODEL_REGISTER','MODEL_ACTIVATE','BUDGET_ADJUST'));
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_phase;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_phase check(
    (kind='CREDENTIAL_REPLACE' and phase in ('VALIDATING','APPLYING_NATIVE','WAITING_FOR_SECRET','VERIFYING_NATIVE','COMMITTING','CLEANUP'))
    or (kind='MODEL_REGISTER' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE','CLEANUP'))
    or (kind='BUDGET_ADJUST' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE'))
    or (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP'))
    or (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP'))
    or (kind='MODEL_ACTIVATE' and phase='COMMITTING'));
alter table enterprise_ai_control_outbox drop constraint enterprise_ai_control_outbox_event_type_check;
alter table enterprise_ai_control_outbox add constraint enterprise_ai_control_outbox_event_type_check
    check(event_type in ('GRANT_CHANGED','DEFAULT_CHANGED','MODEL_DISABLED','MODEL_ACTIVATED','PROVIDER_DISABLED','ORGANIZATION_CHANGED','CATALOG_CHANGED'));

create table enterprise_ai_native_model_activation_intent (
    operation_id uuid primary key references enterprise_ai_operation(id),
    preview_id uuid not null references enterprise_ai_impact_preview(id),
    model_id bigint not null,
    model_revision bigint not null,
    price_revision bigint not null,
    check_id uuid not null references enterprise_ai_native_model_check_intent(check_id),
    snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and octet_length(snapshot::text)<=8192),
    created_at timestamptz not null default clock_timestamp(),
    foreign key(model_id,model_revision,price_revision)
        references enterprise_ai_native_model_revision(model_id,model_revision,price_revision)
);
create unique index enterprise_ai_native_model_one_activation on enterprise_ai_operation(target_id)
    where kind='MODEL_ACTIVATE' and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');

create function enterprise_ai_native_activation_operation_identity_guard() returns trigger language plpgsql as $function$
begin
    if old.kind='MODEL_ACTIVATE' or new.kind='MODEL_ACTIVATE' then
        if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
            new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
            is distinct from
           (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
            old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at)
        then raise exception 'immutable native activation operation identity'; end if;
        if old.state='SUCCEEDED' and (new.state,new.result) is distinct from (old.state,old.result)
        then raise exception 'immutable applied native activation result'; end if;
    end if;
    return new;
end $function$;
create trigger native_activation_operation_identity_guard before update on enterprise_ai_operation
    for each row execute function enterprise_ai_native_activation_operation_identity_guard();

create function enterprise_ai_native_activation_intent_guard() returns trigger language plpgsql as $function$
declare op enterprise_ai_operation%rowtype; p enterprise_ai_impact_preview%rowtype; s jsonb;
begin
    if tg_op<>'INSERT' then raise exception 'native activation intent is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'native activation requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into op from enterprise_ai_operation where id=new.operation_id for update;
    select * into p from enterprise_ai_impact_preview where id=new.preview_id;
    s:=new.snapshot;
    if op.id is null or op.kind<>'MODEL_ACTIVATE' or op.target_type<>'MODEL' or op.target_id<>new.model_id
        or op.execution_backend<>'LITELLM_DB_API' or op.state<>'ACCEPTED' or op.phase<>'COMMITTING' or op.cancel_requested
        or p.id is null or p.actor_id<>op.actor_id or p.action<>'MODEL_ACTIVATE' or p.target_id<>new.model_id::text
        or p.expires_at<=clock_timestamp()
        or s->>'modelId' is distinct from new.model_id::text or s->>'revision' is distinct from new.model_revision::text
        or s->>'priceRevision' is distinct from new.price_revision::text or s->>'checkId' is distinct from new.check_id::text
        or s->'blockedReasons' is distinct from '[]'::jsonb
        or op.intent->>'modelId' is distinct from s->>'modelId' or op.intent->>'modelRevision' is distinct from s->>'revision'
        or op.intent->>'priceRevision' is distinct from s->>'priceRevision' or op.intent->>'checkId' is distinct from s->>'checkId'
        or op.intent->>'baseVersion' is distinct from s->>'modelVersion'
        or op.intent->>'providerId' is distinct from s->>'providerId'
        or op.intent->>'providerConfigVersion' is distinct from s->>'providerConfigVersion'
        or op.intent->>'credentialVersion' is distinct from s->>'credentialVersion'
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_control_state c on c.instance_id=1
            join enterprise_instance i on i.id=c.instance_id where m.id=new.model_id and m.version::text=s->>'modelVersion'
            and m.disable_epoch::text=s->>'modelDisableEpoch' and c.policy_epoch::text=s->>'policyEpoch'
            and c.version::text=s->>'controlVersion' and i.organization_version::text=s->>'organizationVersion'
            and m.active_revision::text is not distinct from s->>'previousRevision'
            and m.active_price_revision::text is not distinct from s->>'previousPriceRevision')
        or not exists(select 1 from enterprise_ai_native_model_check_intent d join enterprise_ai_operation o on o.id=d.operation_id
            join enterprise_ai_native_model_check_result r on r.operation_id=d.operation_id
            where d.check_id=new.check_id and d.model_id=new.model_id and d.model_revision=new.model_revision
            and d.price_revision=new.price_revision and d.operation_id::text=s->>'checkOperationId'
            and d.expected_model_version::text=s->>'modelVersion' and d.config_digest=s->>'configDigest'
            and d.effective_cost_digest=s->>'effectiveCostDigest' and d.organization_version::text=s->>'organizationVersion'
            and d.policy_epoch::text=s->>'policyEpoch' and o.state='SUCCEEDED' and o.cleanup_state='CONFIRMED'
            and not o.cancel_requested and r.outcome->>'state'='PASSED' and r.outcome->>'runtimeClosed'='true')
    then raise exception 'native activation requires its original candidate report and command'; end if;
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    new.created_at:=clock_timestamp();return new;
end $function$;
create trigger native_activation_intent_guard before insert or update or delete on enterprise_ai_native_model_activation_intent
    for each row execute function enterprise_ai_native_activation_intent_guard();

create function enterprise_ai_native_activation_command_guard() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_operation o join enterprise_command c on c.command_id=o.origin_command_id
        and c.actor_id=o.actor_id where o.id=new.operation_id and c.command_type='AI_NATIVE_MODEL_ACTIVATE'
        and c.target=new.model_id::text and c.result->>'operationId'=o.id::text)
    then raise exception 'native activation requires its original committed command receipt'; end if;
    return new;
end $function$;
create constraint trigger native_activation_command_guard after insert on enterprise_ai_native_model_activation_intent
    deferrable initially deferred for each row execute function enterprise_ai_native_activation_command_guard();

create table enterprise_ai_native_model_activation_receipt (
    operation_id uuid primary key references enterprise_ai_native_model_activation_intent(operation_id),
    model_id bigint not null references enterprise_ai_model(id),
    applied_model_version bigint not null check(applied_model_version>1),
    policy_epoch bigint not null check(policy_epoch>1),
    sender_event_id uuid not null references enterprise_ai_integration_outbox(id),
    sender_worker_id uuid not null,
    sender_fence bigint not null check(sender_fence>0),
    sender_operation_version bigint not null check(sender_operation_version>0),
    applied_at timestamptz not null,
    unique(model_id,applied_model_version)
);
create function enterprise_ai_native_activation_receipt_guard() returns trigger language plpgsql as $function$
declare i enterprise_ai_native_model_activation_intent%rowtype; o enterprise_ai_operation%rowtype; s jsonb;
begin
    if tg_op<>'INSERT' then raise exception 'native activation receipt is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'native activation requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into i from enterprise_ai_native_model_activation_intent where operation_id=new.operation_id;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;s:=i.snapshot;
    if i.operation_id is null or i.model_id<>new.model_id or o.kind<>'MODEL_ACTIVATE' or o.target_id<>i.model_id
        or o.state<>'RUNNING' or o.phase<>'COMMITTING' or o.cancel_requested or o.version<>new.sender_operation_version
        or new.applied_model_version<>(s->>'modelVersion')::bigint+1 or new.policy_epoch<>(s->>'policyEpoch')::bigint+1
        or new.applied_at>clock_timestamp()+interval '5 seconds' or new.applied_at<clock_timestamp()-interval '30 seconds'
        or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
            and e.state='CLAIMED' and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence
            and e.lease_until>clock_timestamp())
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_control_state c on c.instance_id=1
            join enterprise_instance b on b.id=c.instance_id where m.id=i.model_id and m.version::text=s->>'modelVersion'
            and m.disable_epoch::text=s->>'modelDisableEpoch' and c.policy_epoch::text=s->>'policyEpoch'
            and c.version::text=s->>'controlVersion' and b.organization_version::text=s->>'organizationVersion'
            and m.active_revision::text is not distinct from s->>'previousRevision'
            and m.active_price_revision::text is not distinct from s->>'previousPriceRevision')
    then raise exception 'native activation receipt requires its current fenced commit'; end if;
    perform enterprise_ai_revision_require_available(i.model_id,i.model_revision);return new;
end $function$;
create trigger native_activation_receipt_guard before insert or update or delete on enterprise_ai_native_model_activation_receipt
    for each row execute function enterprise_ai_native_activation_receipt_guard();

create function enterprise_ai_native_activation_commit_guard() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_native_model_activation_intent i join enterprise_ai_operation o on o.id=i.operation_id
        join enterprise_ai_model m on m.id=i.model_id join enterprise_ai_control_state c on c.instance_id=1
        where i.operation_id=new.operation_id and m.active_revision=i.model_revision and m.active_price_revision=i.price_revision
        and m.enabled and m.version=new.applied_model_version and c.policy_epoch=new.policy_epoch
        and o.kind='MODEL_ACTIVATE' and o.state='SUCCEEDED' and not o.cancel_requested
        and o.result->>'appliedVersion'=new.applied_model_version::text and o.result->>'policyEpoch'=new.policy_epoch::text
        and (o.result->>'appliedAt')::timestamptz=new.applied_at)
    then raise exception 'native activation receipt, model and operation must commit atomically'; end if;
    return new;
end $function$;
create constraint trigger native_activation_commit_guard after insert on enterprise_ai_native_model_activation_receipt
    deferrable initially deferred for each row execute function enterprise_ai_native_activation_commit_guard();

create function enterprise_ai_native_activation_success_guard() returns trigger language plpgsql as $function$
begin
    if new.kind='MODEL_ACTIVATE' and new.state='SUCCEEDED' and not exists(
        select 1 from enterprise_ai_native_model_activation_receipt r where r.operation_id=new.id
        and new.result->>'appliedVersion'=r.applied_model_version::text and new.result->>'policyEpoch'=r.policy_epoch::text
        and (new.result->>'appliedAt')::timestamptz=r.applied_at)
    then raise exception 'successful activation requires its original atomic receipt'; end if;
    return new;
end $function$;
create constraint trigger native_activation_success_guard after insert or update on enterprise_ai_operation
    deferrable initially deferred for each row execute function enterprise_ai_native_activation_success_guard();

create or replace function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $function$
begin
    if new.execution_backend='LITELLM_DB_API' and not
        ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
        or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id))
        or (new.kind='BUDGET_ADJUST' and exists(select 1 from enterprise_ai_native_budget_intent i where i.operation_id=new.id))
        or (new.kind='REVISION_RETIRE' and exists(select 1 from enterprise_ai_native_model_retirement_intent i where i.operation_id=new.id))
        or (new.kind='MODEL_CHECK' and exists(select 1 from enterprise_ai_native_model_check_intent i where i.operation_id=new.id))
        or (new.kind='MODEL_ACTIVATE' and exists(select 1 from enterprise_ai_native_model_activation_intent i where i.operation_id=new.id)))
    then raise exception 'native operation requires its matching durable intent'; end if;
    return new;
end $function$;

-- Pending switches retain both candidate and previous mapping until the original operation closes.
CREATE OR REPLACE VIEW public.enterprise_ai_revision_retirement_dependency AS
select g.model_id,g.model_revision revision,'GENERATION'::varchar dependency_type,
    'generation:'||g.task_id||':'||g.generation dependency_id,'GENERATION_NOT_CLOSED'::varchar reason,false unknown
from enterprise_ai_generation g where g.state<>'CLOSED'
union all
select b.model_id,b.model_revision,'BINDING',b.id::text,'BINDING_NOT_REVOKED',false
from enterprise_ai_binding b where b.state in ('PENDING','ACTIVE')
union all
select b.model_id,b.model_revision,'LEASE',l.id::text,'LEASE_NOT_REVOKED',false
from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.state='LIVE'
union all
select b.model_id,b.model_revision,'CREDENTIAL',c.id::text,'NATIVE_CREDENTIAL_NOT_CLEANED',c.state='ISSUE_UNKNOWN'
from enterprise_ai_native_credential c join enterprise_ai_binding b on b.id=c.binding_id
where c.cleanup_state<>'CONFIRMED'
union all
select o.target_id,v.revision,'OPERATION',o.id::text,'CHECK_OR_ACTIVATION_PENDING',o.state='UNKNOWN' or o.cleanup_state in ('UNKNOWN','FAILED')
from enterprise_ai_operation o cross join lateral (values(o.desired_revision),(o.previous_revision)) v(revision)
where o.target_type='MODEL' and o.kind in ('MODEL_CHECK','MODEL_ACTIVATE') and v.revision is not null
    and (o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or o.cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))
union all
select n.model_id,n.model_revision,'NATIVE_MODEL',n.deployment_id::text,
    case when c.model_id is null then 'NATIVE_MODEL_SOURCE_UNRECONCILED' else 'NATIVE_MODEL_RETIREMENT_UNVERIFIED' end::varchar,true
from enterprise_ai_native_model_revision n left join enterprise_ai_native_model_credential c
    using(model_id,model_revision,price_revision)
union all
select i.model_id,i.model_revision,'NATIVE_MODEL_INTENT',i.operation_id::text,
    case when i.send_state='NOT_STARTED' then 'NATIVE_MODEL_CREATE_PENDING'
        when i.write_ack_at is null then 'NATIVE_MODEL_CREATE_SEND_UNCONFIRMED'
        else 'NATIVE_MODEL_CREATE_ACK_RETAINED' end::varchar,
    i.send_state='SEND_CLAIMED' and i.write_ack_at is null
from enterprise_ai_native_model_intent i join enterprise_ai_operation o on o.id=i.operation_id
where i.send_state='SEND_CLAIMED' or (i.cancelled_at is null
    and o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
union all
select b.model_id,b.model_revision,'NATIVE_HOLD',h.id::text,
    case when h.state in ('HELD','CONFIRMED') then 'NATIVE_REQUEST_HOLD_PENDING'
        else 'NATIVE_REQUEST_SEND_UNRESOLVED' end::varchar,h.send_claimed_at is not null
from enterprise_ai_native_request_hold h join enterprise_ai_binding b on b.id=h.binding_id
where h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN')
union all
select b.model_id,b.model_revision,'NATIVE_CALL',h.id::text,'NATIVE_CALL_RESULT_UNRECONCILED',true
from enterprise_ai_native_request_hold h join enterprise_ai_binding b on b.id=h.binding_id
where h.state='UPSTREAM_FINISHED'
union all
select c.native_model_id,c.native_model_revision,'NATIVE_DELIVERY',d.id::text,'NATIVE_KEY_DELIVERY_NOT_CLEANED',d.state='CLAIMING'
from enterprise_ai_native_delivery d join enterprise_ai_native_credential c on c.id=d.credential_id
where c.contract_version='LITELLM_NATIVE_V1' and c.cleanup_state<>'CONFIRMED' and d.state<>'INVALIDATED'
union all
select g.model_id,g.model_revision,'GENERATION_CLOCK','clock:'||k.task_id||':'||k.generation,'NATIVE_GENERATION_CLOCK_NOT_CLOSED',k.state='UNKNOWN'
from enterprise_ai_task_generation_clock k join enterprise_ai_generation g using(task_id,generation)
where k.state<>'CLOSED' and exists(select 1 from enterprise_ai_native_model_revision n
    where n.model_id=g.model_id and n.model_revision=g.model_revision);

CREATE OR REPLACE FUNCTION public.enterprise_ai_revision_admission_guard() RETURNS trigger LANGUAGE plpgsql AS $function$
declare model bigint; mapping bigint;
begin
    if tg_table_name='enterprise_ai_model' then
        if new.active_revision is null or (tg_op='UPDATE' and new.active_revision is not distinct from old.active_revision
            and not (new.enabled and not old.enabled)) then return new; end if;
        model:=new.id; mapping:=new.active_revision;
    elsif tg_table_name='enterprise_ai_generation' then
        if new.state='CLOSED' then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_binding' then
        if new.state not in ('PENDING','ACTIVE') then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_operation' then
        if new.target_type<>'MODEL' or new.kind not in ('MODEL_CHECK','MODEL_ACTIVATE')
            or (new.state not in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
                and new.cleanup_state not in ('PENDING','RUNNING','UNKNOWN','FAILED')) then return new; end if;
        if new.desired_revision is not null then perform enterprise_ai_revision_require_available(new.target_id,new.desired_revision); end if;
        if new.previous_revision is not null and new.previous_revision is distinct from new.desired_revision then
            perform enterprise_ai_revision_require_available(new.target_id,new.previous_revision); end if;
        return new;
    else raise exception 'unsupported native revision admission source';
    end if;
    perform enterprise_ai_revision_require_available(model,mapping); return new;
end $function$;
