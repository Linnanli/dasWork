-- Minimal current-configuration enable receipt. Historical activation/price/diagnostic records stay intact.
create table enterprise_ai_native_current_activation (
    command_id varchar(64) primary key references enterprise_command(command_id) deferrable initially deferred,
    model_id bigint not null references enterprise_ai_model(id),
    actor_id bigint not null,
    model_version bigint not null check(model_version>0),
    configuration_command_id varchar(64) not null,
    mapping_revision bigint not null,
    health_command_id varchar(64) not null references enterprise_ai_native_model_health(command_id),
    provider_id bigint not null references enterprise_ai_provider(id),
    provider_config_version bigint not null,
    credential_generation bigint not null check(credential_generation>=0),
    provider_disable_epoch bigint not null,
    model_disable_epoch bigint not null,
    cny_proof jsonb not null check(jsonb_typeof(cny_proof)='object'),
    sampled_at timestamptz not null,
    state text not null check(state in ('VERIFYING','CONFIRMED','UNVERIFIED')),
    error_code text,
    created_at timestamptz not null default now(),
    finished_at timestamptz,
    unique(model_id,command_id),
    foreign key(model_id,configuration_command_id) references enterprise_ai_native_model_configuration(model_id,command_id),
    check((state='VERIFYING')=(finished_at is null)),
    check((state='CONFIRMED')=(error_code is null))
);
alter table enterprise_ai_model add column current_native_activation_command_id varchar(64);
alter table enterprise_ai_model add foreign key(id,current_native_activation_command_id)
    references enterprise_ai_native_current_activation(model_id,command_id) deferrable initially deferred;
alter table enterprise_ai_model drop constraint enterprise_ai_model_check;
alter table enterprise_ai_model add constraint enterprise_ai_model_check check(
    (active_revision is null and active_price_revision is null and current_native_activation_command_id is null)
    or (active_revision is not null and active_price_revision is not null and current_native_activation_command_id is null)
    or (active_revision is not null and active_price_revision is null and current_native_activation_command_id is not null));

create function enterprise_ai_native_current_activation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'current activation history is retained'; end if;
    if tg_op='INSERT' then
        if new.state<>'VERIFYING' or not exists(
            select 1 from enterprise_ai_model m join enterprise_ai_native_model_configuration c
                on c.model_id=m.id and c.command_id=m.native_configuration_command_id
            join enterprise_ai_provider p on p.id=new.provider_id
            join enterprise_ai_native_model_health h on h.command_id=new.health_command_id
            where m.id=new.model_id and m.version=new.model_version-1
                and c.command_id=new.configuration_command_id and c.mapping_revision=new.mapping_revision
                and m.current_native_mapping_revision=c.mapping_revision and c.state='SAVED'
                and p.state='ENABLED' and p.current_config_version=new.provider_config_version
                and p.native_credential_generation=new.credential_generation and p.disable_epoch=new.provider_disable_epoch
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
create trigger enterprise_ai_native_current_activation_guard before insert or update or delete on enterprise_ai_native_current_activation
    for each row execute function enterprise_ai_native_current_activation_guard();

create function enterprise_ai_native_current_activation_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c join enterprise_ai_model m on m.id=new.model_id
        where c.command_id=new.command_id and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_CURRENT_MODEL_ENABLE'
            and c.target=new.model_id::text and c.result->>'commandId'=new.command_id
            and c.result->>'configurationCommandId'=new.configuration_command_id and c.result->>'modelVersion'=new.model_version::text
            and m.current_native_activation_command_id=new.command_id and m.active_revision=new.mapping_revision
            and m.active_price_revision is null and m.enabled and m.version=new.model_version)
    then raise exception 'current activation requires original enable command and CAS'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_native_current_activation_receipt_guard after insert on enterprise_ai_native_current_activation
    deferrable initially deferred for each row execute function enterprise_ai_native_current_activation_receipt_guard();

comment on table enterprise_ai_native_current_activation is 'Private enable evidence for the exact current configuration; no prices, fees, provider secrets or employee authorization mirror. VERIFYING/UNVERIFIED never authorize.';
