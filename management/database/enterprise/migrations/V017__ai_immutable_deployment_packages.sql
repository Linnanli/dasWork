-- T08: server-owned queued mappings, immutable full package plans and registered signed artifacts.
-- Neither package registration nor executor readiness can change a model's active pointer.
create table enterprise_ai_package_request (
    operation_id uuid not null references enterprise_ai_operation(id),
    environment_id varchar(64) not null references enterprise_ai_deployment_environment(id),
    model_id bigint not null,
    revision bigint not null,
    state varchar(16) not null default 'PENDING' check (state in ('PENDING','SETTLED')),
    created_at timestamptz not null default now(),
    settled_at timestamptz,
    primary key(operation_id,environment_id,model_id,revision),
    foreign key(model_id,revision) references enterprise_ai_model_revision(model_id,revision),
    check ((state='PENDING' and settled_at is null) or (state='SETTLED' and settled_at is not null))
);
create index enterprise_ai_package_request_pending on enterprise_ai_package_request(environment_id) where state='PENDING';
create table enterprise_ai_resource_route (
    environment_id varchar(64) not null,
    resource_id varchar(128) not null,
    incarnation uuid not null,
    model_id bigint not null,
    revision bigint not null,
    created_at timestamptz not null default now(),
    primary key(environment_id,resource_id,incarnation,model_id,revision),
    foreign key(environment_id,resource_id,incarnation) references enterprise_ai_deployment_resource(environment_id,resource_id,incarnation),
    foreign key(model_id,revision) references enterprise_ai_model_revision(model_id,revision)
);
create table enterprise_ai_deployment_release (
    id uuid primary key,
    environment_id varchar(64) not null references enterprise_ai_deployment_environment(id),
    operation_id uuid not null references enterprise_ai_operation(id),
    step_id uuid not null,
    planned_claim_id uuid not null,
    planned_fence bigint not null,
    catalog_version bigint not null check (catalog_version>0),
    manifest jsonb not null check (jsonb_typeof(manifest)='object'),
    manifest_digest char(64) check (manifest_digest ~ '^[0-9a-f]{64}$'),
    artifact_ref varchar(256),
    signing_key_id varchar(64),
    state varchar(16) not null default 'PLANNED' check (state in ('PLANNED','REGISTERED')),
    created_at timestamptz not null default now(),
    registered_at timestamptz,
    foreign key(environment_id,planned_claim_id,planned_fence) references enterprise_ai_deployment_claim(environment_id,id,fence),
    unique(environment_id,id),
    check ((state='PLANNED' and manifest_digest is null and artifact_ref is null and signing_key_id is null and registered_at is null)
        or (state='REGISTERED' and manifest_digest is not null and artifact_ref='artifact:v1:'||id||':'||manifest_digest
            and signing_key_id ~ '^[A-Za-z0-9._-]{1,64}$' and registered_at is not null))
);
create index enterprise_ai_deployment_release_operation on enterprise_ai_deployment_release(operation_id,created_at,id);
create trigger enterprise_ai_resource_route_immutable before update or delete on enterprise_ai_resource_route
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_resource_route_guard() returns trigger language plpgsql as $$
declare resource enterprise_ai_deployment_resource; mapping enterprise_ai_model_revision;
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    select * into resource from enterprise_ai_deployment_resource where environment_id=new.environment_id
        and resource_id=new.resource_id and incarnation=new.incarnation for update;
    select * into mapping from enterprise_ai_model_revision where model_id=new.model_id and revision=new.revision;
    if resource.state<>'PRESENT' or resource.cleanup_claim_id is not null or mapping.credential_version is null
        or not exists(select 1 from enterprise_ai_resource_secret s where s.environment_id=new.environment_id
            and s.resource_id=new.resource_id and s.incarnation=new.incarnation and s.provider_id=mapping.provider_id
            and s.credential_version=mapping.credential_version)
        or (resource.kind='ROUTE' and exists(select 1 from enterprise_ai_resource_route b where b.environment_id=new.environment_id
            and b.resource_id=new.resource_id and b.incarnation=new.incarnation)) then raise exception 'resource route binding unavailable or conflicts'; end if;
    update enterprise_ai_deployment_resource set reference_version=reference_version+1 where environment_id=new.environment_id
        and resource_id=new.resource_id and incarnation=new.incarnation;
    return new;
end $$;
create trigger enterprise_ai_resource_route_guard before insert on enterprise_ai_resource_route
    for each row execute function enterprise_ai_resource_route_guard();
create function enterprise_ai_deployment_release_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' or old.state<>'PLANNED' or new.state<>'REGISTERED'
        or (to_jsonb(new)-array['state','manifest_digest','artifact_ref','signing_key_id','registered_at'])<>
           (to_jsonb(old)-array['state','manifest_digest','artifact_ref','signing_key_id','registered_at']) then
        raise exception 'immutable release attempt'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_release_guard before update or delete on enterprise_ai_deployment_release
    for each row execute function enterprise_ai_deployment_release_guard();
create function enterprise_ai_package_request_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' or old.state<>'PENDING' or new.state<>'SETTLED'
        or (to_jsonb(new)-array['state','settled_at'])<>(to_jsonb(old)-array['state','settled_at']) then
        raise exception 'immutable queued package request'; end if;
    return new;
end $$;
create trigger enterprise_ai_package_request_guard before update or delete on enterprise_ai_package_request
    for each row execute function enterprise_ai_package_request_guard();

-- The service adds all references in the same short transaction. Bare SQL must not omit that admission.
-- Check at commit so route registration, queueing, and final owner changes can be ordered within one transaction.
create function enterprise_ai_queued_resource_owner_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    if exists(select 1 from enterprise_ai_package_request q
        join enterprise_ai_resource_route b on b.environment_id=q.environment_id and b.model_id=q.model_id and b.revision=q.revision
        join enterprise_ai_deployment_resource r on r.environment_id=b.environment_id and r.resource_id=b.resource_id and r.incarnation=b.incarnation
        where q.environment_id=new.environment_id and q.state='PENDING' and r.state<>'DELETED'
            and not exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=b.environment_id and f.resource_id=b.resource_id
                and f.incarnation=b.incarnation and f.owner_type='QUEUED'
                and f.owner_id='queued:'||q.operation_id||':'||q.model_id||':'||q.revision
                and f.takeover_operation_id=q.operation_id and f.state<>'RELEASED')) then
        raise exception 'queued package requires exact physical resource ownership';
    end if;
    return null;
end $$;
create constraint trigger enterprise_ai_queued_request_owner_guard after insert or update on enterprise_ai_package_request
    deferrable initially deferred for each row execute function enterprise_ai_queued_resource_owner_guard();
create constraint trigger enterprise_ai_queued_route_owner_guard after insert on enterprise_ai_resource_route
    deferrable initially deferred for each row execute function enterprise_ai_queued_resource_owner_guard();
create constraint trigger enterprise_ai_queued_reference_owner_guard after insert or update on enterprise_ai_resource_reference
    deferrable initially deferred for each row execute function enterprise_ai_queued_resource_owner_guard();
