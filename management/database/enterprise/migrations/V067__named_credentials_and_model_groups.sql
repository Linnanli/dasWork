-- The native proxy remains the only owner of credential values. This table grants business scope
-- to a stable name and fences binding changes while an upstream mutation is unresolved.
create table enterprise_ai_named_credential (
    name text primary key,
    provider_type text not null,
    endpoint text not null,
    display_name text,
    row_version bigint not null default 1 check(row_version>0),
    generation bigint not null default 1 check(generation>0),
    command_id varchar(64) not null references enterprise_command(command_id) deferrable initially deferred,
    state text not null check(state in ('SENDING','READY','UNKNOWN','REJECTED','DELETED')),
    error_code text,
    saved_at timestamptz,
    created_at timestamptz not null default now()
);
alter table enterprise_ai_native_model_mapping add column provider_type text;
alter table enterprise_ai_native_model_mapping drop constraint enterprise_ai_native_mapping_source_kind;
alter table enterprise_ai_native_model_mapping add constraint enterprise_ai_native_mapping_source_kind check (
    (provider_type is null and native_credential_name is null and credential_version is not null and credential_operation_id is not null)
    or (provider_type is null and native_credential_name ~ ('^dw-provider-' || provider_id || '-(managed|c[1-9][0-9]*)$')
        and native_credential_name is not null and credential_version is null and credential_operation_id is null)
    or (provider_type is not null and credential_version is null and credential_operation_id is null)
);

-- For the new form, its endpoint and supplier are checked against the same committed connection revision.
-- The previous trigger continues enforcing legacy rows and historical operation-bound writes.
alter function enterprise_ai_native_model_mapping_guard() rename to enterprise_ai_legacy_model_mapping_guard;
alter function enterprise_ai_manual_credential_binding_guard() rename to enterprise_ai_legacy_credential_binding_guard;
alter function enterprise_ai_native_model_mapping_receipt_guard() rename to enterprise_ai_legacy_model_mapping_receipt_guard;

create function enterprise_ai_catalog_binding_guard() returns trigger language plpgsql as $$
declare connection bigint;
declare supplier text;
declare credential text;
declare target_revision bigint;
declare model bigint;
declare target_endpoint text;
begin
    model:=new.model_id;
    if tg_table_name='enterprise_ai_native_model_mapping' then
        connection:=new.provider_id; supplier:=new.provider_type; credential:=new.native_credential_name;
        target_revision:=new.model_revision;
        perform enterprise_ai_revision_require_available(model,target_revision);
    else
        target_revision:=new.mapping_revision;
        select m.provider_id,m.provider_type,m.native_credential_name into connection,supplier,credential
        from enterprise_ai_native_model_mapping m where (m.model_id,m.model_revision)=(model,target_revision);
        if credential is distinct from new.specification#>>'{credential,name}' then
            raise exception 'native specification must use the committed credential binding';
        end if;
    end if;
    select c.endpoint into target_endpoint
    from enterprise_ai_model_revision r join enterprise_ai_provider p on p.id=r.provider_id
    join enterprise_ai_provider_config_revision c on (c.provider_id,c.revision)=(r.provider_id,r.provider_config_version)
    where (r.model_id,r.revision)=(model,target_revision) and p.id=connection
        and p.state<>'ARCHIVED' and p.current_config_version=r.provider_config_version
    for update of p;
    if target_endpoint is null then raise exception 'native binding requires current business connection'; end if;
    if tg_table_name='enterprise_ai_native_model_configuration' then
        if supplier is distinct from new.specification->>'providerType'
            or target_endpoint is distinct from new.specification->>'apiBase'
            or (credential is not null and connection::text is distinct from new.specification#>>'{credential,providerId}') then
            raise exception 'native specification must use the committed provider scope';
        end if;
    end if;
    if credential is not null then
        perform 1 from enterprise_ai_named_credential n
        where n.name=credential and n.provider_type=supplier and n.endpoint=target_endpoint and n.state='READY'
        for update;
        if not found then raise exception 'native binding requires available scoped credential'; end if;
    end if;
    return new;
end $$;

drop trigger enterprise_ai_native_model_mapping_guard on enterprise_ai_native_model_mapping;
create trigger enterprise_ai_native_model_mapping_guard before insert on enterprise_ai_native_model_mapping
    for each row when (new.provider_type is null) execute function enterprise_ai_legacy_model_mapping_guard();
create trigger enterprise_ai_catalog_model_mapping_guard before insert on enterprise_ai_native_model_mapping
    for each row when (new.provider_type is not null) execute function enterprise_ai_catalog_binding_guard();

drop trigger enterprise_ai_manual_credential_binding_guard on enterprise_ai_native_model_mapping;
create trigger enterprise_ai_manual_credential_binding_guard before insert on enterprise_ai_native_model_mapping
    for each row when (new.provider_type is null) execute function enterprise_ai_legacy_credential_binding_guard();
drop trigger enterprise_ai_manual_credential_configuration_guard on enterprise_ai_native_model_configuration;
create trigger enterprise_ai_manual_credential_configuration_guard before insert on enterprise_ai_native_model_configuration
    for each row when (new.specification->>'providerType' is null) execute function enterprise_ai_legacy_credential_binding_guard();
create trigger enterprise_ai_catalog_configuration_guard before insert on enterprise_ai_native_model_configuration
    for each row when (new.specification->>'providerType' is not null) execute function enterprise_ai_catalog_binding_guard();

create function enterprise_ai_catalog_mapping_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
        and c.command_type='AI_NATIVE_MODEL_MAPPING_SAVE' and c.target=new.model_id::text
        and c.result->'revision'->>'modelId'=new.model_id::text
        and c.result->'revision'->>'providerId'=new.provider_id::text
        and c.result->'revision'->>'revision'=new.model_revision::text
        and c.result->'revision'->>'nativeCredentialName' is not distinct from new.native_credential_name) then
        raise exception 'native mapping requires matching business receipt';
    end if;
    return new;
