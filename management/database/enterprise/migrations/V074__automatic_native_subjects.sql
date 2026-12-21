-- Pending identity survives a retry with a fresh command or import batch.
alter table enterprise_ai_native_subject
    add column creation_key varchar(128),
    drop constraint enterprise_ai_native_subject_check2,
    add constraint enterprise_ai_native_organization_identity check (
        subject_type <> 'ORGANIZATION' or (subject_id = 1 and native_id = organization_id)
    );
create unique index enterprise_ai_pending_creation on enterprise_ai_native_subject(instance_id,subject_type,creation_key)
    where state='PLANNED' and creation_key is not null;

-- A public setup may resume only with the original administrator's password.
alter table enterprise_instance add column setup_password_hash text
    check (setup_password_hash is null or state='NOT_INITIALIZED');

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_budget_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype; s enterprise_ai_native_subject%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native budget intent'; end if;
 perform id from enterprise_instance where id=1 for update;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 select * into s from enterprise_ai_native_subject where id=new.subject_ref;
 if o.id is null or s.id is null or s.state<>'VERIFIED' or o.kind<>'BUDGET_ADJUST' or o.execution_backend<>'LITELLM_DB_API'
  or o.target_type<>(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end) or o.target_id<>s.subject_id
  or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id or o.intent->>'baseVersion' is distinct from new.expected_version::text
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
end $function$;

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_write_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op='DELETE' then raise exception 'retained native write'; end if;
    if tg_op='INSERT' then
        if new.state<>'NOT_STARTED' or new.version<>1 then raise exception 'native write requires original unsent intent'; end if;
        if not exists(select 1 from enterprise_ai_native_subject s where s.id=new.subject_ref and s.state='PLANNED'
            and (new.action='CREATE_ENTITY' or (new.action='CREATE_BUDGET' and s.subject_type<>'USER') or (new.action='CREATE_TEAM' and s.subject_type='DEPARTMENT'))) then
            raise exception 'native write action differs from original subject';
        end if;
    else
        -- Only the send owner can release a request known not to have executed.
        if old.state='SEND_CLAIMED' and new.state='NOT_STARTED' and new.version=old.version+1
            and (to_jsonb(new)-array['state','version','claimed_at'])=(to_jsonb(old)-array['state','version','claimed_at'])
            then return new; end if;
        if (to_jsonb(new)-array['state','version','claimed_at','observed_at'])<>(to_jsonb(old)-array['state','version','claimed_at','observed_at'])
            or new.version<>old.version+1 or old.state='OBSERVED'
            or not ((old.state='NOT_STARTED' and new.state='SEND_CLAIMED') or
                    (old.state='SEND_CLAIMED' and new.state in ('OBSERVED','UNKNOWN')) or (old.state='UNKNOWN' and new.state='OBSERVED'))
            or (old.claimed_at is not null and new.claimed_at is distinct from old.claimed_at) then
            raise exception 'native send claim cannot repeat or change original intent';
        end if;
        if new.state='OBSERVED' and (new.observed_at>clock_timestamp() or new.observed_at<clock_timestamp()-interval '10 seconds') then raise exception 'observation must use current database time'; end if;
        if new.state='SEND_CLAIMED' and (new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'native send claim must use current database time';
        end if;
    end if;
    return new;
end $function$;
