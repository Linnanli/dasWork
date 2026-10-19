-- Native model credentials are explicit associations. Numeric legacy credential versions are never native authority.
-- This admission fence is not a physical deletion permit, a complete census or serving adoption evidence.
alter table enterprise_ai_native_provider_credential add constraint enterprise_ai_native_credential_source_identity
    unique(provider_id,credential_version,operation_id);

create table enterprise_ai_native_credential_reference_fence (
    provider_id bigint not null,
    credential_version bigint not null,
    operation_id uuid not null,
    reason varchar(32) not null check(reason='CANCELLED_ORIGIN'),
    created_at timestamptz not null default clock_timestamp(),
    primary key(provider_id,credential_version),
    foreign key(provider_id,credential_version,operation_id)
        references enterprise_ai_native_provider_credential(provider_id,credential_version,operation_id)
);
create function enterprise_ai_native_credential_fence_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'native credential admission closure is retained'; end if;
    if not exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.cancel_requested
        and o.kind='CREDENTIAL_REPLACE' and o.execution_backend='LITELLM_DB_API') then
        raise exception 'native credential admission closure requires original cancellation';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_credential_fence_guard before insert or update or delete on enterprise_ai_native_credential_reference_fence
    for each row execute function enterprise_ai_native_credential_fence_guard();

create function enterprise_ai_native_credential_cancel_fence() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    insert into enterprise_ai_native_credential_reference_fence(provider_id,credential_version,operation_id,reason)
        select c.provider_id,c.credential_version,c.operation_id,'CANCELLED_ORIGIN'
        from enterprise_ai_native_provider_credential c where c.operation_id=new.id
        on conflict(provider_id,credential_version) do nothing;
    return new;
end $$;
create trigger enterprise_ai_native_credential_cancel_fence after insert or update of cancel_requested on enterprise_ai_operation
    for each row when(new.execution_backend='LITELLM_DB_API' and new.kind='CREDENTIAL_REPLACE' and new.cancel_requested)
    execute function enterprise_ai_native_credential_cancel_fence();
create function enterprise_ai_native_credential_initial_fence() returns trigger language plpgsql as $$
begin
    if exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.cancel_requested) then
        insert into enterprise_ai_native_credential_reference_fence(provider_id,credential_version,operation_id,reason)
            values(new.provider_id,new.credential_version,new.operation_id,'CANCELLED_ORIGIN');
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_credential_initial_fence after insert on enterprise_ai_native_provider_credential
    for each row execute function enterprise_ai_native_credential_initial_fence();
-- Backfill cancellation facts only; no absence, cleanup or successful deletion is inferred.
insert into enterprise_ai_native_credential_reference_fence(provider_id,credential_version,operation_id,reason)
    select c.provider_id,c.credential_version,c.operation_id,'CANCELLED_ORIGIN'
    from enterprise_ai_native_provider_credential c join enterprise_ai_operation o on o.id=c.operation_id where o.cancel_requested;

create function enterprise_ai_native_credential_fenced_send_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED'
        and exists(select 1 from enterprise_ai_native_credential_reference_fence f
            where f.provider_id=new.provider_id and f.credential_version=new.credential_version) then
        raise exception 'native credential admission is permanently closed';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_credential_fenced_send_guard before update of send_state on enterprise_ai_native_provider_credential
    for each row execute function enterprise_ai_native_credential_fenced_send_guard();

create table enterprise_ai_native_model_credential (
    model_id bigint not null,
    model_revision bigint not null,
    price_revision bigint not null,
    provider_id bigint not null,
    credential_version bigint not null,
    credential_operation_id uuid not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(model_id,model_revision,price_revision),
    foreign key(model_id,model_revision,price_revision)
        references enterprise_ai_native_model_revision(model_id,model_revision,price_revision),
    foreign key(provider_id,credential_version,credential_operation_id)
        references enterprise_ai_native_provider_credential(provider_id,credential_version,operation_id)
);
create index enterprise_ai_native_model_credential_provider on enterprise_ai_native_model_credential(provider_id,credential_version);
create function enterprise_ai_native_model_credential_guard() returns trigger language plpgsql as $$
begin
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    if not exists(select 1 from enterprise_ai_model_revision m
        join enterprise_ai_native_provider_credential c on c.provider_id=m.provider_id and c.provider_config_version=m.provider_config_version
        join enterprise_ai_operation o on o.id=c.operation_id
        join enterprise_ai_provider p on p.id=m.provider_id and p.state<>'ARCHIVED'
        where m.model_id=new.model_id and m.revision=new.model_revision and m.credential_version is null
          and c.provider_id=new.provider_id and c.credential_version=new.credential_version and c.operation_id=new.credential_operation_id
          and c.send_state='SEND_CLAIMED' and c.write_ack_at is not null
          and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
          and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
              where f.provider_id=c.provider_id and f.credential_version=c.credential_version)) then
        raise exception 'native model requires matching original ACK and open native credential admission';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_credential_guard before insert on enterprise_ai_native_model_credential
    for each row execute function enterprise_ai_native_model_credential_guard();
create trigger enterprise_ai_native_model_credential_immutable before update or delete on enterprise_ai_native_model_credential
    for each row execute function enterprise_ai_reject_snapshot_mutation();

create function enterprise_ai_native_model_requires_credential() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_native_model_credential c
        where c.model_id=new.model_id and c.model_revision=new.model_revision and c.price_revision=new.price_revision) then
        raise exception 'native model requires an explicit native credential association';
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_native_model_requires_credential after insert on enterprise_ai_native_model_revision
    deferrable initially deferred for each row execute function enterprise_ai_native_model_requires_credential();
-- Existing deployments remain source-unreconciled. Only an explicit later association can add ownership.
-- All native rows, including unassociated historical rows, block retirement below.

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
    using(model_id,model_revision,price_revision);