end $$;
drop trigger enterprise_ai_native_model_mapping_receipt_guard on enterprise_ai_native_model_mapping;
create constraint trigger enterprise_ai_native_model_mapping_receipt_guard after insert on enterprise_ai_native_model_mapping
    deferrable initially deferred for each row when (new.provider_type is null) execute function enterprise_ai_legacy_model_mapping_receipt_guard();
create constraint trigger enterprise_ai_catalog_mapping_receipt_guard after insert on enterprise_ai_native_model_mapping
    deferrable initially deferred for each row when (new.provider_type is not null) execute function enterprise_ai_catalog_mapping_receipt_guard();

create or replace function enterprise_ai_current_native_mapping_guard() returns trigger language plpgsql as $$
begin
    if new.current_native_mapping_revision is not distinct from old.current_native_mapping_revision then return new; end if;
    if new.current_native_mapping_revision is null or new.version<>old.version+1 or not exists(
        select 1 from enterprise_ai_native_model_mapping m join enterprise_command c on c.command_id=m.origin_command_id
        where m.model_id=new.id and m.model_revision=new.current_native_mapping_revision
            and (m.native_credential_name is not null or m.provider_type is not null)
            and c.command_type='AI_NATIVE_MODEL_MAPPING_SAVE' and c.target=new.id::text
            and c.result->>'modelVersion'=new.version::text
    ) then raise exception 'current native mapping pointer requires its fresh business receipt'; end if;
    return new;
end $$;

create index enterprise_ai_native_mapping_credential_name on enterprise_ai_native_model_mapping(native_credential_name)
    where native_credential_name is not null;

-- The first model remains the authorization and session identity of its group. Additional deployments
-- reuse the current per-model configuration and health journals without becoming independent grants.
alter table enterprise_ai_model add column native_group_model_id bigint references enterprise_ai_model(id);
alter table enterprise_ai_model add constraint enterprise_ai_model_group_parent check (native_group_model_id<>id);
alter table enterprise_ai_model add column requested_native_route text;
create unique index enterprise_ai_model_requested_route on enterprise_ai_model(requested_native_route)
    where requested_native_route is not null;
alter table enterprise_ai_model drop constraint enterprise_ai_model_native_identity;
alter table enterprise_ai_model add constraint enterprise_ai_model_native_identity check (
    (native_model_id is null and native_model_route is null) or
    (native_model_id is not null and native_model_route ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$'
        and native_model_route not in ('all-team-models','all-proxy-models','no-default-models')
        and (native_group_model_id is not null or native_model_route is not distinct from requested_native_route
            or native_model_route ~ ('^dw-model-' || id || '(-r[1-9][0-9]*-p[1-9][0-9]*)?$')))
);
create index enterprise_ai_model_group_members on enterprise_ai_model(native_group_model_id) where native_group_model_id is not null;

