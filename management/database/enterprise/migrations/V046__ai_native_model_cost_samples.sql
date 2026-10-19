-- Immutable observations of native effective prices. They never grant currency, freeze or adoption qualification.
create table enterprise_ai_native_model_cost_sample (
 id uuid primary key, operation_id uuid not null references enterprise_ai_native_model_intent(operation_id),
 model_id bigint not null, model_revision bigint not null, price_revision bigint not null, deployment_id uuid not null,
 catalog_revision char(40) not null check(catalog_revision='bf7f1db7a318fcb4199629d56af05e35f913af3d'),
 catalog_sha256 char(64) not null check(catalog_sha256='9142d8a7a80cfd3f32aa797286157ca9ac81addabbca40ff043051052a2d4482'),
 catalog_loaded_at timestamptz not null, declared_cost_digest char(64) not null check(declared_cost_digest ~ '^[0-9a-f]{64}$'),
 pricing_digest char(64) not null check(pricing_digest ~ '^[0-9a-f]{64}$'), snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 observed_at timestamptz not null, recorded_at timestamptz not null default clock_timestamp(),
 foreign key(model_id,model_revision,price_revision) references enterprise_ai_native_model_revision(model_id,model_revision,price_revision),
 unique(operation_id,catalog_revision,catalog_loaded_at,pricing_digest)
);
create index enterprise_ai_native_model_cost_sample_price on enterprise_ai_native_model_cost_sample(model_id,model_revision,price_revision,recorded_at desc,id);
create trigger enterprise_ai_native_model_cost_sample_immutable before update or delete on enterprise_ai_native_model_cost_sample
 for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_native_model_cost_sample_guard() returns trigger language plpgsql as $$
begin
 perform id from enterprise_instance where id=1 for update;
 if not exists(select 1 from enterprise_ai_native_model_intent i join enterprise_ai_native_model_revision n
   on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
  where i.operation_id=new.operation_id and i.send_state='SEND_CLAIMED'
   and (i.model_id,i.model_revision,i.price_revision)=(new.model_id,new.model_revision,new.price_revision)
   and n.deployment_id=new.deployment_id and n.effective_cost_digest=new.declared_cost_digest)
 then raise exception 'native cost sample requires matching original claimed model intent'; end if;
 if new.snapshot->>'schemaVersion' is distinct from 'LITELLM_NATIVE_COST_SAMPLE_V1'
  or new.snapshot->>'scope' is distinct from 'MANAGEMENT_CHANNEL_SAMPLE'
  or new.snapshot->>'catalogId' is distinct from 'litellm-local-cost-map'
  or new.snapshot->>'catalogVersion' is distinct from new.catalog_revision::text
  or new.snapshot->>'catalogSha256' is distinct from new.catalog_sha256::text
  or new.snapshot->>'pricingDigest' is distinct from new.pricing_digest::text
  or (new.snapshot->>'catalogLoadedAt')::timestamptz is distinct from new.catalog_loaded_at
  or new.snapshot->>'currencyEvidence' is distinct from 'UNVERIFIED' or new.snapshot->>'freezeState' is distinct from 'UNVERIFIED'
  or jsonb_typeof(new.snapshot->'pricing') is distinct from 'object'
  or jsonb_typeof(new.snapshot->'undeclaredFields') is distinct from 'array'
  or jsonb_typeof(new.snapshot->'catalogDeclarationMatches') is distinct from 'boolean'
  or jsonb_typeof(new.snapshot->'declaredRatesMatch') is distinct from 'boolean'
 then raise exception 'native cost sample cannot grant qualification or replace its evidence'; end if;
 return new;
end $$;
create trigger enterprise_ai_native_model_cost_sample_guard before insert on enterprise_ai_native_model_cost_sample
 for each row execute function enterprise_ai_native_model_cost_sample_guard();
