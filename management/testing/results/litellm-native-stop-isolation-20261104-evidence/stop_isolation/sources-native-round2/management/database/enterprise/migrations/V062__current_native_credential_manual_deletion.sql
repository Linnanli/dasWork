-- One durable deletion intent is necessary to fence bindings after a lost reply or process exit.
-- Current bindings are derived from existing mapping/configuration records, not a new state mirror.
alter table enterprise_ai_provider add column native_credential_deletion_command_id varchar(64);

create view enterprise_ai_current_native_credential_binding as
    with last_saved as (
        select model_id,max(model_version) model_version from enterprise_ai_native_model_configuration where state='SAVED' group by model_id
    )
    select m.id model_id,b.provider_id,b.native_credential_name
    from enterprise_ai_model m join enterprise_ai_native_model_mapping b
        on (b.model_id,b.model_revision)=(m.id,m.current_native_mapping_revision)
    where m.native_deleted_at is null
    union
    -- The latest confirmed save and all later unresolved sends are possible actual bindings.
    -- A subsequent confirmed save supersedes these older possibilities without deleting their history.
    select m.id,(c.specification->'credential'->>'providerId')::bigint,c.specification->'credential'->>'name'
    from enterprise_ai_model m join enterprise_ai_native_model_configuration c on c.model_id=m.id
    left join last_saved s on s.model_id=m.id
    where m.native_deleted_at is null and (c.state<>'REJECTED' or c.error_code='NATIVE_WRITE:NATIVE_MODEL_REJECTED')
        and c.model_version>=coalesce(s.model_version,0)
    union
    -- Only the current legacy deployment counts, until a current native save replaces it.
    select m.id,b.provider_id,c.native_name
    from enterprise_ai_model m join enterprise_ai_native_model_credential b
        on (b.model_id,b.model_revision,b.price_revision)=(m.id,m.active_revision,m.active_price_revision)
    join enterprise_ai_native_provider_credential c on (c.provider_id,c.credential_version)=(b.provider_id,b.credential_version)
    left join last_saved s on s.model_id=m.id
    where m.native_deleted_at is null and s.model_id is null;

create table enterprise_ai_native_credential_deletion (
    command_id varchar(64) primary key references enterprise_command(command_id) deferrable initially deferred,
    provider_id bigint not null references enterprise_ai_provider(id),
    actor_id bigint not null,
    provider_version bigint not null check(provider_version>0),
    credential_generation bigint not null check(credential_generation>0),
    native_credential_name text not null,
    state text not null check(state in ('SENDING','UNKNOWN','FAILED','DELETED')),
    error_code text,
    acknowledged_at timestamptz,
    visibility text not null default 'NOT_CHECKED' check(visibility in ('NOT_CHECKED','PRESENT','ABSENT','UNAVAILABLE')),
    observed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(provider_id,command_id),
    check(native_credential_name ~ ('^dw-provider-' || provider_id || '-(managed|c[1-9][0-9]*)$')),
    check(state<>'DELETED' or (acknowledged_at is not null and visibility='ABSENT' and observed_at is not null and observed_at>=acknowledged_at)),
    check(state<>'FAILED' or acknowledged_at is null)
);
create unique index enterprise_ai_native_credential_deletion_pending on enterprise_ai_native_credential_deletion(provider_id)
    where state in ('SENDING','UNKNOWN');
alter table enterprise_ai_provider add constraint enterprise_ai_provider_credential_deletion_fk
    foreign key(id,native_credential_deletion_command_id) references enterprise_ai_native_credential_deletion(provider_id,command_id)
    deferrable initially deferred;

create function enterprise_ai_manual_credential_deletion_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'manual credential deletion history is retained'; end if;
    if tg_op='INSERT' then
        perform 1 from enterprise_ai_provider where id=new.provider_id for update;
        if new.state<>'SENDING' or new.acknowledged_at is not null or new.observed_at is not null or new.visibility<>'NOT_CHECKED'
            or exists(select 1 from enterprise_ai_current_native_credential_binding b
                where b.provider_id=new.provider_id and b.native_credential_name=new.native_credential_name) then
            raise exception 'manual credential deletion requires fresh intent and no current bindings';
        end if;
    elsif (new.command_id,new.provider_id,new.actor_id,new.provider_version,new.credential_generation,new.native_credential_name,new.created_at)
        is distinct from (old.command_id,old.provider_id,old.actor_id,old.provider_version,old.credential_generation,old.native_credential_name,old.created_at)
        or old.acknowledged_at is not null and new.acknowledged_at is distinct from old.acknowledged_at
        or old.state in ('FAILED','DELETED') and new.state<>old.state
        or old.state='UNKNOWN' and new.state='SENDING' then
        raise exception 'manual credential deletion original intent and outcome are immutable';
    end if;
    return new;
