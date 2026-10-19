-- Current native ownership joins the original retirement census; installation grants no delete authority.
-- Neither lease expiry, a native HTTP finish nor a Main terminal settles native cost/result uncertainty.
create or replace view enterprise_ai_revision_retirement_dependency as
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
select q.model_id,q.revision,q.owner_type,q.owner_id,'EXECUTION_OR_ACCOUNTING_UNRESOLVED',q.reference_state='UNKNOWN'
from enterprise_ai_gateway_resource_requirement q where q.owner_type in ('REQUEST','ATTEMPT')
union all
select q.model_id,q.revision,'QUEUED',q.operation_id::text,'PACKAGE_REQUEST_PENDING',false
from enterprise_ai_package_request q where q.state='PENDING'
union all
select b.model_id,b.revision,'RESOURCE',b.environment_id||':'||b.resource_id||':'||b.incarnation,
    'RESOURCE_NOT_DELETED',r.state='DELETING'
from enterprise_ai_resource_route b join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
where r.state<>'DELETED'
union all
select (route->>'modelId')::bigint,(route->>'revision')::bigint,'DESIRED_RELEASE',d.release_id::text,'DESIRED_DEPLOYMENT_RETAINS_MAPPING',false
from enterprise_ai_deployment_desired d join enterprise_ai_deployment_release r on r.id=d.release_id
cross join lateral jsonb_array_elements(coalesce(r.manifest->'routes','[]'::jsonb)) route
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

-- Retirement admission and every newly acquired native permission follow root/control order.
-- This lock reserves no physical deletion and does not certify that existing owners are drained.
create function enterprise_ai_native_retirement_operation_lock() returns trigger language plpgsql as $$
begin
    if new.kind='REVISION_RETIRE' or (tg_op='UPDATE' and old.kind='REVISION_RETIRE') then
        if new.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
            and current_setting('transaction_isolation')<>'read committed' then
            raise exception 'NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED';
        end if;
        perform id from enterprise_instance where id=1 for update;
        perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    end if;
    return new;
end $$;
create trigger enterprise_ai_00_native_retirement_lock before insert or update on enterprise_ai_operation
    for each row execute function enterprise_ai_native_retirement_operation_lock();

create function enterprise_ai_native_revision_admission_guard() returns trigger language plpgsql as $$
declare model bigint; mapping bigint;
begin
    if tg_table_name='enterprise_ai_native_credential' then
        -- A late original native ACK may still be retained. Only insertion and the first issue send acquire permission.
        if new.contract_version<>'LITELLM_NATIVE_V1'
            or (tg_op='UPDATE' and not (old.send_started_at is null and new.send_started_at is not null)) then return new; end if;
        model:=new.native_model_id; mapping:=new.native_model_revision;
    elsif tg_table_name='enterprise_ai_native_delivery' then
        if new.state not in ('CLAIMING','CLAIMED') then return new; end if;
        select native_model_id,native_model_revision into model,mapping from enterprise_ai_native_credential
            where id=new.credential_id and contract_version='LITELLM_NATIVE_V1';
        if not found then return new; end if;
    elsif tg_table_name='enterprise_ai_native_request_hold' then
        if new.state not in ('HELD','CONFIRMED','SEND_CLAIMED') then return new; end if;
        select model_id,model_revision into model,mapping from enterprise_ai_binding where id=new.binding_id;
    else
        select model_id,model_revision into model,mapping from enterprise_ai_generation
            where task_id=new.task_id and generation=new.generation;
    end if;
    -- Root locks alone cannot refresh a repeatable-read snapshot after a competing retirement commits.
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED'; end if;
    perform enterprise_ai_revision_require_available(model,mapping);
    return new;
end $$;
create trigger enterprise_ai_00_native_revision_admission before insert or update on enterprise_ai_native_credential
    for each row execute function enterprise_ai_native_revision_admission_guard();
