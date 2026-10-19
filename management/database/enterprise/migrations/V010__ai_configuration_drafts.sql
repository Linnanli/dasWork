-- A04 stable catalog objects and immutable, non-secret draft snapshots.
create table enterprise_ai_control_state (
    instance_id smallint primary key references enterprise_instance(id),
    version bigint not null default 1 check (version > 0),
    policy_epoch bigint not null default 1 check (policy_epoch > 0),
    catalog_version bigint not null default 1 check (catalog_version > 0),
    updated_at timestamptz not null default now()
);
insert into enterprise_ai_control_state(instance_id) values (1);
create table enterprise_ai_provider (
    id bigint primary key check (id > 0),
    name varchar(80) not null check (length(name) > 0),
    description varchar(500) not null default '',
    current_config_version bigint not null check (current_config_version > 0),
    current_credential_version bigint check (current_credential_version > 0),
    state varchar(16) not null default 'DRAFT' check (state in ('DRAFT','ENABLED','DISABLED','ARCHIVED')),
    version bigint not null default 1 check (version > 0),
    disable_epoch bigint not null default 0 check (disable_epoch >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index enterprise_ai_provider_name on enterprise_ai_provider(name,id);
create table enterprise_ai_provider_config_revision (
    provider_id bigint not null references enterprise_ai_provider(id),
    revision bigint not null check (revision > 0),
    protocol_profile_id varchar(64) not null,
    endpoint varchar(2048) not null,
    created_at timestamptz not null default now(),
    primary key (provider_id,revision)
);
alter table enterprise_ai_provider add constraint enterprise_ai_provider_config_pointer
    foreign key (id,current_config_version) references enterprise_ai_provider_config_revision(provider_id,revision) deferrable initially deferred;

create table enterprise_ai_model (
    id bigint primary key check (id > 0),
    alias varchar(64) not null unique check (alias ~ '^[a-z][a-z0-9-]{0,63}$'),
    display_name varchar(80) not null check (length(display_name) > 0),
    description varchar(500) not null default '',
    enabled boolean not null default false,
    version bigint not null default 1 check (version > 0),
    disable_epoch bigint not null default 0 check (disable_epoch >= 0),
    next_revision bigint not null default 1 check (next_revision > 0),
    next_price_revision bigint not null default 1 check (next_price_revision > 0),
    active_revision bigint,
    active_price_revision bigint,
    active_release_id uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((active_revision is null and active_price_revision is null and active_release_id is null) or
           (active_revision is not null and active_price_revision is not null and active_release_id is not null)),
    check (not enabled or active_revision is not null)
);
create index enterprise_ai_model_name on enterprise_ai_model(display_name,id);
create table enterprise_ai_model_revision (
    model_id bigint not null references enterprise_ai_model(id),
    revision bigint not null check (revision > 0),
    provider_id bigint not null,
    provider_config_version bigint not null,
    credential_version bigint check (credential_version > 0),
    config_digest char(64) not null,
    snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
    retired_at timestamptz,
    created_at timestamptz not null default now(),
    primary key (model_id,revision),
    foreign key (provider_id,provider_config_version) references enterprise_ai_provider_config_revision(provider_id,revision)
);
create index enterprise_ai_revision_provider on enterprise_ai_model_revision(provider_id,credential_version,model_id);
create table enterprise_ai_price_revision (
    id bigint not null unique check (id > 0),
    model_id bigint not null,
    revision bigint not null check (revision > 0),
    model_revision bigint not null,
    currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
    effective_at timestamptz not null,
    snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
    created_at timestamptz not null default now(),
    primary key (model_id,revision),
    unique (model_id,model_revision,revision),
    foreign key (model_id,model_revision) references enterprise_ai_model_revision(model_id,revision)
);
alter table enterprise_ai_model add constraint enterprise_ai_model_active_mapping
    foreign key (id,active_revision,active_price_revision) references enterprise_ai_price_revision(model_id,model_revision,revision) deferrable initially deferred;
create table enterprise_ai_price_item (
    model_id bigint not null,
    price_revision bigint not null,
    code varchar(32) not null check (code in ('INPUT_TOKENS','OUTPUT_TOKENS','CACHE_READ_TOKENS')),
    applicability varchar(20) not null check (applicability in ('APPLICABLE','NOT_APPLICABLE')),
    unit varchar(16) not null check (unit='TOKEN'),
    unit_size bigint not null check (unit_size > 0),
    unit_price numeric(38,18),
    not_applicable_reason varchar(8000),
    primary key (model_id,price_revision,code),
    foreign key (model_id,price_revision) references enterprise_ai_price_revision(model_id,revision),
    check ((applicability='APPLICABLE' and unit_price is not null and unit_price >= 0 and not_applicable_reason is null) or
           (applicability='NOT_APPLICABLE' and unit_price is null and not_applicable_reason is not null and length(not_applicable_reason) > 0))
);
create table enterprise_ai_price_source (
    id bigint primary key check (id > 0),
    model_id bigint not null references enterprise_ai_model(id),
    title varchar(80) not null check (length(title) > 0),
    source_text varchar(8000) not null check (length(source_text) > 0),
    source_url varchar(2048),
    captured_at timestamptz not null,
    digest char(64) not null,
    unique (model_id,id)
);
create table enterprise_ai_price_source_ref (
    model_id bigint not null,
    price_revision bigint not null,
    source_id bigint not null,
    ordinal integer not null check (ordinal >= 0),
    primary key (model_id,price_revision,source_id),
    unique (model_id,price_revision,ordinal),
    foreign key (model_id,price_revision) references enterprise_ai_price_revision(model_id,revision),
    foreign key (model_id,source_id) references enterprise_ai_price_source(model_id,id)
);

create function enterprise_ai_reject_snapshot_mutation() returns trigger language plpgsql as $$
begin
    if tg_table_name='enterprise_ai_model_revision' and tg_op='UPDATE' then
        if old.retired_at is null and new.retired_at is not null and (to_jsonb(new)-'retired_at')=(to_jsonb(old)-'retired_at') then return new; end if;
    end if;
    raise exception 'immutable AI configuration snapshot';
end;
$$;
create trigger enterprise_ai_config_immutable before update or delete on enterprise_ai_provider_config_revision
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_revision_immutable before update or delete on enterprise_ai_model_revision
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_price_immutable before update or delete on enterprise_ai_price_revision
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_price_item_immutable before update or delete on enterprise_ai_price_item
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_price_source_immutable before update or delete on enterprise_ai_price_source
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_source_ref_immutable before update or delete on enterprise_ai_price_source_ref
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_alias_immutable before update on enterprise_ai_model
    for each row when (old.alias<>new.alias) execute function enterprise_ai_reject_snapshot_mutation();
