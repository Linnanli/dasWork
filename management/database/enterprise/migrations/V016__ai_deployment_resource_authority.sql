-- T08: durable environment fences and resource ownership. No deployment is declared applied here.
create table enterprise_ai_deployment_environment (
    id varchar(64) primary key check (id ~ '^[a-z][a-z0-9-]{0,63}$'),
    purpose varchar(16) not null check (purpose in ('BUSINESS','DIAGNOSTIC')),
    max_members integer not null check (max_members between 1 and 64),
    lease_seconds integer not null check (lease_seconds between 5 and 300),
    fence bigint not null default 0 check (fence>=0),
    current_claim_id uuid,
    created_at timestamptz not null default now()
);
create table enterprise_ai_deployment_claim (
    id uuid primary key,
    environment_id varchar(64) not null references enterprise_ai_deployment_environment(id),
    operation_id uuid not null references enterprise_ai_operation(id),
    worker_id varchar(64) not null check (worker_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    step_id uuid not null,
    fence bigint not null check (fence>0),
    lease_sequence bigint not null default 1 check (lease_sequence>0),
    lease_until timestamptz not null,
    state varchar(16) not null default 'LIVE' check (state in ('LIVE','EXPIRED','RELEASED')),
    created_at timestamptz not null default now(),
    unique(environment_id,fence),
    unique(environment_id,id,fence)
);
alter table enterprise_ai_deployment_environment add foreign key(id,current_claim_id,fence)
    references enterprise_ai_deployment_claim(environment_id,id,fence) deferrable initially deferred;
create unique index enterprise_ai_deployment_one_live_claim on enterprise_ai_deployment_claim(environment_id) where state='LIVE';

create table enterprise_ai_deployment_resource (
    environment_id varchar(64) not null references enterprise_ai_deployment_environment(id),
    resource_id varchar(128) not null check (resource_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    incarnation uuid not null,
    kind varchar(16) not null check (kind in ('ROUTE','PROCESS','ARTIFACT')),
    state varchar(16) not null default 'PRESENT' check (state in ('PRESENT','DELETING','DELETED')),
    reference_version bigint not null default 1 check (reference_version>0),
    cleanup_claim_id uuid,
    created_at timestamptz not null default now(),
    primary key(environment_id,resource_id,incarnation)
);
create table enterprise_ai_resource_secret (
    environment_id varchar(64) not null,
    resource_id varchar(128) not null,
    incarnation uuid not null,
    provider_id bigint not null,
    credential_version bigint not null,
    secret_owner_id varchar(128) not null,
    reference_kind varchar(16) not null default 'DEPLOYMENT' check (reference_kind='DEPLOYMENT'),
    primary key(environment_id,resource_id,incarnation,provider_id,credential_version),
    foreign key(environment_id,resource_id,incarnation) references enterprise_ai_deployment_resource(environment_id,resource_id,incarnation),
    foreign key(reference_kind,secret_owner_id,provider_id,credential_version)
        references enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version)
);

create table enterprise_ai_resource_reference (
    environment_id varchar(64) not null,
    resource_id varchar(128) not null,
    incarnation uuid not null,
    owner_type varchar(16) not null check (owner_type in ('ACTIVE','CANDIDATE','QUEUED','CHECK','GENERATION','REQUEST','ATTEMPT','UNKNOWN')),
    owner_id varchar(128) not null check (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    state varchar(16) not null default 'LIVE' check (state in ('LIVE','UNKNOWN','RELEASED')),
    catalog_version bigint not null check (catalog_version>0),
    takeover_operation_id uuid references enterprise_ai_operation(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key(environment_id,resource_id,incarnation,owner_type,owner_id),
    foreign key(environment_id,resource_id,incarnation) references enterprise_ai_deployment_resource(environment_id,resource_id,incarnation)
);
create index enterprise_ai_resource_owner on enterprise_ai_resource_reference(owner_type,owner_id,state);
create index enterprise_ai_resource_live on enterprise_ai_resource_reference(environment_id,resource_id,incarnation) where state<>'RELEASED';

create table enterprise_ai_resource_cleanup_claim (
    id uuid primary key,
    environment_id varchar(64) not null,
    resource_id varchar(128) not null,
    incarnation uuid not null,
    operation_id uuid not null references enterprise_ai_operation(id),
    step_id uuid not null,
    deployment_claim_id uuid not null,
    fence bigint not null check (fence>0),
    catalog_version bigint not null check (catalog_version>0),
    reference_version bigint not null check (reference_version>0),
    state varchar(24) not null default 'RESERVED' check (state in ('RESERVED','EXECUTING','UNKNOWN','CONFIRMED','SKIPPED_REFERENCED','SUPERSEDED')),
    takeover_owner_type varchar(16),
    takeover_owner_id varchar(128),
    takeover_operation_id uuid references enterprise_ai_operation(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(environment_id,resource_id,incarnation,id),
    unique(operation_id,step_id,environment_id,resource_id,incarnation),
    foreign key(environment_id,resource_id,incarnation) references enterprise_ai_deployment_resource(environment_id,resource_id,incarnation),
    foreign key(environment_id,deployment_claim_id,fence) references enterprise_ai_deployment_claim(environment_id,id,fence),
    check ((state='SKIPPED_REFERENCED' and takeover_owner_type is not null and takeover_owner_id is not null)
        or (state<>'SKIPPED_REFERENCED' and takeover_owner_type is null and takeover_owner_id is null and takeover_operation_id is null))
);
create unique index enterprise_ai_resource_one_cleanup on enterprise_ai_resource_cleanup_claim(environment_id,resource_id,incarnation)
    where state in ('RESERVED','EXECUTING','UNKNOWN');
alter table enterprise_ai_deployment_resource add foreign key(environment_id,resource_id,incarnation,cleanup_claim_id)
    references enterprise_ai_resource_cleanup_claim(environment_id,resource_id,incarnation,id) deferrable initially deferred;

create table enterprise_ai_deployment_event (
    id uuid primary key,
    environment_id varchar(64) not null references enterprise_ai_deployment_environment(id),
    event_type varchar(32) not null check (event_type in ('LEASE_ACQUIRED','LEASE_RENEWED','LEASE_RELEASED','RESOURCE_REGISTERED','REFERENCE_ADDED',
        'REFERENCE_CHANGED','CLEANUP_RESERVED','CLEANUP_EXECUTING','CLEANUP_UNKNOWN','CLEANUP_CONFIRMED','CLEANUP_TAKEN_OVER','CLEANUP_SUPERSEDED')),
    details jsonb not null check (jsonb_typeof(details)='object'),
    created_at timestamptz not null default now()
);
create trigger enterprise_ai_deployment_event_immutable before update or delete on enterprise_ai_deployment_event
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_resource_secret_immutable before update or delete on enterprise_ai_resource_secret
    for each row execute function enterprise_ai_reject_snapshot_mutation();

create function enterprise_ai_deployment_environment_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained deployment environment'; end if;
    if (new.id,new.purpose,new.max_members,new.lease_seconds,new.created_at) is distinct from
       (old.id,old.purpose,old.max_members,old.lease_seconds,old.created_at)
       or new.fence<old.fence or new.fence>old.fence+1 then raise exception 'immutable environment or nonmonotonic fence'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_environment_guard before update or delete on enterprise_ai_deployment_environment
    for each row execute function enterprise_ai_deployment_environment_guard();
create function enterprise_ai_deployment_claim_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained deployment lease'; end if;
    if (new.id,new.environment_id,new.operation_id,new.worker_id,new.step_id,new.fence,new.created_at) is distinct from
       (old.id,old.environment_id,old.operation_id,old.worker_id,old.step_id,old.fence,old.created_at)
       or old.state<>'LIVE' or not (
           (new.state='LIVE' and old.lease_until>clock_timestamp() and new.lease_sequence=old.lease_sequence+1 and new.lease_until>old.lease_until)
           or (new.state in ('EXPIRED','RELEASED') and new.lease_sequence=old.lease_sequence and new.lease_until=old.lease_until))
       then raise exception 'invalid deployment lease transition'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_claim_guard before update or delete on enterprise_ai_deployment_claim
    for each row execute function enterprise_ai_deployment_claim_guard();

-- All reference admission and deletion state changes serialize on the exact resource row.
-- A committed EXECUTING/UNKNOWN claim cannot be revoked to admit a new reference.
create function enterprise_ai_resource_reference_guard() returns trigger language plpgsql as $$
declare resource enterprise_ai_deployment_resource;
begin
    if tg_op='DELETE' then raise exception 'retained resource ownership history'; end if;
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    if tg_op='UPDATE' and ((to_jsonb(new)-array['state','updated_at'])<>(to_jsonb(old)-array['state','updated_at'])
        or old.state='RELEASED') then raise exception 'immutable resource reference'; end if;
    select * into resource from enterprise_ai_deployment_resource where environment_id=new.environment_id
        and resource_id=new.resource_id and incarnation=new.incarnation for update;
    if new.state<>'RELEASED' and (resource.state<>'PRESENT' or resource.cleanup_claim_id is not null)
        then raise exception 'resource unavailable or reserved for deletion'; end if;
    update enterprise_ai_deployment_resource set reference_version=reference_version+1 where environment_id=new.environment_id
        and resource_id=new.resource_id and incarnation=new.incarnation;
    return new;
end $$;
create trigger enterprise_ai_resource_reference_guard before insert or update or delete on enterprise_ai_resource_reference
    for each row execute function enterprise_ai_resource_reference_guard();

create function enterprise_ai_resource_cleanup_guard() returns trigger language plpgsql as $$
declare resource enterprise_ai_deployment_resource;
begin
    if tg_op='DELETE' then raise exception 'retained cleanup history'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    select * into resource from enterprise_ai_deployment_resource where environment_id=new.environment_id
        and resource_id=new.resource_id and incarnation=new.incarnation for update;
    if tg_op='INSERT' then
        if new.state<>'RESERVED' or resource.state<>'PRESENT' or resource.cleanup_claim_id is not null then
            raise exception 'cleanup requires a present unclaimed resource'; end if;
    else
        if (to_jsonb(new)-array['state','deployment_claim_id','fence','updated_at','takeover_owner_type','takeover_owner_id','takeover_operation_id'])<>
           (to_jsonb(old)-array['state','deployment_claim_id','fence','updated_at','takeover_owner_type','takeover_owner_id','takeover_operation_id'])
           or not ((old.state='RESERVED' and new.state in ('EXECUTING','SKIPPED_REFERENCED','RESERVED','SUPERSEDED'))
               or (old.state in ('EXECUTING','UNKNOWN') and new.state in ('UNKNOWN','CONFIRMED',old.state)))
           then raise exception 'immutable cleanup intent or invalid transition'; end if;
        if resource.cleanup_claim_id is distinct from new.id then raise exception 'cleanup is no longer current'; end if;
    end if;
    if new.state in ('RESERVED','EXECUTING','UNKNOWN','CONFIRMED','SUPERSEDED') then
        if exists(select 1 from enterprise_ai_resource_reference r where r.environment_id=new.environment_id
            and r.resource_id=new.resource_id and r.incarnation=new.incarnation and r.state<>'RELEASED')
            then raise exception 'resource is still referenced'; end if;
        if not exists(select 1 from enterprise_ai_deployment_environment e join enterprise_ai_deployment_claim c on c.id=e.current_claim_id
            where e.id=new.environment_id and c.id=new.deployment_claim_id and c.fence=new.fence
                and c.operation_id=new.operation_id and c.state='LIVE' and c.lease_until>clock_timestamp()) then raise exception 'cleanup requires current environment lease'; end if;
    end if;
    if new.state in ('RESERVED','EXECUTING') and (new.reference_version<>resource.reference_version or new.catalog_version<>
        (select catalog_version from enterprise_ai_control_state where instance_id=1)) then raise exception 'stale cleanup reference or catalog version'; end if;
    return new;
end $$;
create trigger enterprise_ai_resource_cleanup_guard before insert or update or delete on enterprise_ai_resource_cleanup_claim
    for each row execute function enterprise_ai_resource_cleanup_guard();

create function enterprise_ai_deployment_resource_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained resource incarnation'; end if;
    if (new.environment_id,new.resource_id,new.incarnation,new.kind,new.created_at) is distinct from
       (old.environment_id,old.resource_id,old.incarnation,old.kind,old.created_at)
       or new.reference_version<old.reference_version or new.reference_version>old.reference_version+1
       or not (old.state=new.state or (old.state='PRESENT' and new.state='DELETING') or (old.state='DELETING' and new.state='DELETED'))
       then raise exception 'immutable resource incarnation or invalid transition'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_resource_guard before update or delete on enterprise_ai_deployment_resource
    for each row execute function enterprise_ai_deployment_resource_guard();
create function enterprise_ai_resource_cleanup_owner_guard() returns trigger language plpgsql as $$
declare resource enterprise_ai_deployment_resource;
begin
    select * into resource from enterprise_ai_deployment_resource where environment_id=new.environment_id and resource_id=new.resource_id and incarnation=new.incarnation;
    if resource.cleanup_claim_id is not null and not exists(select 1 from enterprise_ai_resource_cleanup_claim c where c.id=resource.cleanup_claim_id
        and c.environment_id=resource.environment_id and c.resource_id=resource.resource_id and c.incarnation=resource.incarnation
        and ((resource.state='PRESENT' and c.state='RESERVED') or (resource.state='DELETING' and c.state in ('EXECUTING','UNKNOWN'))
             or (resource.state='DELETED' and c.state='CONFIRMED'))) then raise exception 'resource cleanup owner does not match state'; end if;
    if resource.state<>'PRESENT' and resource.cleanup_claim_id is null then raise exception 'deletion requires its authoritative claim'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_resource_cleanup_owner_guard after insert or update on enterprise_ai_deployment_resource
    deferrable initially deferred for each row execute function enterprise_ai_resource_cleanup_owner_guard();
create constraint trigger enterprise_ai_cleanup_resource_owner_guard after insert or update on enterprise_ai_resource_cleanup_claim
    deferrable initially deferred for each row execute function enterprise_ai_resource_cleanup_owner_guard();

-- A live physical resource holds its fixed secret bindings even when its business owners have drained.
create function enterprise_ai_resource_secret_release_guard() returns trigger language plpgsql as $$
begin
    if new.state='RELEASED' and old.state<>'RELEASED' and exists(
        select 1 from enterprise_ai_resource_secret s join enterprise_ai_deployment_resource r
            on r.environment_id=s.environment_id and r.resource_id=s.resource_id and r.incarnation=s.incarnation
        where s.reference_kind=new.reference_kind and s.secret_owner_id=new.owner_id and s.provider_id=new.provider_id
            and s.credential_version=new.credential_version and r.state<>'DELETED')
        then raise exception 'physical resource still holds secret version'; end if;
    return new;
end $$;
create trigger enterprise_ai_resource_secret_release_guard before update on enterprise_ai_secret_reference
    for each row execute function enterprise_ai_resource_secret_release_guard();
