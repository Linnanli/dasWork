-- Native budget adjustment metadata uses the shared command/preview/operation/outbox. No Java money ledger is introduced.
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_kind_check;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_kind_check
 check(kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE','MODEL_CHECK','MODEL_ACTIVATE','REVISION_RETIRE','RESOURCE_CLEANUP','MODEL_REGISTER','BUDGET_ADJUST'));
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_target_type_check;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_target_type_check
 check(target_type in ('PROVIDER','MODEL','ENTERPRISE','DEPARTMENT','USER'));
alter table enterprise_ai_operation add constraint enterprise_ai_budget_target
 check((kind='BUDGET_ADJUST')=(target_type in ('ENTERPRISE','DEPARTMENT','USER')));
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
 or (execution_backend='LITELLM_DB_API' and kind='MODEL_REGISTER' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE','CLEANUP'))
 or (execution_backend='LITELLM_DB_API' and kind='BUDGET_ADJUST' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE')));
create unique index enterprise_ai_budget_one_active on enterprise_ai_operation(target_type,target_id)
 where kind='BUDGET_ADJUST' and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');

create table enterprise_ai_native_budget_control (
 subject_ref uuid primary key references enterprise_ai_native_subject(id),
 version bigint not null default 1 check(version>0),
 operation_id uuid unique references enterprise_ai_operation(id)
);
insert into enterprise_ai_native_budget_control(subject_ref) select id from enterprise_ai_native_subject where state='VERIFIED';
create function enterprise_ai_native_budget_subject_ready() returns trigger language plpgsql as $$
begin
 if new.state='VERIFIED' then insert into enterprise_ai_native_budget_control(subject_ref) values(new.id) on conflict do nothing; end if;
 return new;
end $$;
create trigger enterprise_ai_native_budget_subject_ready after update of state on enterprise_ai_native_subject
 for each row execute function enterprise_ai_native_budget_subject_ready();
create function enterprise_ai_native_budget_control_guard() returns trigger language plpgsql as $$
begin
 perform id from enterprise_instance where id=1 for update;
 if tg_op='DELETE' then raise exception 'retained budget control'; end if;
 if tg_op='INSERT' then
  if new.version<>1 or new.operation_id is not null or not exists(select 1 from enterprise_ai_native_subject s where s.id=new.subject_ref and s.state='VERIFIED')
   then raise exception 'budget control starts with a verified subject'; end if;
 else
  if new.subject_ref<>old.subject_ref or new.version<>old.version+1 or new.operation_id is null or new.operation_id is not distinct from old.operation_id
   or exists(select 1 from enterprise_ai_operation o where o.id=old.operation_id and o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
   or not exists(select 1 from enterprise_ai_operation o join enterprise_ai_native_subject s on s.id=new.subject_ref
    where o.id=new.operation_id and o.kind='BUDGET_ADJUST' and o.execution_backend='LITELLM_DB_API' and o.state='ACCEPTED'
      and o.target_type=(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end) and o.target_id=s.subject_id
      and o.intent->>'baseVersion'=old.version::text)
   then raise exception 'budget control requires its next original operation'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_budget_control_guard before insert or update or delete on enterprise_ai_native_budget_control
 for each row execute function enterprise_ai_native_budget_control_guard();

create table enterprise_ai_native_budget_intent (
 operation_id uuid primary key references enterprise_ai_operation(id),
 origin_command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
 actor_id bigint not null check(actor_id>0), preview_id uuid not null references enterprise_ai_impact_preview(id),
 subject_ref uuid not null references enterprise_ai_native_subject(id),
 expected_version bigint not null check(expected_version>0), organization_version bigint not null check(organization_version>0),
 business_versions jsonb not null check(jsonb_typeof(business_versions)='array'),
 budget_action varchar(8) not null check(budget_action in ('LIMIT','REMOVE')),
 amount numeric(38,18), check((budget_action='LIMIT' and amount is not null and amount>0) or (budget_action='REMOVE' and amount is null)),
 version bigint not null default 1 check(version>0),
 send_state varchar(16) not null default 'NOT_STARTED' check(send_state in ('NOT_STARTED','SEND_CLAIMED')),
 send_claim uuid unique, sender_event_id uuid references enterprise_ai_integration_outbox(id), sender_worker_id uuid,
 sender_fence bigint, sender_operation_version bigint, sender_command_id varchar(128) references enterprise_command(command_id) deferrable initially deferred,
 sender_actor_id bigint, sender_auth_version bigint, sender_session_ref uuid references enterprise_ai_origin_session(ref),
 baseline jsonb, claimed_at timestamptz, write_ack_at timestamptz, observed_at timestamptz, checked_at timestamptz,
 last_check_state varchar(8) not null default 'UNKNOWN' check(last_check_state in ('UNKNOWN','MATCHED')),
 created_at timestamptz not null default clock_timestamp(),
 check((send_state='NOT_STARTED' and send_claim is null and sender_event_id is null and sender_worker_id is null and sender_fence is null
  and sender_operation_version is null and sender_command_id is null and sender_actor_id is null and sender_auth_version is null
  and sender_session_ref is null and baseline is null and claimed_at is null and write_ack_at is null and observed_at is null and checked_at is null and last_check_state='UNKNOWN')
  or (send_state='SEND_CLAIMED' and send_claim is not null and sender_event_id is not null and sender_worker_id is not null and sender_fence>0
   and sender_operation_version>0 and sender_command_id is not null and sender_actor_id>0 and sender_auth_version>0
   and sender_session_ref is not null and claimed_at is not null and jsonb_typeof(baseline)='object')),
 check(write_ack_at is null or write_ack_at>=claimed_at), check(observed_at is null or observed_at>=claimed_at),
 check(checked_at is null or checked_at>=claimed_at), check(last_check_state<>'MATCHED' or observed_at is not null)
);
create function enterprise_ai_native_budget_intent_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype; s enterprise_ai_native_subject%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native budget intent'; end if;
 perform id from enterprise_instance where id=1 for update;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 select * into s from enterprise_ai_native_subject where id=new.subject_ref;
 if o.id is null or s.id is null or s.state<>'VERIFIED' or o.kind<>'BUDGET_ADJUST' or o.execution_backend<>'LITELLM_DB_API'
  or o.target_type<>(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end) or o.target_id<>s.subject_id
  or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id or o.intent->>'baseVersion' is distinct from new.expected_version::text
  or (s.subject_type='ORGANIZATION' and new.budget_action<>'LIMIT')
 then raise exception 'budget intent requires its immutable operation and subject'; end if;
 if tg_op='INSERT' then
  if new.send_state<>'NOT_STARTED' or new.version<>1 or not exists(select 1 from enterprise_ai_native_budget_control c
   where c.subject_ref=s.id and c.operation_id=o.id and c.version=new.expected_version+1)
   or not exists(select 1 from enterprise_ai_impact_preview p where p.id=new.preview_id and p.actor_id=new.actor_id
     and p.action='BUDGET_ADJUST' and p.target_id=o.target_type||':'||o.target_id and p.expires_at>clock_timestamp()
     and p.request->>'expectedVersion'=new.expected_version::text
     and p.request->'proposed'->>'budgetAction'=new.budget_action
     and (p.request->'proposed'->>'budgetAmount')::numeric is not distinct from new.amount)
   then raise exception 'budget intent starts unsent with its reserved version'; end if;
  return new;
 end if;
 if (to_jsonb(new)-array['version','send_state','send_claim','sender_event_id','sender_worker_id','sender_fence','sender_operation_version',
      'sender_command_id','sender_actor_id','sender_auth_version','sender_session_ref','baseline','claimed_at','write_ack_at','observed_at','checked_at','last_check_state'])
   is distinct from
    (to_jsonb(old)-array['version','send_state','send_claim','sender_event_id','sender_worker_id','sender_fence','sender_operation_version',
      'sender_command_id','sender_actor_id','sender_auth_version','sender_session_ref','baseline','claimed_at','write_ack_at','observed_at','checked_at','last_check_state'])
  or new.version<>old.version+1 then raise exception 'immutable budget adjustment identity'; end if;
 if old.send_state='SEND_CLAIMED' and
  (new.send_state,new.send_claim,new.sender_event_id,new.sender_worker_id,new.sender_fence,new.sender_operation_version,
   new.sender_command_id,new.sender_actor_id,new.sender_auth_version,new.sender_session_ref,new.baseline,new.claimed_at) is distinct from
  (old.send_state,old.send_claim,old.sender_event_id,old.sender_worker_id,old.sender_fence,old.sender_operation_version,
   old.sender_command_id,old.sender_actor_id,old.sender_auth_version,old.sender_session_ref,old.baseline,old.claimed_at)
  then raise exception 'budget send claim cannot be released, rebound or replayed'; end if;
 if old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at then raise exception 'immutable budget ACK'; end if;
 if old.observed_at is not null and (new.observed_at is null or new.observed_at<old.observed_at) then raise exception 'budget observation cannot regress'; end if;
 if old.checked_at is not null and (new.checked_at is null or new.checked_at<old.checked_at) then raise exception 'budget check cannot regress'; end if;
 if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
  if o.cancel_requested or o.state<>'RUNNING' or o.phase<>'APPLYING_NATIVE' or o.version<>new.sender_operation_version
   or new.sender_command_id<>o.origin_command_id or new.sender_actor_id<>o.actor_id or new.sender_auth_version<>o.actor_auth_version
   or new.sender_session_ref<>o.origin_session_ref
   or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
    and e.event_type='EXECUTE' and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence
    and e.claimed_operation_version=o.version and e.state='CLAIMED' and e.lease_until>clock_timestamp())
   or not exists(select 1 from enterprise_ai_origin_session a where a.ref=new.sender_session_ref and a.actor_id=new.sender_actor_id
    and a.auth_version=new.sender_auth_version and a.revoked_at is null and a.expires_at>clock_timestamp())
   or not exists(select 1 from enterprise_ai_native_budget_control c where c.subject_ref=s.id and c.operation_id=o.id and c.version=new.expected_version+1)
   or not (new.baseline ?& array['budgetId','resetAt','duration','minimumSpend','observedAt'])
   or new.baseline->>'resetAt' is null or new.baseline->>'observedAt' is null
   or new.baseline->>'budgetId' is distinct from s.budget_id or new.baseline->>'duration' is distinct from '1mo'
   or (new.baseline->>'resetAt')::timestamptz<=clock_timestamp()
   or (new.baseline->>'resetAt')::timestamptz is distinct from (date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'
   or (new.baseline->>'observedAt')::timestamptz<clock_timestamp()-interval '30 seconds'
   or (new.baseline->>'observedAt')::timestamptz>clock_timestamp()+interval '5 seconds'
   or (new.baseline->>'minimumSpend')::numeric<0
   or new.baseline-array['budgetId','resetAt','duration','minimumSpend','observedAt']<>'{}'::jsonb
   then raise exception 'budget first send requires current fenced authority and unchanged future cycle'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_budget_intent_guard before insert or update or delete on enterprise_ai_native_budget_intent
 for each row execute function enterprise_ai_native_budget_intent_guard();
create function enterprise_ai_native_budget_receipt_guard() returns trigger language plpgsql as $$
begin
 if not exists(select 1 from enterprise_command c join enterprise_ai_native_subject s on s.id=new.subject_ref
  where c.command_id=new.origin_command_id and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_BUDGET_ADJUST'
   and c.target=(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end)||':'||s.subject_id
   and c.result->>'operationId'=new.operation_id::text)
 then raise exception 'budget intent requires its matching committed receipt'; end if;
 return new;
end $$;
create constraint trigger enterprise_ai_native_budget_receipt_guard after insert on enterprise_ai_native_budget_intent
 deferrable initially deferred for each row execute function enterprise_ai_native_budget_receipt_guard();
create or replace function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $$
begin
 if new.execution_backend='LITELLM_DB_API' and not
  ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
   or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id))
   or (new.kind='BUDGET_ADJUST' and exists(select 1 from enterprise_ai_native_budget_intent i where i.operation_id=new.id)))
 then raise exception 'native operation requires its matching durable intent'; end if;
 return new;
end $$;
