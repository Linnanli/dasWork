-- The current receiving proxy is a physical resource, even when it holds no model secret itself.
-- Existing deployments must already have their exact resource/ref registration; do not invent it during upgrade.
create table enterprise_ai_resource_executor (
    environment_id varchar(64) not null,
    resource_id varchar(128) not null,
    incarnation uuid not null,
    executor_id uuid not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(environment_id,resource_id,incarnation),
    foreign key(environment_id,resource_id,incarnation) references enterprise_ai_deployment_resource(environment_id,resource_id,incarnation)
);
create function enterprise_ai_resource_executor_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'immutable physical executor ownership'; end if;
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    if not exists(select 1 from enterprise_ai_deployment_resource r where r.environment_id=new.environment_id
        and r.resource_id=new.resource_id and r.incarnation=new.incarnation and r.kind='PROCESS'
        and r.state='PRESENT' and r.cleanup_claim_id is null) then raise exception 'executor binding requires an available process'; end if;
    return new;
end $$;
create trigger enterprise_ai_resource_executor_guard before insert or update or delete on enterprise_ai_resource_executor
    for each row execute function enterprise_ai_resource_executor_guard();

create function enterprise_ai_current_proxy_resource_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    if exists (
        select 1 from enterprise_ai_serving_set s where s.environment_id=new.environment_id and not exists (
            select 1 from enterprise_ai_deployment_resource r where r.environment_id=s.environment_id
                and r.resource_id='proxy' and r.incarnation=s.proxy_incarnation and r.kind='PROCESS'
                and r.state='PRESENT' and r.cleanup_claim_id is null
                and not exists(select 1 from enterprise_ai_resource_secret b where b.environment_id=r.environment_id
                    and b.resource_id=r.resource_id and b.incarnation=r.incarnation)
                and exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=r.environment_id
                    and f.resource_id=r.resource_id and f.incarnation=r.incarnation and f.owner_type='CANDIDATE'
                    and f.owner_id='proxy:'||s.proxy_incarnation||':'||f.takeover_operation_id and f.state<>'RELEASED')
        )
    ) then raise exception 'current proxy requires its exact live physical resource ownership'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_current_proxy_set_owner after insert or update on enterprise_ai_serving_set
    deferrable initially deferred for each row execute function enterprise_ai_current_proxy_resource_guard();
create constraint trigger enterprise_ai_current_proxy_reference_owner after insert or update on enterprise_ai_resource_reference
    deferrable initially deferred for each row execute function enterprise_ai_current_proxy_resource_guard();
create constraint trigger enterprise_ai_current_proxy_physical_owner after insert or update on enterprise_ai_deployment_resource
    deferrable initially deferred for each row execute function enterprise_ai_current_proxy_resource_guard();
create constraint trigger enterprise_ai_current_proxy_secret_owner after insert or update on enterprise_ai_resource_secret
    deferrable initially deferred for each row execute function enterprise_ai_current_proxy_resource_guard();

do $$ begin
    if exists(select 1 from enterprise_ai_serving_set s where not exists(
        select 1 from enterprise_ai_deployment_resource r where r.environment_id=s.environment_id and r.resource_id='proxy'
            and r.incarnation=s.proxy_incarnation and r.kind='PROCESS' and r.state='PRESENT' and r.cleanup_claim_id is null
            and not exists(select 1 from enterprise_ai_resource_secret b where b.environment_id=r.environment_id
                and b.resource_id=r.resource_id and b.incarnation=r.incarnation)
            and exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=r.environment_id
                and f.resource_id=r.resource_id and f.incarnation=r.incarnation and f.owner_type='CANDIDATE'
                and f.owner_id='proxy:'||s.proxy_incarnation||':'||f.takeover_operation_id and f.state<>'RELEASED')
    )) then raise exception 'existing current proxy resource ownership must be reconciled before upgrade'; end if;
end $$;
