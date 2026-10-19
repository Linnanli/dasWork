-- A registered artifact is a fact. Only this fenced desired pointer authorizes current coordination.
create table enterprise_ai_deployment_desired (
    environment_id varchar(64) primary key,
    release_id uuid not null,
    deployment_claim_id uuid not null,
    fence bigint not null,
    version bigint not null default 1 check (version>0),
    updated_at timestamptz not null default clock_timestamp(),
    foreign key(environment_id,release_id) references enterprise_ai_deployment_release(environment_id,id),
    foreign key(environment_id,deployment_claim_id,fence) references enterprise_ai_deployment_claim(environment_id,id,fence)
);
create table enterprise_ai_deployment_service_claim (
    claim_id uuid primary key references enterprise_ai_deployment_claim(id),
    identity_id varchar(64) not null references enterprise_ai_deployment_service_identity(id),
    created_at timestamptz not null default now()
);
create trigger enterprise_ai_deployment_service_claim_immutable before update or delete on enterprise_ai_deployment_service_claim
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_deployment_desired_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained desired deployment'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
    perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
    if (tg_op='UPDATE' and (new.environment_id<>old.environment_id or new.release_id=old.release_id or new.version<>old.version+1))
        or not exists(select 1 from enterprise_ai_deployment_claim c
            join enterprise_ai_deployment_environment e on e.id=c.environment_id and e.current_claim_id=c.id and e.fence=c.fence
            join enterprise_ai_deployment_release r on r.id=new.release_id and r.environment_id=e.id and r.operation_id=c.operation_id and r.step_id=c.step_id
            where c.id=new.deployment_claim_id and c.fence=new.fence and c.state='LIVE' and c.lease_until>clock_timestamp() and r.state='REGISTERED') then
        raise exception 'desired deployment requires current fixed release and fence'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_desired_guard before insert or update or delete on enterprise_ai_deployment_desired
    for each row execute function enterprise_ai_deployment_desired_guard();
create function enterprise_ai_serving_member_desired_guard() returns trigger language plpgsql as $$
begin
    if old.state='QUARANTINED' and new.state='SERVING' then
        perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
        perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
        if not exists(select 1 from enterprise_ai_deployment_desired d where d.environment_id=new.environment_id and d.release_id=new.release_id) then
            raise exception 'superseded deployment cannot advance receiving membership'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_serving_member_desired_guard before update on enterprise_ai_serving_member
    for each row execute function enterprise_ai_serving_member_desired_guard();