-- Deletion receipts and session permissions keep the exact saved route, including explicitly named groups.
do $$
declare route_check name;
begin
    select conname into strict route_check from pg_constraint
    where conrelid='enterprise_ai_native_model_deletion'::regclass and contype='c'
        and pg_get_constraintdef(oid) like '%native_model_route%~%';
    execute format('alter table enterprise_ai_native_model_deletion drop constraint %I',route_check);
end $$;
alter table enterprise_ai_native_model_deletion add constraint enterprise_ai_native_model_deletion_route
    check(native_model_route ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$'
        and native_model_route not in ('all-team-models','all-proxy-models','no-default-models'));

create or replace function enterprise_ai_native_permission_route(item jsonb) returns text language plpgsql immutable as $function$
declare field text;
begin
    if jsonb_typeof(item) is distinct from 'object' then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
    foreach field in array array['modelId','modelRevision'] loop
        if jsonb_typeof(item->field) is distinct from 'string' or (item->>field) !~ '^[1-9][0-9]{0,18}$' then
            raise exception 'NATIVE_PERMISSION_ROUTE_INVALID';
        end if;
        if (item->>field)::numeric>9223372036854775807 then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
    end loop;
    if item ? 'priceRevision' then
        if item-array['modelId','modelRevision','priceRevision']<>'{}'::jsonb
            or jsonb_typeof(item->'priceRevision') is distinct from 'string'
            or (item->>'priceRevision') !~ '^[1-9][0-9]{0,18}$' then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
        if (item->>'priceRevision')::numeric>9223372036854775807 then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
        return 'dw-model-'||(item->>'modelId')||'-r'||(item->>'modelRevision')||'-p'||(item->>'priceRevision');
    end if;
    if item-array['modelId','modelRevision','configurationCommandId','route']<>'{}'::jsonb
        or jsonb_typeof(item->'configurationCommandId') is distinct from 'string'
        or (item->>'configurationCommandId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(item->'route') is distinct from 'string'
        or (item->>'route') !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$'
        or (item->>'route') in ('all-team-models','all-proxy-models','no-default-models')
        or (item->>'route') like 'dw-model-%'
            and (item->>'route') !~ ('^dw-model-' || (item->>'modelId') || '(-r[1-9][0-9]*-p[1-9][0-9]*)?$') then
        raise exception 'NATIVE_PERMISSION_ROUTE_INVALID';
    end if;
    return item->>'route';
end $function$;

create or replace function enterprise_ai_native_current_activation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'current activation history is retained'; end if;
    if tg_op='INSERT' then
        if not (new.state='CONFIRMED' and new.cny_proof is null and new.sampled_at is null
            or new.state='VERIFYING' and new.cny_proof is not null and new.sampled_at is not null) or not exists(
            select 1 from enterprise_ai_model m join enterprise_ai_native_model_configuration c
                on c.model_id=m.id and c.command_id=m.native_configuration_command_id
            join enterprise_ai_provider p on p.id=new.provider_id
            join enterprise_ai_native_model_mapping b on (b.model_id,b.model_revision)=(c.model_id,c.mapping_revision)
            left join enterprise_ai_named_credential n on n.name=b.native_credential_name and n.state='READY'
            join enterprise_ai_native_model_health h on h.command_id=new.health_command_id
            where m.id=new.model_id and m.version=new.model_version-1
                and c.command_id=new.configuration_command_id and c.mapping_revision=new.mapping_revision
                and m.current_native_mapping_revision=c.mapping_revision and c.state='SAVED'
                and p.state='ENABLED' and p.current_config_version=new.provider_config_version
                and (case when b.provider_type is null then p.native_credential_generation
                    when b.native_credential_name is null then 0 else n.generation end)=new.credential_generation and p.disable_epoch=new.provider_disable_epoch
                and m.disable_epoch=new.model_disable_epoch
                and h.model_id=m.id and h.configuration_command_id=c.command_id and h.provider_id=p.id
                and h.credential_generation=new.credential_generation and h.state='PASSED'
                and h.sequence_id=(select max(sequence_id) from enterprise_ai_native_model_health where model_id=m.id))
        then raise exception 'current activation source unavailable'; end if;
    elsif (to_jsonb(new)-array['state','error_code','finished_at']) is distinct from (to_jsonb(old)-array['state','error_code','finished_at'])
        or old.state<>'VERIFYING' or new.state='VERIFYING' then
        raise exception 'current activation original source and terminal result are immutable';
    end if;
    return new;
end $$;
