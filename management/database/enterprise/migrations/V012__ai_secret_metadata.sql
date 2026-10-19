-- T06: references and immutable verification metadata only. Secret values live on the independent encrypted volume.
create function enterprise_ai_secret_fields_valid(value jsonb) returns boolean language sql immutable as $$
    select jsonb_typeof(value)='array' and jsonb_array_length(value)<=32
       and not exists(select 1 from jsonb_array_elements(value) item where jsonb_typeof(item)<>'string'
           or (item#>>'{}') !~ '^[A-Za-z][A-Za-z0-9_]{0,63}$')
       and value=coalesce((select jsonb_agg(name order by name) from (select distinct item#>>'{}' name from jsonb_array_elements(value) item) names),'[]'::jsonb)
$$;
create table enterprise_ai_provider_secret_version (
    provider_id bigint not null references enterprise_ai_provider(id),
    secret_version bigint not null check (secret_version>0),
    secret_ref varchar(128) not null unique check (secret_ref ~ '^sv1\.[1-9][0-9]{0,18}\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
    origin_command_id varchar(64) not null,
    instance_id smallint not null default 1 references enterprise_instance(id),
    field_names jsonb not null check (enterprise_ai_secret_fields_valid(field_names)),
    state varchar(16) not null default 'STAGED' check (state in ('STAGED','AVAILABLE','DESTROYING','DESTROYED')),
    destruction_id uuid,
    created_at timestamptz not null,
    updated_at timestamptz not null default now(),
    destroyed_at timestamptz,
    primary key (provider_id,secret_version),
    unique (provider_id,secret_version,secret_ref,field_names),
    check ((state in ('STAGED','AVAILABLE') and destruction_id is null and destroyed_at is null)
        or (state='DESTROYING' and destruction_id is not null and destroyed_at is null)
        or (state='DESTROYED' and destruction_id is not null and destroyed_at is not null))
);
create table enterprise_ai_secret_staging_claim (
    instance_id smallint not null references enterprise_instance(id),
    command_id varchar(64) not null check (command_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
    actor_id bigint not null check (actor_id>0),
    provider_id bigint not null,
    base_credential_version bigint check (base_credential_version>0),
    credential_version bigint not null check (credential_version>0),
    secret_ref varchar(128) not null unique,
    secret_fingerprint char(64) not null check (secret_fingerprint ~ '^[0-9a-f]{64}$'),
    fingerprint_key_id varchar(64) not null check (fingerprint_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    algorithm varchar(32) not null check (algorithm='HMAC_SHA256'),
    canonical_version varchar(32) not null check (canonical_version='SECRET_FIELDS_V1'),
    field_names jsonb not null check (enterprise_ai_secret_fields_valid(field_names)),
    state varchar(20) not null default 'STAGED' check (state in ('STAGED','BOUND','ORPHAN_RESERVED','DESTROYED')),
    operation_id uuid references enterprise_ai_operation(id) deferrable initially deferred,
    destruction_id uuid,
    created_at timestamptz not null,
    updated_at timestamptz not null default now(),
    destroyed_at timestamptz,
    primary key (instance_id,command_id),
    unique (instance_id,command_id,provider_id,credential_version,secret_ref),
    foreign key (provider_id,credential_version,secret_ref,field_names) references enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,field_names) deferrable initially deferred,
    foreign key (provider_id,base_credential_version) references enterprise_ai_provider_secret_version(provider_id,secret_version) deferrable initially deferred,
    check (secret_ref='sv1.'||instance_id||'.'||command_id),
    check ((state='STAGED' and operation_id is null and destruction_id is null and destroyed_at is null)
        or (state='BOUND' and operation_id is not null and destruction_id is null and destroyed_at is null)
        or (state='ORPHAN_RESERVED' and destruction_id is not null and destroyed_at is null)
        or (state='DESTROYED' and destruction_id is not null and destroyed_at is not null))
);
alter table enterprise_ai_provider_secret_version add constraint enterprise_ai_secret_origin
    foreign key (instance_id,origin_command_id,provider_id,secret_version,secret_ref)
    references enterprise_ai_secret_staging_claim(instance_id,command_id,provider_id,credential_version,secret_ref) deferrable initially deferred;
alter table enterprise_ai_provider add constraint enterprise_ai_provider_credential_pointer
    foreign key (id,current_credential_version) references enterprise_ai_provider_secret_version(provider_id,secret_version) deferrable initially deferred;
alter table enterprise_ai_model_revision add constraint enterprise_ai_revision_credential
    foreign key (provider_id,credential_version) references enterprise_ai_provider_secret_version(provider_id,secret_version);
create index enterprise_ai_secret_claim_state on enterprise_ai_secret_staging_claim(state,created_at,command_id);

-- Runtime owners register a fixed version before any material consumption and release it only after authoritative cleanup.
create table enterprise_ai_secret_reference (
    reference_kind varchar(16) not null check (reference_kind in ('CHECK','DEPLOYMENT','TASK')),
    owner_id varchar(128) not null check (length(owner_id)>0),
    provider_id bigint not null,
    credential_version bigint not null,
    state varchar(16) not null default 'LIVE' check (state in ('LIVE','UNKNOWN','RELEASED')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (reference_kind,owner_id,provider_id,credential_version),
    foreign key (provider_id,credential_version) references enterprise_ai_provider_secret_version(provider_id,secret_version)
);
create index enterprise_ai_secret_reference_version on enterprise_ai_secret_reference(provider_id,credential_version,state);

create function enterprise_ai_secret_metadata_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'secret metadata and tombstones are retained'; end if;
    if tg_table_name='enterprise_ai_provider_secret_version' then
        if (to_jsonb(old)-array['state','destruction_id','destroyed_at','updated_at'])<>(to_jsonb(new)-array['state','destruction_id','destroyed_at','updated_at'])
            or (old.destruction_id is not null and new.destruction_id is distinct from old.destruction_id)
            or (old.destroyed_at is not null and new.destroyed_at is distinct from old.destroyed_at)
            or not ((old.state=new.state) or (old.state='STAGED' and new.state in ('AVAILABLE','DESTROYING'))
                or (old.state='AVAILABLE' and new.state='DESTROYING') or (old.state='DESTROYING' and new.state='DESTROYED')) then
            raise exception 'immutable secret version or invalid transition';
        end if;
        if old.state<>new.state and new.state='DESTROYING' then
            if exists(select 1 from enterprise_ai_model_revision r where r.provider_id=new.provider_id and r.credential_version=new.secret_version
                  and (r.retired_at is null or exists(select 1 from enterprise_ai_model m where m.id=r.model_id and m.active_revision=r.revision)))
                or exists(select 1 from enterprise_ai_secret_reference r where r.provider_id=new.provider_id and r.credential_version=new.secret_version and r.state<>'RELEASED')
                or exists(select 1 from enterprise_ai_secret_staging_claim s where s.provider_id=new.provider_id and (s.credential_version=new.secret_version or s.base_credential_version=new.secret_version) and s.operation_id is null
                  and (exists(select 1 from enterprise_command_claim c where c.command_id=s.command_id) or exists(select 1 from enterprise_command c where c.command_id=s.command_id)))
                or exists(select 1 from enterprise_ai_operation o where o.id<>new.destruction_id and o.intent->>'providerId'=new.provider_id::text
                  and (o.intent->>'credentialVersion'=new.secret_version::text or (o.kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and o.previous_revision=new.secret_version))
                  and (o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or o.cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))) then
                raise exception 'secret version remains referenced';
            end if;
        end if;
    else
        if (to_jsonb(old)-array['state','operation_id','destruction_id','destroyed_at','updated_at'])<>(to_jsonb(new)-array['state','operation_id','destruction_id','destroyed_at','updated_at'])
            or (old.operation_id is not null and new.operation_id is distinct from old.operation_id)
            or (old.destruction_id is not null and new.destruction_id is distinct from old.destruction_id)
            or (old.destroyed_at is not null and new.destroyed_at is distinct from old.destroyed_at)
            or not ((old.state=new.state) or (old.state='STAGED' and new.state in ('BOUND','ORPHAN_RESERVED'))
                or (old.state='BOUND' and new.state='ORPHAN_RESERVED') or (old.state='ORPHAN_RESERVED' and new.state='DESTROYED')) then
            raise exception 'immutable secret staging claim or invalid transition';
        end if;
    end if;
    return new;
end;
$$;
create trigger enterprise_ai_secret_version_guard before update or delete on enterprise_ai_provider_secret_version
    for each row execute function enterprise_ai_secret_metadata_guard();
create trigger enterprise_ai_secret_claim_guard before update or delete on enterprise_ai_secret_staging_claim
    for each row execute function enterprise_ai_secret_metadata_guard();

create function enterprise_ai_secret_new_reference_guard() returns trigger language plpgsql as $$
declare provider bigint; credential bigint; secret_state text; fields jsonb;
begin
    if tg_op='DELETE' then raise exception 'runtime secret reference evidence is retained'; end if;
    if tg_table_name='enterprise_ai_provider' then
        if new.current_credential_version is null or (tg_op='UPDATE' and new.current_credential_version is not distinct from old.current_credential_version) then return new; end if;
        provider:=new.id; credential:=new.current_credential_version;
    elsif tg_table_name='enterprise_ai_model_revision' then
        if new.credential_version is null then return new; end if;
        provider:=new.provider_id; credential:=new.credential_version;
    else
        if tg_op='UPDATE' and (new.provider_id<>old.provider_id or new.credential_version<>old.credential_version or new.reference_kind<>old.reference_kind or new.owner_id<>old.owner_id
            or old.state='RELEASED' and new.state<>'RELEASED') then raise exception 'immutable runtime secret reference'; end if;
        if new.state='RELEASED' then return new; end if;
        provider:=new.provider_id; credential:=new.credential_version;
    end if;
    -- This lock serializes new references with the destruction reservation, even for another PG writer.
    select state,field_names into secret_state,fields from enterprise_ai_provider_secret_version where provider_id=provider and secret_version=credential for update;
    if secret_state is distinct from 'AVAILABLE' or (tg_table_name<>'enterprise_ai_provider' and not fields ? 'apiKey') then
        raise exception 'secret version is not available for new references';
    end if;
    return new;
end;
$$;
create trigger enterprise_ai_provider_new_credential before insert or update on enterprise_ai_provider
    for each row execute function enterprise_ai_secret_new_reference_guard();
create trigger enterprise_ai_mapping_new_credential before insert on enterprise_ai_model_revision
    for each row execute function enterprise_ai_secret_new_reference_guard();
create trigger enterprise_ai_runtime_secret_reference before insert or update or delete on enterprise_ai_secret_reference
    for each row execute function enterprise_ai_secret_new_reference_guard();
