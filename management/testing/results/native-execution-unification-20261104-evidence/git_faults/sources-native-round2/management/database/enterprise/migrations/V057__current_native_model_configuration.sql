-- Current native identity and direct-save outcomes, independent of historical price/deployment versions.
alter table enterprise_ai_model add column native_model_id uuid;
alter table enterprise_ai_model add column native_model_route text;
alter table enterprise_ai_model add column native_configuration_command_id varchar(64);
alter table enterprise_ai_model add constraint enterprise_ai_model_native_identity check (
    (native_model_id is null and native_model_route is null) or
    (native_model_id is not null and native_model_route ~ ('^dw-model-' || id || '(-r[1-9][0-9]*-p[1-9][0-9]*)?$'))
);
create unique index enterprise_ai_model_native_identity_unique on enterprise_ai_model(native_model_id) where native_model_id is not null;

create table enterprise_ai_native_model_configuration (
    command_id varchar(64) primary key references enterprise_command(command_id) deferrable initially deferred,
    model_id bigint not null references enterprise_ai_model(id),
    mapping_revision bigint not null,
    actor_id bigint not null,
    model_version bigint not null check(model_version>0),
    write_mode text not null check(write_mode in ('CREATE','UPDATE')),
    specification jsonb not null check(jsonb_typeof(specification)='object'),
    price_source text not null check(length(price_source) between 1 and 2000),
    state text not null check(state in ('SENDING','SAVED','UNKNOWN','REJECTED')),
    error_code text,
    acknowledged_at timestamptz,
    observed_at timestamptz,
    observed_overrides jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    foreign key(model_id,mapping_revision) references enterprise_ai_native_model_mapping(model_id,model_revision),
    unique(model_id,command_id),
    check((observed_at is null)=(observed_overrides is null)),
    check(state<>'SAVED' or (acknowledged_at is not null and observed_at is not null))
);
alter table enterprise_ai_model add constraint enterprise_ai_model_current_configuration_fk
    foreign key(id,native_configuration_command_id) references enterprise_ai_native_model_configuration(model_id,command_id)
    deferrable initially deferred;

create function enterprise_ai_native_configuration_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'native configuration history is retained'; end if;
    if tg_op='UPDATE' then
        if (new.command_id,new.model_id,new.mapping_revision,new.actor_id,new.model_version,new.write_mode,new.specification,new.price_source,new.created_at)
            is distinct from (old.command_id,old.model_id,old.mapping_revision,old.actor_id,old.model_version,old.write_mode,old.specification,old.price_source,old.created_at)
            or (old.acknowledged_at is not null and new.acknowledged_at is distinct from old.acknowledged_at)
            or (old.observed_at is not null and new.observed_at is null)
            or old.state in ('SAVED','REJECTED') and new.state<>old.state then
            raise exception 'native configuration original intent and terminal outcome are immutable';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_configuration_guard before update or delete on enterprise_ai_native_model_configuration
    for each row execute function enterprise_ai_native_configuration_guard();

create function enterprise_ai_native_configuration_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.command_id and c.actor_id=new.actor_id
        and c.command_type='AI_NATIVE_MODEL_CONFIGURATION_SAVE' and c.target=new.model_id::text
        and c.result->>'commandId'=new.command_id and c.result->>'modelVersion'=new.model_version::text) then
        raise exception 'native configuration requires original committed business receipt';
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_native_configuration_receipt_guard after insert on enterprise_ai_native_model_configuration
    deferrable initially deferred for each row execute function enterprise_ai_native_configuration_receipt_guard();

create function enterprise_ai_current_native_configuration_guard() returns trigger language plpgsql as $$
begin
    if old.native_model_id is not null and (new.native_model_id,new.native_model_route) is distinct from (old.native_model_id,old.native_model_route) then
        raise exception 'current native model identity cannot be replaced by a price edit';
    end if;
    if new.native_configuration_command_id is distinct from old.native_configuration_command_id then
        if new.version<>old.version+1 or not exists(select 1 from enterprise_ai_native_model_configuration c
            where c.command_id=new.native_configuration_command_id and c.model_id=new.id and c.model_version=new.version
                and c.mapping_revision=new.current_native_mapping_revision
                and c.specification->'identity'->>'deploymentId'=new.native_model_id::text
                and c.specification->'identity'->>'route'=new.native_model_route) then
            raise exception 'current native configuration requires fresh matching intent';
        end if;
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_current_native_configuration_guard after update on enterprise_ai_model
    deferrable initially deferred for each row execute function enterprise_ai_current_native_configuration_guard();
comment on table enterprise_ai_native_model_configuration is
    'Nonsecret direct-save intent and outcome for once-send/reconciliation; no worker, price freeze, serving adoption or fee proof.';
