-- Native provider secrets are held only by LiteLLM. This table retains irreversible intent and single-send evidence.
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_phase;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_phase check (
 (execution_backend='LEGACY_PACKAGE' and (
  (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and phase in ('STAGING_SECRET','VERIFYING_SECRET','COMMITTING','CLEANUP')) or
  (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP')) or
  (kind='MODEL_ACTIVATE' and phase in ('VALIDATING','BUILDING','STAGING','VERIFYING','COMMITTING','DRAINING','CLEANUP')) or
  (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP','COMMITTING')) or
  (kind='RESOURCE_CLEANUP' and phase='CLEANUP')))
 or (execution_backend='LITELLM_DB_API' and kind='CREDENTIAL_REPLACE' and
     phase in ('VALIDATING','APPLYING_NATIVE','WAITING_FOR_SECRET','VERIFYING_NATIVE','COMMITTING','CLEANUP')));
create function enterprise_ai_operation_backend_guard() returns trigger language plpgsql as $$
begin
 if new.execution_backend is distinct from old.execution_backend then raise exception 'immutable AI execution backend'; end if;
 return new;
end $$;
create trigger enterprise_ai_operation_backend_guard before update on enterprise_ai_operation
 for each row execute function enterprise_ai_operation_backend_guard();
-- Freezing the legacy encrypted volume must not block a native credential intent.
drop trigger enterprise_ai_secret_operation_maintenance on enterprise_ai_operation;
create trigger enterprise_ai_secret_operation_maintenance before insert on enterprise_ai_operation
 for each row when (new.execution_backend='LEGACY_PACKAGE' and new.kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE'))
 execute function enterprise_ai_secret_maintenance_guard();
alter table enterprise_ai_operation_authorization drop constraint enterprise_ai_operation_authorization_action_check;
alter table enterprise_ai_operation_authorization add constraint enterprise_ai_operation_authorization_action_check
 check(action in ('RECONCILE','RETRY','CLEANUP','RESUBMIT_SECRET'));
create or replace function enterprise_ai_authorization_receipt_guard() returns trigger language plpgsql as $$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.command_id and c.actor_id=new.actor_id
  and c.target=new.operation_id::text and c.result->>'operationId'=new.operation_id::text and
  ((new.action in ('RECONCILE','RETRY','CLEANUP') and c.command_type='AI_OPERATION_RECOVER') or
   (new.action='RESUBMIT_SECRET' and c.command_type='AI_NATIVE_CREDENTIAL_RESUBMIT' and exists(
    select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.execution_backend='LITELLM_DB_API'
     and o.kind='CREDENTIAL_REPLACE')))) then raise exception 'AI recovery authority requires its matching committed receipt'; end if;
 return new;
end $$;
create table enterprise_ai_native_provider_credential (
 operation_id uuid primary key references enterprise_ai_operation(id),
 enterprise_id smallint not null default 1 references enterprise_instance(id) check(enterprise_id=1),
 origin_command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
 actor_id bigint not null check(actor_id>0), provider_id bigint not null references enterprise_ai_provider(id),
 credential_version bigint not null check(credential_version>0), base_credential_version bigint check(base_credential_version>0),
 provider_config_version bigint not null check(provider_config_version>0), expected_provider_version bigint not null check(expected_provider_version>0),
 preview_id uuid not null references enterprise_ai_impact_preview(id),
 field_plan jsonb not null check(field_plan='[{"name":"apiKey","action":"REPLACE"}]'::jsonb),
 content_hmac char(64) not null check(content_hmac ~ '^[0-9a-f]{64}$'), content_key_id varchar(64) not null,
 content_algorithm varchar(32) not null check(content_algorithm='HMAC_SHA256'),
 content_canonical_version varchar(64) not null check(content_canonical_version='NATIVE_SECRET_CONTENT_V1'),
 native_name text generated always as ('dw-provider-'||provider_id||'-c'||credential_version) stored unique,
 version bigint not null default 1 check(version>0),
 send_state varchar(16) not null default 'NOT_STARTED' check(send_state in ('NOT_STARTED','SEND_CLAIMED')),
 send_claim uuid unique, sender_command_id varchar(128) references enterprise_command(command_id) deferrable initially deferred,
 sender_actor_id bigint, sender_session_ref uuid references enterprise_ai_origin_session(ref), claimed_at timestamptz,
 write_ack_at timestamptz, observed_presence varchar(16) not null default 'UNKNOWN' check(observed_presence in ('UNKNOWN','PRESENT','ABSENT')),
 observed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(provider_id,credential_version), foreign key(provider_id,provider_config_version) references enterprise_ai_provider_config_revision(provider_id,revision),
 check((send_state='NOT_STARTED' and send_claim is null and sender_command_id is null and sender_actor_id is null and sender_session_ref is null
        and claimed_at is null and write_ack_at is null and observed_at is null and observed_presence='UNKNOWN') or
       (send_state='SEND_CLAIMED' and send_claim is not null and sender_command_id is not null and sender_actor_id is not null
        and sender_session_ref is not null and claimed_at is not null)),
 check((observed_at is null and observed_presence='UNKNOWN') or (observed_at is not null and observed_presence in ('PRESENT','ABSENT'))),
 check(write_ack_at is null or write_ack_at>=claimed_at), check(observed_at is null or observed_at>=claimed_at)
);
create function enterprise_ai_native_provider_credential_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native credential intent'; end if;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 if not found or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'CREDENTIAL_REPLACE' or o.target_type<>'PROVIDER'
  or o.target_id<>new.provider_id or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id
  or o.instance_id<>new.enterprise_id or o.intent->>'providerId' is distinct from new.provider_id::text
  or o.intent->>'credentialVersion' is distinct from new.credential_version::text
  or o.intent->>'providerConfigVersion' is distinct from new.provider_config_version::text
  or o.intent->>'baseVersion' is distinct from new.expected_provider_version::text
  or o.intent->>'secretRef' is not null or o.intent->>'cleanupOf' is not null
  then raise exception 'native credential requires matching immutable native operation'; end if;
 if tg_op='INSERT' then
  if new.send_state<>'NOT_STARTED' or new.version<>1 then raise exception 'native credential starts unsent'; end if;
  return new;
 end if;
 if (new.operation_id,new.enterprise_id,new.origin_command_id,new.actor_id,new.provider_id,new.credential_version,
     new.base_credential_version,new.provider_config_version,new.expected_provider_version,new.preview_id,new.field_plan,
     new.content_hmac,new.content_key_id,new.content_algorithm,new.content_canonical_version,new.created_at)
  is distinct from
    (old.operation_id,old.enterprise_id,old.origin_command_id,old.actor_id,old.provider_id,old.credential_version,
     old.base_credential_version,old.provider_config_version,old.expected_provider_version,old.preview_id,old.field_plan,
     old.content_hmac,old.content_key_id,old.content_algorithm,old.content_canonical_version,old.created_at)
  or new.version<>old.version+1 then raise exception 'immutable native credential identity'; end if;
 if old.send_state='SEND_CLAIMED' and (new.send_state,new.send_claim,new.sender_command_id,new.sender_actor_id,new.sender_session_ref,new.claimed_at)
  is distinct from (old.send_state,old.send_claim,old.sender_command_id,old.sender_actor_id,old.sender_session_ref,old.claimed_at)
  then raise exception 'native send cannot be reclaimed or reset'; end if;
 if old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at then raise exception 'immutable native write ACK'; end if;
 if old.observed_at is not null and (new.observed_at is null or new.observed_at<old.observed_at) then raise exception 'native observation cannot regress'; end if;
 if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
  if o.cancel_requested or o.state not in ('ACCEPTED','RUNNING') or o.phase<>'APPLYING_NATIVE'
   or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
     and s.revoked_at is null and s.expires_at>clock_timestamp())
   or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id and new.sender_session_ref=o.origin_session_ref)
    or exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version=o.version
     and a.action='RESUBMIT_SECRET' and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id and a.origin_session_ref=new.sender_session_ref))
   then raise exception 'native send requires current, uncancelled authority'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_provider_credential_guard before insert or update or delete on enterprise_ai_native_provider_credential
 for each row execute function enterprise_ai_native_provider_credential_guard();
create function enterprise_ai_native_provider_credential_receipt_guard() returns trigger language plpgsql as $$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type='AI_NATIVE_CREDENTIAL_REPLACE' and c.target=new.provider_id::text and c.result->>'operationId'=new.operation_id::text)
  then raise exception 'native credential requires matching committed receipt'; end if;
 return new;
end $$;
create constraint trigger enterprise_ai_native_provider_credential_receipt_guard after insert on enterprise_ai_native_provider_credential
 deferrable initially deferred for each row execute function enterprise_ai_native_provider_credential_receipt_guard();
create function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $$
begin
 if new.execution_backend='LITELLM_DB_API' and not exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id)
  then raise exception 'native credential operation requires its durable intent'; end if;
 return new;
end $$;
create constraint trigger enterprise_ai_native_operation_intent_guard after insert on enterprise_ai_operation
 deferrable initially deferred for each row execute function enterprise_ai_native_operation_intent_guard();
