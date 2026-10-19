-- T08: fixed replica plans, incarnation-bound attestations and monotonically versioned receiving sets.
-- This migration does not enable a model or claim that a real LiteLLM process has been loaded.
alter table enterprise_ai_deployment_environment add column serving_members integer not null default 1
    check (serving_members between 1 and max_members);
create or replace function enterprise_ai_deployment_environment_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained deployment environment'; end if;
    if (to_jsonb(new)-array['fence','current_claim_id'])<>(to_jsonb(old)-array['fence','current_claim_id'])
        or new.fence<old.fence or new.fence>old.fence+1 then raise exception 'immutable environment or nonmonotonic fence'; end if;
    return new;
end $$;

create table enterprise_ai_serving_set (
    environment_id varchar(64) primary key references enterprise_ai_deployment_environment(id),
    epoch bigint not null default 1 check (epoch>0),
    proxy_incarnation uuid not null,
    proxy_key_id varchar(64) not null check (proxy_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    proxy_key_fingerprint char(64) not null check (proxy_key_fingerprint ~ '^[0-9a-f]{64}$'),
    latest_observation_id uuid,
    created_at timestamptz not null default now()
);
create table enterprise_ai_deployment_observation (
    event_id uuid primary key,
    environment_id varchar(64) not null,
    release_id uuid not null,
    source_kind varchar(8) not null check (source_kind in ('NODE','PROXY')),
    node_id varchar(64),
    incarnation uuid not null,
    key_id varchar(64) not null,
    key_fingerprint char(64) not null check (key_fingerprint ~ '^[0-9a-f]{64}$'),
    step_id uuid not null,
    worker_id varchar(64) not null,
    fence bigint not null check (fence>0),
    serving_set_epoch bigint not null check (serving_set_epoch>0),
    observed_at timestamptz not null,
    expires_at timestamptz not null,
    payload jsonb not null check (jsonb_typeof(payload)='object'),
    signature varchar(128) not null,
    content_digest char(64) not null check (content_digest ~ '^[0-9a-f]{64}$'),
    applied boolean not null,
    qualified boolean not null,
    reason varchar(64) not null check (reason ~ '^[A-Z_]{1,64}$'),
    received_at timestamptz not null default clock_timestamp(),
    foreign key(environment_id,release_id) references enterprise_ai_deployment_release(environment_id,id),
    check ((source_kind='NODE' and node_id ~ '^[A-Za-z0-9._-]{1,64}$') or (source_kind='PROXY' and node_id is null)),
    check (expires_at>observed_at and expires_at<=observed_at+interval '120 seconds'),
    check (not qualified or applied)
);
create index enterprise_ai_observation_release on enterprise_ai_deployment_observation(environment_id,release_id,received_at);
create trigger enterprise_ai_deployment_observation_immutable before update or delete on enterprise_ai_deployment_observation
    for each row execute function enterprise_ai_reject_snapshot_mutation();
alter table enterprise_ai_serving_set add foreign key(latest_observation_id) references enterprise_ai_deployment_observation(event_id);

create table enterprise_ai_serving_member (
    environment_id varchar(64) not null,
    node_id varchar(64) not null check (node_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    incarnation uuid not null,
    resource_id varchar(128) not null,
    release_id uuid not null,
    key_id varchar(64) not null check (key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    key_fingerprint char(64) not null check (key_fingerprint ~ '^[0-9a-f]{64}$'),
    state varchar(16) not null default 'QUARANTINED' check (state in ('QUARANTINED','SERVING','DRAINING','REMOVED')),
    latest_observation_id uuid references enterprise_ai_deployment_observation(event_id),
    created_at timestamptz not null default now(),
    primary key(environment_id,node_id,incarnation),
    foreign key(environment_id) references enterprise_ai_serving_set(environment_id),
    foreign key(environment_id,release_id) references enterprise_ai_deployment_release(environment_id,id),
    foreign key(environment_id,resource_id,incarnation) references enterprise_ai_deployment_resource(environment_id,resource_id,incarnation),
    check (resource_id='process:'||node_id)
);
create index enterprise_ai_serving_receiving_node on enterprise_ai_serving_member(environment_id,node_id) where state='SERVING';
create table enterprise_ai_deployment_target_plan (
    release_id uuid primary key references enterprise_ai_deployment_release(id),
    targets jsonb not null check (jsonb_typeof(targets)='array' and jsonb_array_length(targets)>0),
    target_digest char(64) not null check (target_digest ~ '^[0-9a-f]{64}$'),
    created_at timestamptz not null default now()
);
create trigger enterprise_ai_deployment_target_plan_immutable before update or delete on enterprise_ai_deployment_target_plan
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_deployment_target_plan_guard() returns trigger language plpgsql as $$
declare environment varchar(64); expected integer;
begin
    select r.environment_id,e.serving_members into environment,expected from enterprise_ai_deployment_release r
        join enterprise_ai_deployment_environment e on e.id=r.environment_id where r.id=new.release_id and r.state='REGISTERED';
    perform id from enterprise_ai_deployment_environment where id=environment for update;
    if environment is null or jsonb_array_length(new.targets)<>expected
        or (select count(distinct t->>'nodeId') from jsonb_array_elements(new.targets) t)<>expected
        or exists(select 1 from jsonb_array_elements(new.targets) t where not exists(select 1 from enterprise_ai_serving_member m
            where m.environment_id=environment and m.release_id=new.release_id and m.node_id=t->>'nodeId'
                and m.incarnation=(t->>'incarnation')::uuid and m.key_id=t->>'keyId' and m.state='QUARANTINED')) then
        raise exception 'complete fixed replica plan requires every registered quarantined member'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_target_plan_guard before insert on enterprise_ai_deployment_target_plan
    for each row execute function enterprise_ai_deployment_target_plan_guard();

create function enterprise_ai_serving_set_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained serving set'; end if;
    if new.environment_id<>old.environment_id or new.created_at<>old.created_at or new.epoch<old.epoch or new.epoch>old.epoch+1
        or ((new.proxy_incarnation,new.proxy_key_id,new.proxy_key_fingerprint) is distinct from (old.proxy_incarnation,old.proxy_key_id,old.proxy_key_fingerprint)
            and (new.epoch<>old.epoch+1 or new.latest_observation_id is not null)) then raise exception 'invalid serving epoch'; end if;
    if new.latest_observation_id is not null and new.latest_observation_id is distinct from old.latest_observation_id
        and not exists(select 1 from enterprise_ai_deployment_observation o where o.event_id=new.latest_observation_id
            and o.applied and o.source_kind='PROXY' and o.environment_id=new.environment_id
            and o.incarnation=new.proxy_incarnation and o.key_id=new.proxy_key_id and o.key_fingerprint=new.proxy_key_fingerprint and o.serving_set_epoch=new.epoch) then
        raise exception 'proxy evidence does not belong to current receiving set'; end if;
    return new;
end $$;
create trigger enterprise_ai_serving_set_guard before update or delete on enterprise_ai_serving_set
    for each row execute function enterprise_ai_serving_set_guard();

create function enterprise_ai_serving_member_guard() returns trigger language plpgsql as $$
declare capacity integer; expected integer; current_epoch bigint;
begin
    if tg_op='DELETE' then raise exception 'retained member incarnation'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
    select max_members,serving_members into capacity,expected from enterprise_ai_deployment_environment where id=new.environment_id for update;
    select epoch into current_epoch from enterprise_ai_serving_set where environment_id=new.environment_id for update;
    if tg_op='INSERT' then
        if new.state<>'QUARANTINED' or new.latest_observation_id is not null
            or (select count(*) from enterprise_ai_serving_member where environment_id=new.environment_id and state<>'REMOVED')>=capacity
            or not exists(select 1 from enterprise_ai_deployment_release where id=new.release_id and environment_id=new.environment_id and state='REGISTERED')
            or not exists(select 1 from enterprise_ai_deployment_resource r where r.environment_id=new.environment_id
                and r.resource_id=new.resource_id and r.incarnation=new.incarnation and r.kind='PROCESS' and r.state='PRESENT') then
            raise exception 'member admission requires isolated capacity and a registered process'; end if;
    else
        if (to_jsonb(new)-array['state','latest_observation_id'])<>(to_jsonb(old)-array['state','latest_observation_id']) or old.state='REMOVED'
            or (new.state<>old.state and not ((old.state='QUARANTINED' and new.state in ('SERVING','DRAINING'))
                or (old.state='SERVING' and new.state='DRAINING') or (old.state='DRAINING' and new.state='REMOVED'))) then
            raise exception 'immutable member identity or invalid state transition'; end if;
        if new.state='REMOVED' and not exists(select 1 from enterprise_ai_deployment_resource r where r.environment_id=new.environment_id
            and r.resource_id=new.resource_id and r.incarnation=new.incarnation and r.state='DELETED') then
            raise exception 'member absence has not been confirmed'; end if;
    end if;
    if new.latest_observation_id is not null and (tg_op='INSERT' or new.latest_observation_id is distinct from old.latest_observation_id)
        and not exists(select 1 from enterprise_ai_deployment_observation o where o.event_id=new.latest_observation_id
            and o.applied and o.source_kind='NODE' and o.environment_id=new.environment_id and o.release_id=new.release_id
            and o.node_id=new.node_id and o.incarnation=new.incarnation and o.key_id=new.key_id and o.key_fingerprint=new.key_fingerprint and o.serving_set_epoch=current_epoch) then
        raise exception 'node evidence does not belong to current member'; end if;
    if tg_op='UPDATE' and old.state='QUARANTINED' and new.state='SERVING' then
        if not exists(select 1 from enterprise_ai_deployment_target_plan p where p.release_id=new.release_id
            and jsonb_array_length(p.targets)=expected and not exists(
                select 1 from jsonb_array_elements(p.targets) t where not exists(
                    select 1 from enterprise_ai_serving_member m join enterprise_ai_deployment_observation o on o.event_id=m.latest_observation_id
                    join enterprise_ai_deployment_environment e on e.id=m.environment_id
                    join enterprise_ai_deployment_claim c on c.id=e.current_claim_id and c.fence=o.fence and c.operation_id=(select operation_id from enterprise_ai_deployment_release where id=new.release_id)
                    join enterprise_ai_operation a on a.id=c.operation_id and not a.cancel_requested and a.state not in ('SUCCEEDED','FAILED','CANCELLED')
                    where m.environment_id=new.environment_id and m.release_id=new.release_id and m.node_id=t->>'nodeId'
                        and m.incarnation=(t->>'incarnation')::uuid and m.key_id=t->>'keyId' and m.state in ('QUARANTINED','SERVING')
                        and o.applied and o.qualified and o.key_fingerprint=m.key_fingerprint and o.serving_set_epoch=current_epoch and o.expires_at>clock_timestamp()
                        and c.state='LIVE' and c.lease_until>clock_timestamp() and c.worker_id=o.worker_id and c.step_id=o.step_id))) then
            raise exception 'every fixed target requires current authenticated ready evidence'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_serving_member_guard before insert or update or delete on enterprise_ai_serving_member
    for each row execute function enterprise_ai_serving_member_guard();

-- Bump once per statement, including raw SQL changes; latest-observation updates do not change membership.
create function enterprise_ai_serving_insert_epoch() returns trigger language plpgsql as $$
begin
    update enterprise_ai_serving_set set epoch=epoch+1,latest_observation_id=null where environment_id in (select environment_id from inserted_members);
    return null;
end $$;
create trigger enterprise_ai_serving_insert_epoch after insert on enterprise_ai_serving_member referencing new table as inserted_members
    for each statement execute function enterprise_ai_serving_insert_epoch();
create function enterprise_ai_serving_update_epoch() returns trigger language plpgsql as $$
begin
    update enterprise_ai_serving_set set epoch=epoch+1,latest_observation_id=null where environment_id in (
        select n.environment_id from changed_members n join prior_members o using(environment_id,node_id,incarnation) where n.state<>o.state);
    return null;
end $$;
create trigger enterprise_ai_serving_update_epoch after update on enterprise_ai_serving_member
    referencing new table as changed_members old table as prior_members for each statement execute function enterprise_ai_serving_update_epoch();

-- Quarantined/receiving processes cannot lose their owner or enter deletion through bare SQL.
create function enterprise_ai_serving_resource_owner_guard() returns trigger language plpgsql as $$
begin
    if exists(select 1 from enterprise_ai_serving_member where environment_id=new.environment_id and state='SERVING'
        group by node_id having count(*)>1) then raise exception 'only one receiving incarnation per node'; end if;
    if exists(select 1 from enterprise_ai_serving_member m join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
        where m.environment_id=new.environment_id and m.state in ('QUARANTINED','SERVING') and
            (r.state<>'PRESENT' or not exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=m.environment_id
                and f.resource_id=m.resource_id and f.incarnation=m.incarnation and f.owner_type='CANDIDATE'
                and f.owner_id='member:'||m.incarnation and f.state<>'RELEASED'))) then
        raise exception 'receiving or quarantined member must retain physical resource ownership'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_serving_member_owner after insert or update on enterprise_ai_serving_member
    deferrable initially deferred for each row execute function enterprise_ai_serving_resource_owner_guard();
create constraint trigger enterprise_ai_serving_reference_owner after insert or update on enterprise_ai_resource_reference
    deferrable initially deferred for each row execute function enterprise_ai_serving_resource_owner_guard();
create constraint trigger enterprise_ai_serving_resource_owner after update on enterprise_ai_deployment_resource
    deferrable initially deferred for each row execute function enterprise_ai_serving_resource_owner_guard();

create table enterprise_ai_serving_set_history (
    environment_id varchar(64) not null references enterprise_ai_serving_set(environment_id),
    epoch bigint not null,
    proxy_incarnation uuid not null,
    proxy_key_id varchar(64) not null,
    proxy_key_fingerprint char(64) not null,
    members jsonb not null check (jsonb_typeof(members)='array'),
    created_at timestamptz not null default clock_timestamp(),
    primary key(environment_id,epoch)
);
create trigger enterprise_ai_serving_set_history_immutable before update or delete on enterprise_ai_serving_set_history
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_serving_set_history() returns trigger language plpgsql as $$
begin
    if tg_op='INSERT' or new.epoch<>old.epoch then
        insert into enterprise_ai_serving_set_history(environment_id,epoch,proxy_incarnation,proxy_key_id,proxy_key_fingerprint,members)
        select new.environment_id,new.epoch,new.proxy_incarnation,new.proxy_key_id,new.proxy_key_fingerprint,
            coalesce(jsonb_agg(jsonb_build_object('nodeId',m.node_id,'incarnation',m.incarnation,'releaseId',m.release_id,
                'keyId',m.key_id,'keyFingerprint',m.key_fingerprint,'state',m.state) order by m.node_id,m.incarnation) filter(where m.node_id is not null),'[]'::jsonb)
            from enterprise_ai_serving_member m where m.environment_id=new.environment_id;
    end if;
    return null;
end $$;
create trigger enterprise_ai_serving_set_history after insert or update on enterprise_ai_serving_set
    for each row execute function enterprise_ai_serving_set_history();
