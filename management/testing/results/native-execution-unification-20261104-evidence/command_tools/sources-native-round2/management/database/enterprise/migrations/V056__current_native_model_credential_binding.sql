-- Reuse the existing mapping history. Old rows retain their original credential/operation identity.
alter table enterprise_ai_native_model_mapping add column native_credential_name text;
alter table enterprise_ai_native_model_mapping alter column credential_version drop not null;
alter table enterprise_ai_native_model_mapping alter column credential_operation_id drop not null;
alter table enterprise_ai_native_model_mapping add constraint enterprise_ai_native_mapping_source_kind check (
    (native_credential_name is null and credential_version is not null and credential_operation_id is not null)
    or (native_credential_name is not null and native_credential_name ~ ('^dw-provider-' || provider_id || '-(managed|c[1-9][0-9]*)$')
        and credential_version is null and credential_operation_id is null)
);
alter table enterprise_ai_model add column current_native_mapping_revision bigint;
alter table enterprise_ai_model add constraint enterprise_ai_model_current_native_mapping_fk
    foreign key(id,current_native_mapping_revision) references enterprise_ai_native_model_mapping(model_id,model_revision)
    deferrable initially deferred;

create or replace function enterprise_ai_native_model_mapping_guard() returns trigger language plpgsql as $$
begin
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    if new.native_credential_name is not null then
        if not exists(select 1 from enterprise_ai_model_revision r join enterprise_ai_provider p on p.id=r.provider_id
            where r.model_id=new.model_id and r.revision=new.model_revision and r.provider_id=new.provider_id
                and p.state<>'ARCHIVED' and p.native_credential_name=new.native_credential_name) then
            raise exception 'current native mapping requires matching provider association';
        end if;
    else
        -- Historical internal writer/reconciliation fixtures retain the original source restrictions.
        if not exists(select 1 from enterprise_ai_model_revision r
            join enterprise_ai_native_provider_credential c on c.provider_id=r.provider_id and c.provider_config_version=r.provider_config_version
            join enterprise_ai_operation o on o.id=c.operation_id join enterprise_ai_provider p on p.id=r.provider_id
            where r.model_id=new.model_id and r.revision=new.model_revision
                and c.provider_id=new.provider_id and c.credential_version=new.credential_version and c.operation_id=new.credential_operation_id
                and c.write_ack_at is not null and c.send_state='SEND_CLAIMED' and p.state<>'ARCHIVED'
                and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
                and not exists(select 1 from enterprise_ai_native_credential_reference_fence f where f.provider_id=c.provider_id and f.credential_version=c.credential_version)) then
            raise exception 'native mapping requires matching original ACK and open credential source';
        end if;
    end if;
    return new;
end $$;

create or replace function enterprise_ai_native_model_mapping_receipt_guard() returns trigger language plpgsql as $$
begin
    if new.native_credential_name is not null then
        if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
            and c.command_type='AI_NATIVE_MODEL_MAPPING_SAVE' and c.target=new.model_id::text
            and c.result->>'contractVersion'='LITELLM_NATIVE_V1'
            and c.result->'revision'->>'modelId'=new.model_id::text
            and c.result->'revision'->>'providerId'=new.provider_id::text
            and c.result->'revision'->>'revision'=new.model_revision::text
            and c.result->'revision'->>'nativeCredentialName'=new.native_credential_name) then
            raise exception 'current native mapping requires committed business receipt';
        end if;
    else
        if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
            and c.command_type='AI_NATIVE_MODEL_REVISION_CREATE' and c.target=new.model_id::text
            and c.result->>'contractVersion'='LITELLM_NATIVE_V1'
            and c.result->'revision'->>'modelId'=new.model_id::text
            and c.result->'revision'->>'providerId'=new.provider_id::text
            and c.result->'revision'->>'revision'=new.model_revision::text
            and c.result->'revision'->>'credentialVersion'=new.credential_version::text) then
            raise exception 'native mapping requires its original committed receipt';
        end if;
    end if;
    return new;
end $$;

create function enterprise_ai_current_native_mapping_guard() returns trigger language plpgsql as $$
begin
    if new.current_native_mapping_revision is not distinct from old.current_native_mapping_revision then return new; end if;
    if new.current_native_mapping_revision is null or new.version<>old.version+1 or not exists(
        select 1 from enterprise_ai_native_model_mapping m join enterprise_command c on c.command_id=m.origin_command_id
        where m.model_id=new.id and m.model_revision=new.current_native_mapping_revision and m.native_credential_name is not null
            and c.command_type='AI_NATIVE_MODEL_MAPPING_SAVE' and c.target=new.id::text
            and c.result->>'modelVersion'=new.version::text
    ) then raise exception 'current native mapping pointer requires its fresh business receipt'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_current_native_mapping_guard after update on enterprise_ai_model
    deferrable initially deferred for each row execute function enterprise_ai_current_native_mapping_guard();

comment on column enterprise_ai_native_model_mapping.native_credential_name is
    'Explicit native name for new business mappings; null identifies historical operation-bound rows, never current binding proof.';
comment on column enterprise_ai_model.current_native_mapping_revision is
    'Explicit current business mapping; does not prove native model save, configuration adoption or activation.';
