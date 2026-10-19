-- X01/T08 share the existing exact resource registry. No runtime, admission or dispatch permission is granted.
-- Accounting completion is separate from execution completion; UNKNOWN and review keep physical dependencies.
create view enterprise_ai_gateway_resource_requirement as
with pending_attempt as (
    select a.*,r.task_id,r.generation,
        case when a.dispatch_state='UNKNOWN' or a.accounting_state in ('UNKNOWN','REVIEW_REQUIRED') then 'UNKNOWN' else 'LIVE' end reference_state
    from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id
    where not ((a.dispatch_state='REJECTED' and a.accounting_state='RELEASED')
        or (a.dispatch_state in ('SUCCEEDED','FAILED','CANCELLED') and a.accounting_state='SETTLED'))
)
select 'GENERATION'::varchar owner_type,'generation:'||g.task_id||':'||g.generation owner_id,g.model_id,g.model_revision revision,'LIVE'::varchar reference_state
from enterprise_ai_generation g where g.state<>'CLOSED'
union all
select 'ATTEMPT',a.id::text,a.model_id,a.model_revision,a.reference_state from pending_attempt a
union all
select 'REQUEST',r.id::text,r.model_id,r.model_revision,
    case when exists(select 1 from pending_attempt a where a.request_id=r.id and a.reference_state='UNKNOWN') then 'UNKNOWN' else 'LIVE' end
from enterprise_ai_request r where exists(select 1 from pending_attempt a where a.request_id=r.id)
    or not exists(select 1 from enterprise_ai_attempt a where a.request_id=r.id);

create index enterprise_ai_resource_route_mapping on enterprise_ai_resource_route(model_id,revision,environment_id,resource_id,incarnation);
create index enterprise_ai_generation_resource_mapping on enterprise_ai_generation(model_id,model_revision) where state<>'CLOSED';

-- Bare SQL cannot omit ownership, release it while execution is unresolved, or downgrade UNKNOWN.
-- Scope environment mutations locally: independent package builders must not lock one another's environments.
create function enterprise_ai_gateway_resource_owner_guard() returns trigger language plpgsql as $$
declare affected_environment varchar;
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
    if tg_table_name in ('enterprise_ai_resource_route','enterprise_ai_resource_reference','enterprise_ai_deployment_resource') then
        affected_environment:=new.environment_id;
    end if;
    perform e.id from enterprise_ai_deployment_environment e where affected_environment is null or e.id=affected_environment order by e.id for update;
    if exists(
        select 1 from enterprise_ai_gateway_resource_requirement q
        join enterprise_ai_resource_route b on b.model_id=q.model_id and b.revision=q.revision
        join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
        where r.state<>'DELETED' and (affected_environment is null or r.environment_id=affected_environment)
            and not exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=r.environment_id
                and f.resource_id=r.resource_id and f.incarnation=r.incarnation and f.owner_type=q.owner_type and f.owner_id=q.owner_id
                and f.takeover_operation_id is null and f.state<>'RELEASED'
                and (q.reference_state<>'UNKNOWN' or f.state='UNKNOWN'))
    ) then raise exception 'gateway dependency requires exact live or unknown physical resource ownership'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_generation_resource_owner after insert or update on enterprise_ai_generation
    deferrable initially deferred for each row execute function enterprise_ai_gateway_resource_owner_guard();
create constraint trigger enterprise_ai_request_resource_owner after insert or update on enterprise_ai_request
    deferrable initially deferred for each row execute function enterprise_ai_gateway_resource_owner_guard();
create constraint trigger enterprise_ai_attempt_resource_owner after insert or update on enterprise_ai_attempt
    deferrable initially deferred for each row execute function enterprise_ai_gateway_resource_owner_guard();
create constraint trigger enterprise_ai_route_gateway_resource_owner after insert on enterprise_ai_resource_route
    deferrable initially deferred for each row execute function enterprise_ai_gateway_resource_owner_guard();
create constraint trigger enterprise_ai_reference_gateway_resource_owner after insert or update on enterprise_ai_resource_reference
    deferrable initially deferred for each row execute function enterprise_ai_gateway_resource_owner_guard();
create constraint trigger enterprise_ai_physical_gateway_resource_owner after insert or update on enterprise_ai_deployment_resource
    deferrable initially deferred for each row execute function enterprise_ai_gateway_resource_owner_guard();

-- Upgrade stops rather than fabricating missing ownership for any existing mapped live execution.
do $$ begin
    if exists(select 1 from enterprise_ai_gateway_resource_requirement q
        join enterprise_ai_resource_route b on b.model_id=q.model_id and b.revision=q.revision
        join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
        where r.state<>'DELETED' and not exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=r.environment_id
            and f.resource_id=r.resource_id and f.incarnation=r.incarnation and f.owner_type=q.owner_type and f.owner_id=q.owner_id
            and f.takeover_operation_id is null and f.state<>'RELEASED' and (q.reference_state<>'UNKNOWN' or f.state='UNKNOWN')))
        then raise exception 'existing gateway dependencies must be reconciled before upgrade'; end if;
end $$;
