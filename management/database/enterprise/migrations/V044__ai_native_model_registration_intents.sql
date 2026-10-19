-- Register an immutable native deployment through the existing operation/outbox, without a secret or serving permission.
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_kind_check;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_kind_check
 check(kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE','MODEL_CHECK','MODEL_ACTIVATE','REVISION_RETIRE','RESOURCE_CLEANUP','MODEL_REGISTER'));
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_phase;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_phase check (
 (execution_backend='LEGACY_PACKAGE' and (
  (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and phase in ('STAGING_SECRET','VERIFYING_SECRET','COMMITTING','CLEANUP')) or
  (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP')) or
  (kind='MODEL_ACTIVATE' and phase in ('VALIDATING','BUILDING','STAGING','VERIFYING','COMMITTING','DRAINING','CLEANUP')) or
  (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP','COMMITTING')) or
  (kind='RESOURCE_CLEANUP' and phase='CLEANUP')))
 or (execution_backend='LITELLM_DB_API' and kind='CREDENTIAL_REPLACE' and
     phase in ('VALIDATING','APPLYING_NATIVE','WAITING_FOR_SECRET','VERIFYING_NATIVE','COMMITTING','CLEANUP'))
 or (execution_backend='LITELLM_DB_API' and kind='MODEL_REGISTER' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE','CLEANUP')));

create table enterprise_ai_native_model_intent (
 operation_id uuid primary key references enterprise_ai_operation(id),
 origin_command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
 actor_id bigint not null check(actor_id>0),
 model_id bigint not null, model_revision bigint not null, price_revision bigint not null,
 expected_model_version bigint not null check(expected_model_version>0),
 specification_version varchar(32) not null check(specification_version='NATIVE_MODEL_SPEC_V1'),
 specification_digest char(64) not null check(specification_digest ~ '^[0-9a-f]{64}$'),
 unique(model_id,model_revision,price_revision),
 foreign key(model_id,model_revision,price_revision) references enterprise_ai_native_model_revision(model_id,model_revision,price_revision),
 version bigint not null default 1 check(version>0),
 send_state varchar(16) not null default 'NOT_STARTED' check(send_state in ('NOT_STARTED','SEND_CLAIMED')),
 send_claim uuid unique, sender_event_id uuid references enterprise_ai_integration_outbox(id), sender_worker_id uuid,
 sender_fence bigint, sender_operation_version bigint,
 sender_command_id varchar(128) references enterprise_command(command_id) deferrable initially deferred,
 sender_actor_id bigint, sender_auth_version bigint, sender_session_ref uuid references enterprise_ai_origin_session(ref),
 claimed_at timestamptz, write_ack_at timestamptz,
 observed_at timestamptz, cancelled_at timestamptz,
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 check((send_state='NOT_STARTED' and send_claim is null and sender_event_id is null and sender_worker_id is null and sender_fence is null
  and sender_operation_version is null and sender_command_id is null and sender_actor_id is null and sender_auth_version is null
  and sender_session_ref is null and claimed_at is null and write_ack_at is null and observed_at is null)
  or (send_state='SEND_CLAIMED' and send_claim is not null and sender_event_id is not null and sender_worker_id is not null and sender_fence>0
   and sender_operation_version>0 and sender_command_id is not null and sender_actor_id>0 and sender_auth_version>0
   and sender_session_ref is not null and claimed_at is not null)),
 check(write_ack_at is null or write_ack_at>=claimed_at), check(observed_at is null or observed_at>=claimed_at)
);
-- The V043 association remains retained through every unknown/cancelled outcome; this function grants no activation or deletion.
create function enterprise_ai_native_model_require_sendable(model bigint,mapping bigint,price bigint,expected_version bigint) returns void language plpgsql as $$
begin
 perform enterprise_ai_revision_require_available(model,mapping);
 if not exists(select 1 from enterprise_ai_native_model_revision n
  join enterprise_ai_model m on m.id=n.model_id
  join enterprise_ai_model_revision r on r.model_id=n.model_id and r.revision=n.model_revision
  join enterprise_ai_provider p on p.id=r.provider_id
  join enterprise_ai_native_model_credential c on (c.model_id,c.model_revision,c.price_revision)=(n.model_id,n.model_revision,n.price_revision)
  join enterprise_ai_native_provider_credential i on i.operation_id=c.credential_operation_id
  join enterprise_ai_operation o on o.id=i.operation_id
  where (n.model_id,n.model_revision,n.price_revision)=(model,mapping,price) and m.version=expected_version
   and r.credential_version is null and r.provider_id=c.provider_id and r.provider_config_version=i.provider_config_version
   and i.provider_id=c.provider_id and i.credential_version=c.credential_version and i.write_ack_at is not null
   and i.send_state='SEND_CLAIMED' and p.state<>'ARCHIVED' and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
   and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
     where (f.provider_id,f.credential_version)=(c.provider_id,c.credential_version)))
 then raise exception 'native model source or current admission is unavailable'; end if;
end $$;
create function enterprise_ai_native_model_intent_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native model intent'; end if;
 perform id from enterprise_instance where id=1 for update;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 if not found or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_REGISTER' or o.target_type<>'MODEL'
  or o.target_id<>new.model_id or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id
  or o.intent->>'modelId' is distinct from new.model_id::text or o.intent->>'modelRevision' is distinct from new.model_revision::text
  or o.intent->>'priceRevision' is distinct from new.price_revision::text or o.intent->>'baseVersion' is distinct from new.expected_model_version::text
  or o.intent->>'secretRef' is not null or o.intent->>'checkId' is not null or o.intent->>'cleanupOf' is not null
  or o.desired_revision is distinct from new.model_revision
  or not exists(select 1 from enterprise_ai_model_revision r join enterprise_ai_native_model_credential c
    on c.model_id=r.model_id and c.model_revision=r.revision where r.model_id=new.model_id and r.revision=new.model_revision
     and c.price_revision=new.price_revision and o.intent->>'providerId'=r.provider_id::text
     and o.intent->>'providerConfigVersion'=r.provider_config_version::text and o.intent->>'credentialVersion'=c.credential_version::text)
 then raise exception 'native model requires matching immutable operation'; end if;
 if tg_op='INSERT' then
  if new.send_state<>'NOT_STARTED' or new.version<>1 or new.write_ack_at is not null or new.observed_at is not null
   or new.cancelled_at is not null then raise exception 'native model starts unsent'; end if;
  perform enterprise_ai_native_model_require_sendable(new.model_id,new.model_revision,new.price_revision,new.expected_model_version);
  if o.cancel_requested then new.cancelled_at:=clock_timestamp(); end if;
  return new;
 end if;
 if (new.operation_id,new.origin_command_id,new.actor_id,new.model_id,new.model_revision,new.price_revision,new.expected_model_version,
    new.specification_version,new.specification_digest,new.created_at) is distinct from
   (old.operation_id,old.origin_command_id,old.actor_id,old.model_id,old.model_revision,old.price_revision,old.expected_model_version,
    old.specification_version,old.specification_digest,old.created_at) or new.version<>old.version+1
 then raise exception 'immutable native model identity'; end if;
 if old.send_state='SEND_CLAIMED' and
  (new.send_state,new.send_claim,new.sender_event_id,new.sender_worker_id,new.sender_fence,new.sender_operation_version,
   new.sender_command_id,new.sender_actor_id,new.sender_auth_version,new.sender_session_ref,new.claimed_at) is distinct from
  (old.send_state,old.send_claim,old.sender_event_id,old.sender_worker_id,old.sender_fence,old.sender_operation_version,
   old.sender_command_id,old.sender_actor_id,old.sender_auth_version,old.sender_session_ref,old.claimed_at)
 then raise exception 'native model send cannot be reclaimed or reset'; end if;
 if old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at then raise exception 'immutable native model ACK'; end if;
 if old.observed_at is not null and (new.observed_at is null or new.observed_at<old.observed_at) then raise exception 'native observation cannot regress'; end if;
 if (old.cancelled_at is not null and new.cancelled_at is distinct from old.cancelled_at)
  or (old.cancelled_at is null and new.cancelled_at is not null and not o.cancel_requested)
 then raise exception 'native model cancellation is irreversible'; end if;
 if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
  if o.cancel_requested or new.cancelled_at is not null or o.state<>'RUNNING' or o.phase<>'APPLYING_NATIVE'
   or o.version<>new.sender_operation_version
   or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
     and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence and e.claimed_operation_version=o.version
     and e.state='CLAIMED' and e.lease_until>clock_timestamp())
   or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
     and s.auth_version=new.sender_auth_version and s.revoked_at is null and s.expires_at>clock_timestamp())
   or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id and new.sender_auth_version=o.actor_auth_version and new.sender_session_ref=o.origin_session_ref
      and not exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version))
    or exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version
     and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id and a.actor_auth_version=new.sender_auth_version
     and a.origin_session_ref=new.sender_session_ref and a.action='RECONCILE'
     and not exists(select 1 from enterprise_ai_operation_authorization later where later.operation_id=o.id and later.operation_version>a.operation_version and later.operation_version<=o.version)))
  then raise exception 'native model send requires current fenced authority'; end if;
  perform enterprise_ai_native_model_require_sendable(new.model_id,new.model_revision,new.price_revision,new.expected_model_version);
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_model_intent_guard before insert or update or delete on enterprise_ai_native_model_intent
 for each row execute function enterprise_ai_native_model_intent_guard();
