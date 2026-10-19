-- The database remembers the volume identity even if the physical mount is lost.
-- Maintenance never expires automatically; an interrupted restore stays closed to ordinary writers.
create table enterprise_ai_secret_volume (
    instance_id smallint primary key references enterprise_instance(id) check (instance_id=1),
    volume_id uuid not null unique,
    version bigint not null default 1 check (version>0),
    state varchar(16) not null check (state in ('OPEN','FROZEN')),
    maintenance_id uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((state='OPEN' and maintenance_id is null) or (state='FROZEN' and maintenance_id is not null))
);
create table enterprise_ai_secret_maintenance (
    id uuid primary key,
    volume_id uuid not null references enterprise_ai_secret_volume(volume_id),
    frozen_version bigint not null check (frozen_version>0),
    state varchar(16) not null default 'FROZEN' check (state in ('FROZEN','COMPLETED')),
    created_at timestamptz not null default now(),
    completed_at timestamptz,
    check ((state='FROZEN' and completed_at is null) or (state='COMPLETED' and completed_at is not null))
);
alter table enterprise_ai_secret_volume add foreign key(maintenance_id) references enterprise_ai_secret_maintenance(id) deferrable initially deferred;
create function enterprise_ai_secret_maintenance_history_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained secret maintenance history'; end if;
    if (new.id,new.volume_id,new.frozen_version,new.created_at) is distinct from (old.id,old.volume_id,old.frozen_version,old.created_at)
        or old.state<>'FROZEN' or new.state<>'COMPLETED' then raise exception 'immutable secret maintenance history'; end if;
    return new;
end $$;
create trigger enterprise_ai_secret_maintenance_history_guard before update or delete on enterprise_ai_secret_maintenance
    for each row execute function enterprise_ai_secret_maintenance_history_guard();
create function enterprise_ai_secret_maintenance_owner_guard() returns trigger language plpgsql as $$
begin
    if new.state='FROZEN' and not exists(select 1 from enterprise_ai_secret_maintenance m where m.id=new.maintenance_id
        and m.volume_id=new.volume_id and m.frozen_version=new.version and m.state='FROZEN')
        then raise exception 'maintenance requires its immutable matching owner'; end if;
    if tg_op='UPDATE' and old.state='FROZEN' and new.state='OPEN' and not exists(
        select 1 from enterprise_ai_secret_maintenance m where m.id=old.maintenance_id and m.volume_id=old.volume_id
            and m.frozen_version=old.version and m.state='COMPLETED')
        then raise exception 'opening requires completed maintenance evidence'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_secret_maintenance_owner_guard after insert or update on enterprise_ai_secret_volume
    deferrable initially deferred for each row execute function enterprise_ai_secret_maintenance_owner_guard();
create function enterprise_ai_secret_maintenance_state_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_secret_volume v where v.volume_id=new.volume_id and
        ((new.state='FROZEN' and v.state='FROZEN' and v.maintenance_id=new.id and v.version=new.frozen_version)
         or (new.state='COMPLETED' and v.state='OPEN' and v.version=new.frozen_version+1)))
        then raise exception 'maintenance history requires the matching volume transition'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_secret_maintenance_state_guard after insert or update on enterprise_ai_secret_maintenance
    deferrable initially deferred for each row execute function enterprise_ai_secret_maintenance_state_guard();
create function enterprise_ai_secret_volume_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'retained secret volume authority'; end if;
    if (new.instance_id,new.volume_id,new.created_at) is distinct from (old.instance_id,old.volume_id,old.created_at)
        or new.version<>old.version+1 then raise exception 'immutable secret volume identity'; end if;
    return new;
end $$;
create trigger enterprise_ai_secret_volume_guard before update or delete on enterprise_ai_secret_volume
    for each row execute function enterprise_ai_secret_volume_guard();
create function enterprise_ai_secret_maintenance_guard() returns trigger language plpgsql as $$
declare frozen boolean;
begin
    select state='FROZEN' into frozen from enterprise_ai_secret_volume where instance_id=1 for share;
    if frozen then raise exception 'secret volume maintenance blocks new references and secret metadata changes'; end if;
    if tg_op='DELETE' then return old; end if;
    return new;
end $$;
create trigger enterprise_ai_secret_version_maintenance before insert or update or delete on enterprise_ai_provider_secret_version
    for each row execute function enterprise_ai_secret_maintenance_guard();
create trigger enterprise_ai_secret_claim_maintenance before insert or update or delete on enterprise_ai_secret_staging_claim
    for each row execute function enterprise_ai_secret_maintenance_guard();
create trigger enterprise_ai_secret_runtime_maintenance before insert or update or delete on enterprise_ai_secret_reference
    for each row execute function enterprise_ai_secret_maintenance_guard();
create trigger enterprise_ai_secret_mapping_maintenance before insert on enterprise_ai_model_revision
    for each row when (new.credential_version is not null) execute function enterprise_ai_secret_maintenance_guard();
create trigger enterprise_ai_secret_provider_maintenance before update on enterprise_ai_provider
    for each row when (old.current_credential_version is distinct from new.current_credential_version)
    execute function enterprise_ai_secret_maintenance_guard();
create trigger enterprise_ai_secret_operation_maintenance before insert on enterprise_ai_operation
    for each row when (new.kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE')) execute function enterprise_ai_secret_maintenance_guard();
