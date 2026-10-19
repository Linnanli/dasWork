-- Explicit native M07 source; unpriced drafts already retain their original credential association.
create table enterprise_ai_native_model_mapping (
 model_id bigint not null, model_revision bigint not null,
 provider_id bigint not null, credential_version bigint not null, credential_operation_id uuid not null,
 origin_command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
 actor_id bigint not null check(actor_id>0), created_at timestamptz not null default clock_timestamp(),
 primary key(model_id,model_revision),
 foreign key(model_id,model_revision) references enterprise_ai_model_revision(model_id,revision),
 foreign key(provider_id,credential_version,credential_operation_id)
  references enterprise_ai_native_provider_credential(provider_id,credential_version,operation_id)
);
create trigger enterprise_ai_native_model_mapping_immutable before update or delete on enterprise_ai_native_model_mapping
 for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_native_model_mapping_guard() returns trigger language plpgsql as $$
begin
 perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
 if not exists(select 1 from enterprise_ai_model_revision r
  join enterprise_ai_native_provider_credential c on c.provider_id=r.provider_id and c.provider_config_version=r.provider_config_version
  join enterprise_ai_operation o on o.id=c.operation_id join enterprise_ai_provider p on p.id=r.provider_id
  where r.model_id=new.model_id and r.revision=new.model_revision and r.credential_version is null
   and c.provider_id=new.provider_id and c.credential_version=new.credential_version and c.operation_id=new.credential_operation_id
   and c.write_ack_at is not null and c.send_state='SEND_CLAIMED' and p.state<>'ARCHIVED'
   and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
   and not exists(select 1 from enterprise_ai_native_credential_reference_fence f where f.provider_id=c.provider_id and f.credential_version=c.credential_version))
 then raise exception 'native mapping requires matching original ACK and open credential source'; end if;
 return new;
end $$;
create trigger enterprise_ai_native_model_mapping_guard before insert on enterprise_ai_native_model_mapping
 for each row execute function enterprise_ai_native_model_mapping_guard();
create function enterprise_ai_native_model_mapping_receipt_guard() returns trigger language plpgsql as $$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type='AI_NATIVE_MODEL_REVISION_CREATE' and c.target=new.model_id::text
  and c.result->>'contractVersion'='LITELLM_NATIVE_V1'
  and c.result->'revision'->>'modelId'=new.model_id::text
  and c.result->'revision'->>'providerId'=new.provider_id::text
  and c.result->'revision'->>'revision'=new.model_revision::text
  and c.result->'revision'->>'credentialVersion'=new.credential_version::text)
 then raise exception 'native mapping requires its original committed receipt'; end if;
 return new;
end $$;
create constraint trigger enterprise_ai_native_model_mapping_receipt_guard after insert on enterprise_ai_native_model_mapping
 deferrable initially deferred for each row execute function enterprise_ai_native_model_mapping_receipt_guard();
create function enterprise_ai_native_model_bound_source_guard() returns trigger language plpgsql as $$
begin
 if exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=new.model_id and m.model_revision=new.model_revision
  and (m.provider_id,m.credential_version,m.credential_operation_id) is distinct from (new.provider_id,new.credential_version,new.credential_operation_id))
 then raise exception 'native deployment cannot replace the mapping source'; end if;
 return new;
end $$;
create trigger enterprise_ai_native_model_bound_source_guard before insert on enterprise_ai_native_model_credential
 for each row execute function enterprise_ai_native_model_bound_source_guard();
create or replace function enterprise_ai_native_model_receipt_guard() returns trigger language plpgsql as $$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type in ('AI_NATIVE_MODEL_REGISTER','AI_NATIVE_MODEL_PRICE_CREATE') and c.target=new.model_id::text
  and c.result->>'operationId'=new.operation_id::text)
 then raise exception 'native model requires its matching committed receipt'; end if;
 return new;
end $$;
-- Public native prices of an explicit native mapping cannot commit without their once-send operation.
create function enterprise_ai_native_price_operation_guard() returns trigger language plpgsql as $$
begin
 if new.cost_source='LITELLM_NATIVE' and exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=new.model_id and m.model_revision=new.model_revision)
  and not exists(select 1 from enterprise_ai_native_model_intent i where i.model_id=new.model_id and i.model_revision=new.model_revision and i.price_revision=new.revision)
 then raise exception 'native price requires original model registration intent'; end if;
 return new;
end $$;
create constraint trigger enterprise_ai_native_price_operation_guard after insert on enterprise_ai_price_revision
 deferrable initially deferred for each row execute function enterprise_ai_native_price_operation_guard();
