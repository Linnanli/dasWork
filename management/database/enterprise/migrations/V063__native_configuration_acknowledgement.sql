-- The native write acknowledgement replaces the extra Router readback for new saves.
-- Keep historical observations and store only declared overrides for subsequent price edits.
alter table enterprise_ai_native_model_configuration
    add column configured_overrides jsonb check (jsonb_typeof(configured_overrides)='object'),
    drop constraint enterprise_ai_native_model_configuration_check1,
    add constraint enterprise_ai_native_configuration_saved_ack
        check (state<>'SAVED' or acknowledged_at is not null);

create or replace function enterprise_ai_native_configuration_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'native configuration history is retained'; end if;
    if (new.command_id,new.model_id,new.mapping_revision,new.actor_id,new.model_version,new.write_mode,new.specification,new.price_source,new.created_at,new.configured_overrides)
        is distinct from (old.command_id,old.model_id,old.mapping_revision,old.actor_id,old.model_version,old.write_mode,old.specification,old.price_source,old.created_at,old.configured_overrides)
        or (old.acknowledged_at is not null and new.acknowledged_at is distinct from old.acknowledged_at)
        or (new.observed_at,new.observed_overrides) is distinct from (old.observed_at,old.observed_overrides)
        or old.state in ('SAVED','REJECTED') and new.state<>old.state then
        raise exception 'native configuration original intent and terminal outcome are immutable';
    end if;
    return new;
end $$;

-- Current enables commit against saved configuration and health in one transaction.
alter table enterprise_ai_native_current_activation
    alter column cny_proof drop not null,
    alter column sampled_at drop not null;

create or replace function enterprise_ai_native_current_activation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'current activation history is retained'; end if;
    if tg_op='INSERT' then
        if not (new.state='CONFIRMED' and new.cny_proof is null and new.sampled_at is null
            or new.state='VERIFYING' and new.cny_proof is not null and new.sampled_at is not null) or not exists(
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