end $$;
create trigger enterprise_ai_manual_credential_deletion_guard before insert or update or delete on enterprise_ai_native_credential_deletion
    for each row execute function enterprise_ai_manual_credential_deletion_guard();

create function enterprise_ai_manual_credential_deletion_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c join enterprise_ai_provider p on p.id=new.provider_id
        where c.command_id=new.command_id and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_CREDENTIAL_DELETE'
            and c.target=new.provider_id::text and c.result->>'commandId'=new.command_id
            and c.result->>'providerVersion'=new.provider_version::text
            and c.result->>'credentialGeneration'=new.credential_generation::text
            and p.native_credential_deletion_command_id=new.command_id) then
        raise exception 'manual credential deletion requires original committed business receipt';
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_manual_credential_deletion_receipt_guard after insert on enterprise_ai_native_credential_deletion
    deferrable initially deferred for each row execute function enterprise_ai_manual_credential_deletion_receipt_guard();

create function enterprise_ai_manual_credential_mutation_guard() returns trigger language plpgsql as $$
begin
    if new.native_credential_deletion_command_id is distinct from old.native_credential_deletion_command_id then
        if new.version<>old.version+1 or new.native_credential_generation<>old.native_credential_generation+1 or not exists(
            select 1 from enterprise_ai_native_credential_deletion d where d.command_id=new.native_credential_deletion_command_id
                and d.provider_id=new.id and d.provider_version=new.version and d.credential_generation=new.native_credential_generation
                and d.native_credential_name=coalesce(old.native_credential_name,'dw-provider-' || old.id || '-managed') and d.state='SENDING') then
            raise exception 'credential deletion pointer requires fresh matching intent';
        end if;
    elsif exists(select 1 from enterprise_ai_native_credential_deletion d where d.command_id=old.native_credential_deletion_command_id
        and d.state in ('SENDING','UNKNOWN')) and
        (new.native_credential_name,new.native_credential_saved_at,new.native_credential_generation)
            is distinct from (old.native_credential_name,old.native_credential_saved_at,old.native_credential_generation) then
        raise exception 'credential deletion fences native credential writes';
    end if;
    if old.native_credential_name is not null and new.native_credential_name is null then
        if new.version<>old.version+1 or not exists(select 1 from enterprise_ai_native_credential_deletion d
            where d.command_id=new.native_credential_deletion_command_id and d.provider_id=new.id
                and d.native_credential_name=old.native_credential_name and d.state='DELETED') then
            raise exception 'clearing current credential requires original acknowledged deletion';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_manual_credential_mutation_guard before update on enterprise_ai_provider
    for each row execute function enterprise_ai_manual_credential_mutation_guard();

create function enterprise_ai_manual_credential_binding_guard() returns trigger language plpgsql as $$
declare provider bigint;
begin
    if tg_table_name in ('enterprise_ai_native_model_mapping','enterprise_ai_native_model_credential') then provider=new.provider_id;
    else provider=(new.specification->'credential'->>'providerId')::bigint; end if;
    -- Serializes the binding commit with deletion acceptance, including writers using another JVM.
    perform 1 from enterprise_ai_provider where id=provider for update;
    if exists(select 1 from enterprise_ai_native_credential_deletion d where d.provider_id=provider and d.state in ('SENDING','UNKNOWN')) then
        raise exception 'credential deletion prevents new model bindings';
    end if;
    if tg_table_name='enterprise_ai_native_model_configuration' then
        if not exists(select 1 from enterprise_ai_provider p where p.id=provider
            and p.native_credential_name=new.specification->'credential'->>'name' and p.state<>'ARCHIVED') then
            raise exception 'native configuration requires current provider credential association';
        end if;
    end if;
    if tg_table_name in ('enterprise_ai_native_model_mapping','enterprise_ai_native_model_credential') and exists(
        select 1 from enterprise_ai_provider p join enterprise_ai_native_credential_deletion d on d.provider_id=p.id
        where p.id=provider and p.native_credential_name is null and d.state='DELETED') then
        raise exception 'deleted credential history cannot create a new binding';
    end if;
    return new;
end $$;
create trigger enterprise_ai_manual_credential_binding_guard before insert on enterprise_ai_native_model_mapping
    for each row execute function enterprise_ai_manual_credential_binding_guard();
create trigger enterprise_ai_manual_credential_configuration_guard before insert on enterprise_ai_native_model_configuration
    for each row execute function enterprise_ai_manual_credential_binding_guard();
create trigger enterprise_ai_manual_credential_legacy_binding_guard before insert on enterprise_ai_native_model_credential
    for each row execute function enterprise_ai_manual_credential_binding_guard();
comment on view enterprise_ai_current_native_credential_binding is
    'Current desired and still-possible native bindings, including disabled models; confirmed later saves and manual model deletion remove historical bindings.';
comment on table enterprise_ai_native_credential_deletion is
    'Explicit once-send credential deletion and worker-local observation; no automatic retirement or task/key/fee reference census.';