create function enterprise_ai_native_model_operation_identity_guard() returns trigger language plpgsql as $$
begin
 if old.kind='MODEL_REGISTER' or new.kind='MODEL_REGISTER' then
  if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
      new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
    is distinct from
     (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
      old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at)
   then raise exception 'immutable native model operation identity'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_model_operation_identity_guard before update on enterprise_ai_operation
 for each row execute function enterprise_ai_native_model_operation_identity_guard();
create function enterprise_ai_native_model_receipt_guard() returns trigger language plpgsql as $$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type='AI_NATIVE_MODEL_REGISTER' and c.target=new.model_id::text and c.result->>'operationId'=new.operation_id::text)
 then raise exception 'native model requires its matching committed receipt'; end if;
 return new;
end $$;
create constraint trigger enterprise_ai_native_model_receipt_guard after insert on enterprise_ai_native_model_intent
 deferrable initially deferred for each row execute function enterprise_ai_native_model_receipt_guard();
create or replace function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $$
begin
 if new.execution_backend='LITELLM_DB_API' and not
  ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
   or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id)))
 then raise exception 'native operation requires its matching durable intent'; end if;
 return new;
end $$;
create function enterprise_ai_native_model_cancellation_guard() returns trigger language plpgsql as $$
begin
 if new.kind='MODEL_REGISTER' and new.execution_backend='LITELLM_DB_API' and new.cancel_requested then
  update enterprise_ai_native_model_intent set cancelled_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp()
   where operation_id=new.id and cancelled_at is null;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_model_cancellation_guard after update of cancel_requested on enterprise_ai_operation
 for each row execute function enterprise_ai_native_model_cancellation_guard();
