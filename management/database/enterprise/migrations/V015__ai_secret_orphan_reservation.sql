-- A material-only orphan must not consume/rebind a Provider's version slot.
-- Retain its own immutable stamp and fence the original command before physical destruction.
create table enterprise_ai_secret_orphan (
    secret_ref varchar(128) primary key,
    instance_id smallint not null references enterprise_instance(id) check (instance_id=1),
    volume_id uuid not null references enterprise_ai_secret_volume(volume_id),
    command_id varchar(64) not null unique,
    actor_id bigint not null check (actor_id>0),
    provider_id bigint not null check (provider_id>0),
    base_credential_version bigint check (base_credential_version>0),
    credential_version bigint not null check (credential_version>0),
    secret_fingerprint char(64) not null check (secret_fingerprint ~ '^[0-9a-f]{64}$'),
    fingerprint_key_id varchar(64) not null check (fingerprint_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    algorithm varchar(32) not null check (algorithm='HMAC_SHA256'),
    canonical_version varchar(32) not null check (canonical_version='SECRET_FIELDS_V1'),
    field_names jsonb not null check (enterprise_ai_secret_fields_valid(field_names)),
    material_created_at timestamptz not null,
    destruction_id uuid not null,
    metadata_present boolean not null,
    state varchar(16) not null default 'RESERVED' check (state in ('RESERVED','DESTROYED')),
    created_at timestamptz not null default now(),
    destroyed_at timestamptz,
    check (command_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
    check (secret_ref='sv1.'||instance_id||'.'||command_id),
    check ((state='RESERVED' and destroyed_at is null) or (state='DESTROYED' and destroyed_at is not null))
);
create function enterprise_ai_secret_orphan_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'secret orphan tombstones are retained'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(old)-array['state','destroyed_at'])<>(to_jsonb(new)-array['state','destroyed_at'])
            or old.state<>'RESERVED' or new.state<>'DESTROYED' then raise exception 'immutable secret orphan reservation'; end if;
        return new;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('ai-secret-orphan:'||new.command_id,0));
    perform 1 from enterprise_ai_secret_volume where instance_id=new.instance_id and volume_id=new.volume_id and state='OPEN' for share;
    if not found then raise exception 'orphan reservation requires the open registered volume'; end if;
    if exists(select 1 from enterprise_command_claim where command_id=new.command_id)
        or exists(select 1 from enterprise_command where command_id=new.command_id)
        or exists(select 1 from enterprise_ai_operation where origin_command_id=new.command_id or intent->>'secretRef'=new.secret_ref or intent->>'cleanupOf'=new.secret_ref)
        or exists(select 1 from enterprise_ai_provider where id=new.provider_id and current_credential_version=new.credential_version)
        or exists(select 1 from enterprise_ai_model_revision r where provider_id=new.provider_id and credential_version=new.credential_version
            and (retired_at is null or exists(select 1 from enterprise_ai_model m where m.id=r.model_id and m.active_revision=r.revision)))
        or exists(select 1 from enterprise_ai_secret_reference where provider_id=new.provider_id and credential_version=new.credential_version and state<>'RELEASED')
        or exists(select 1 from enterprise_ai_operation where intent->>'providerId'=new.provider_id::text
            and (intent->>'credentialVersion'=new.credential_version::text or (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and previous_revision=new.credential_version))
            and (state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED')))
        or exists(select 1 from enterprise_ai_secret_staging_claim s where s.provider_id=new.provider_id
            and (s.credential_version=new.credential_version or s.base_credential_version=new.credential_version) and s.operation_id is null
            and (exists(select 1 from enterprise_command_claim c where c.command_id=s.command_id) or exists(select 1 from enterprise_command c where c.command_id=s.command_id)))
        then raise exception 'orphan remains owned or referenced'; end if;
    if new.metadata_present is distinct from exists(select 1 from enterprise_ai_secret_staging_claim where secret_ref=new.secret_ref)
        or exists(select 1 from enterprise_ai_secret_staging_claim s join enterprise_ai_provider_secret_version v on v.secret_ref=s.secret_ref
            where (s.secret_ref=new.secret_ref or s.command_id=new.command_id) and
              (s.state<>'STAGED' or s.operation_id is not null or v.state<>'STAGED'
               or (s.instance_id,s.command_id,s.actor_id,s.provider_id,s.base_credential_version,s.credential_version,s.secret_ref,
                   s.secret_fingerprint,s.fingerprint_key_id,s.algorithm,s.canonical_version,s.field_names,s.created_at)
                  is distinct from (new.instance_id,new.command_id,new.actor_id,new.provider_id,new.base_credential_version,new.credential_version,new.secret_ref,
                   new.secret_fingerprint,new.fingerprint_key_id,new.algorithm,new.canonical_version,new.field_names,new.material_created_at)))
        then raise exception 'orphan stamp is not the original unaccepted staging'; end if;
    return new;
end $$;
create trigger enterprise_ai_secret_orphan_guard before insert or update or delete on enterprise_ai_secret_orphan
    for each row execute function enterprise_ai_secret_orphan_guard();

-- The advisory lock covers absence too: another PG writer cannot race a new claim with the reservation.
create function enterprise_ai_secret_orphan_command_guard() returns trigger language plpgsql as $$
declare command text; reference text; referenced_commands text[]; locked_command text;
begin
    if tg_table_name='enterprise_ai_provider_secret_version' then
        command:=new.origin_command_id; reference:=new.secret_ref;
        if new.state in ('DESTROYING','DESTROYED') then return new; end if;
    elsif tg_table_name='enterprise_ai_secret_staging_claim' then
        command:=new.command_id; reference:=new.secret_ref;
        if new.state in ('ORPHAN_RESERVED','DESTROYED') then return new; end if;
    elsif tg_table_name='enterprise_ai_operation' then
        command:=new.origin_command_id;
        referenced_commands:=array[substring(new.intent->>'secretRef' from 7),substring(new.intent->>'cleanupOf' from 7)];
    else command:=new.command_id;
    end if;
    for locked_command in select distinct value from unnest(array[command]||coalesce(referenced_commands,array[]::text[])) value where value is not null order by value loop
        perform pg_advisory_xact_lock(hashtextextended('ai-secret-orphan:'||locked_command,0));
    end loop;
    if exists(select 1 from enterprise_ai_secret_orphan where command_id=command or secret_ref=reference)
        then raise exception 'original secret command was reserved for orphan destruction'; end if;
    if tg_table_name='enterprise_ai_operation' then
        if exists(select 1 from enterprise_ai_secret_orphan where secret_ref=new.intent->>'secretRef' or secret_ref=new.intent->>'cleanupOf')
            then raise exception 'operation references a reserved secret orphan'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_secret_orphan_public_claim before insert or update on enterprise_command_claim
    for each row execute function enterprise_ai_secret_orphan_command_guard();
create trigger enterprise_ai_secret_orphan_receipt before insert or update on enterprise_command
    for each row execute function enterprise_ai_secret_orphan_command_guard();
create trigger enterprise_ai_secret_orphan_version before insert or update on enterprise_ai_provider_secret_version
    for each row execute function enterprise_ai_secret_orphan_command_guard();
create trigger enterprise_ai_secret_orphan_staging before insert or update on enterprise_ai_secret_staging_claim
    for each row execute function enterprise_ai_secret_orphan_command_guard();
create trigger enterprise_ai_secret_orphan_operation before insert or update on enterprise_ai_operation
    for each row execute function enterprise_ai_secret_orphan_command_guard();