create trigger enterprise_ai_00_native_revision_admission before update on enterprise_ai_native_delivery
    for each row execute function enterprise_ai_native_revision_admission_guard();
create trigger enterprise_ai_00_native_revision_admission before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_revision_admission_guard();
create trigger enterprise_ai_00_native_revision_admission before insert on enterprise_ai_generation_preparation
    for each row execute function enterprise_ai_native_revision_admission_guard();
create trigger enterprise_ai_00_native_revision_admission before insert on enterprise_ai_native_turn_activation
    for each row execute function enterprise_ai_native_revision_admission_guard();

-- Recheck the surviving permission, not a superseded transition, at transaction commit.
-- A later retirement inserted in the same transaction cannot coexist with new native permission.
create function enterprise_ai_native_revision_admission_commit_guard() returns trigger language plpgsql as $$
declare model bigint; mapping bigint;
begin
    if tg_table_name='enterprise_ai_native_credential' then
        if new.contract_version<>'LITELLM_NATIVE_V1' or (tg_op='UPDATE'
            and not (old.send_started_at is null and new.send_started_at is not null)) then return null; end if;
        select native_model_id,native_model_revision into model,mapping from enterprise_ai_native_credential
            where id=new.id and state in ('ISSUING','ISSUE_UNKNOWN','ACTIVE');
    elsif tg_table_name='enterprise_ai_native_delivery' then
        if new.state not in ('CLAIMING','CLAIMED') then return null; end if;
        select c.native_model_id,c.native_model_revision into model,mapping from enterprise_ai_native_delivery d
            join enterprise_ai_native_credential c on c.id=d.credential_id where d.id=new.id
            and d.state in ('CLAIMING','CLAIMED') and c.contract_version='LITELLM_NATIVE_V1' and c.cleanup_state<>'CONFIRMED';
    elsif tg_table_name='enterprise_ai_native_request_hold' then
        if new.state not in ('HELD','CONFIRMED','SEND_CLAIMED') then return null; end if;
        select b.model_id,b.model_revision into model,mapping from enterprise_ai_native_request_hold h
            join enterprise_ai_binding b on b.id=h.binding_id where h.id=new.id and h.state in ('HELD','CONFIRMED','SEND_CLAIMED');
    else
        select model_id,model_revision into model,mapping from enterprise_ai_generation
            where task_id=new.task_id and generation=new.generation and state<>'CLOSED';
    end if;
    if found then perform enterprise_ai_revision_require_available(model,mapping); end if;
    return null;
end $$;
create constraint trigger enterprise_ai_native_revision_admission_commit after insert or update on enterprise_ai_native_credential
    deferrable initially deferred for each row execute function enterprise_ai_native_revision_admission_commit_guard();
create constraint trigger enterprise_ai_native_revision_admission_commit after update on enterprise_ai_native_delivery
    deferrable initially deferred for each row execute function enterprise_ai_native_revision_admission_commit_guard();
create constraint trigger enterprise_ai_native_revision_admission_commit after insert or update on enterprise_ai_native_request_hold
    deferrable initially deferred for each row execute function enterprise_ai_native_revision_admission_commit_guard();
create constraint trigger enterprise_ai_native_revision_admission_commit after insert on enterprise_ai_generation_preparation
    deferrable initially deferred for each row execute function enterprise_ai_native_revision_admission_commit_guard();
create constraint trigger enterprise_ai_native_revision_admission_commit after insert on enterprise_ai_native_turn_activation
    deferrable initially deferred for each row execute function enterprise_ai_native_revision_admission_commit_guard();

-- Retained historical rows are evidence. Invalid retired ownership stops the upgrade instead of being rewritten.
do $$ begin
    if exists(select 1 from enterprise_ai_model_revision r join enterprise_ai_revision_retirement_dependency d
        on d.model_id=r.model_id and d.revision=r.revision where r.retired_at is not null) then
        raise exception 'existing retired mappings have unresolved native ownership';
    end if;
end $$;
