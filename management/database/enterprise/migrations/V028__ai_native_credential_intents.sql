-- PENDING preparation is temporal ownership only; admission still requires ACTIVE and all current authority.
create or replace function enterprise_ai_binding_lease_guard() returns trigger language plpgsql as $$
declare context record;
begin
    if tg_op='DELETE' then raise exception 'retained binding lease'; end if;
    if tg_op='INSERT' then
        if new.state<>'LIVE' or new.sequence<>1 or new.renewed_at<>new.issued_at or new.issued_at>clock_timestamp()
            or new.issued_at<clock_timestamp()-interval '10 seconds' then raise exception 'lease must originate from current PG time'; end if;
    else
        if (to_jsonb(new)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])<>
            (to_jsonb(old)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])
            or new.sequence<>old.sequence+1 or old.state<>'LIVE' then raise exception 'immutable or terminal binding lease'; end if;
        if new.state='LIVE' then
            if old.expires_at<=clock_timestamp() or new.renewed_at<=old.renewed_at
                or new.renewed_at>clock_timestamp() or new.renewed_at<clock_timestamp()-interval '10 seconds'
                or new.expires_at<=old.expires_at then raise exception 'expired lease cannot be revived'; end if;
        elsif new.renewed_at<>old.renewed_at or new.expires_at<>old.expires_at or new.policy_epoch<>old.policy_epoch then
            raise exception 'revocation cannot change original lease interval';
        elsif new.state='EXPIRED' and old.expires_at>clock_timestamp() then raise exception 'live lease cannot be marked expired';
        elsif new.state='REVOKED' and (new.revoked_at>clock_timestamp() or new.revoked_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'revocation must use PG time';
        end if;
    end if;
    if new.state='LIVE' then
        select b.task_id,b.generation,g.session_ref,g.execution_instance_id,b.state binding_state,g.state generation_state,t.state task_state,c.policy_epoch
            into context from enterprise_ai_binding b join enterprise_ai_generation g using(task_id,generation)
            join enterprise_ai_task t on t.id=b.task_id cross join enterprise_ai_control_state c where b.id=new.binding_id and c.instance_id=1;
        if not found or context.task_id<>new.task_id or context.generation<>new.generation or context.session_ref<>new.session_ref
            or context.execution_instance_id<>new.execution_instance_id or context.binding_state not in ('PENDING','ACTIVE')
            or context.generation_state not in ('READY','RUNNING') or context.task_state not in ('READY','RUNNING')
            or context.policy_epoch<>new.policy_epoch then raise exception 'binding lease owner or current context differs'; end if;
    end if;
    return new;
end $$;

create table enterprise_ai_native_credential (
 id uuid primary key,
 binding_id uuid not null,
 lease_id uuid not null,
 task_id uuid not null,
 generation bigint not null,
 session_ref uuid not null,
 execution_instance_id uuid not null,
 route varchar(80) not null check(route ~ '^m-[1-9][0-9]*-r-[1-9][0-9]*$'),
 protocol varchar(16) not null check(protocol in ('RESPONSES','CHAT')),
 key_alias varchar(64) not null unique,
 delivery_id uuid not null unique,
 state varchar(16) not null default 'ISSUING' check(state in ('ISSUING','ISSUE_UNKNOWN','ACTIVE','REVOKED','EXPIRED')),
 version bigint not null default 1 check(version>0),
 send_started_at timestamptz,
 native_fingerprint char(64) unique check(native_fingerprint ~ '^[0-9a-f]{64}$'),
 native_expires_at timestamptz,
 cleanup_state varchar(16) not null default 'NOT_REQUESTED' check(cleanup_state in ('NOT_REQUESTED','PENDING','CONFIRMED')),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(lease_id,binding_id,task_id,generation) references enterprise_ai_binding_lease(id,binding_id,task_id,generation),
 check(key_alias='dw-credential-'||id::text),
 check((native_fingerprint is null)=(native_expires_at is null)),
 check(state<>'ACTIVE' or (send_started_at is not null and native_expires_at<=send_started_at+interval '310 seconds')),
 check(state<>'ISSUING' or (send_started_at is null and native_fingerprint is null and cleanup_state='NOT_REQUESTED')),
 check(state<>'ISSUE_UNKNOWN' or send_started_at is not null),
 check(state<>'ACTIVE' or (native_fingerprint is not null and cleanup_state='NOT_REQUESTED')),
 check(state not in ('REVOKED','EXPIRED') or cleanup_state in ('PENDING','CONFIRMED')),
 unique(id,delivery_id,session_ref,execution_instance_id)
);
create table enterprise_ai_native_delivery (
 id uuid primary key,
 credential_id uuid not null unique,
 session_ref uuid not null,
 execution_instance_id uuid not null,
 ciphertext_hash char(64) not null check(ciphertext_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null,
 state varchar(16) not null default 'AVAILABLE' check(state in ('AVAILABLE','CLAIMING','CLAIMED','INVALIDATED')),
 claim_nonce uuid,
 claim_started_at timestamptz,
 claimed_at timestamptz,
 version bigint not null default 1 check(version>0),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(credential_id,id,session_ref,execution_instance_id) references enterprise_ai_native_credential(id,delivery_id,session_ref,execution_instance_id),
 check(expires_at>created_at and expires_at<=created_at+interval '30 seconds'),
 check((claim_nonce is null)=(claim_started_at is null)),
 check(state not in ('CLAIMING','CLAIMED') or claim_nonce is not null),
 check(state<>'CLAIMED' or claimed_at is not null),
 check(claimed_at is null or state in ('CLAIMED','INVALIDATED'))
);
create table enterprise_ai_native_credential_event (
 credential_id uuid not null references enterprise_ai_native_credential(id),
 version bigint not null,
 state varchar(16) not null,
 cleanup_state varchar(16) not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(credential_id,version)
);
create table enterprise_ai_native_delivery_event (
 delivery_id uuid not null references enterprise_ai_native_delivery(id),
 version bigint not null,
 state varchar(16) not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(delivery_id,version)
);
create trigger enterprise_ai_native_credential_control before insert or update on enterprise_ai_native_credential for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_delivery_control before insert or update on enterprise_ai_native_delivery for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_credential_event_immutable before update or delete on enterprise_ai_native_credential_event for each row execute function enterprise_ai_reject_snapshot_mutation();
create trigger enterprise_ai_native_delivery_event_immutable before update or delete on enterprise_ai_native_delivery_event for each row execute function enterprise_ai_reject_snapshot_mutation();

create function enterprise_ai_native_credential_guard() returns trigger language plpgsql as $$
declare owner record;
begin
 if tg_op='DELETE' then raise exception 'retained native credential'; end if;
 if tg_op='INSERT' then
  if new.state<>'ISSUING' or new.version<>1 or new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds' then raise exception 'invalid initial credential intent'; end if;
 else
  if (to_jsonb(new)-array['state','version','send_started_at','native_fingerprint','native_expires_at','cleanup_state'])<>(to_jsonb(old)-array['state','version','send_started_at','native_fingerprint','native_expires_at','cleanup_state'])
   or new.version<>old.version+1 or (old.send_started_at is not null and new.send_started_at is distinct from old.send_started_at)
   or (old.native_fingerprint is not null and (new.native_fingerprint is distinct from old.native_fingerprint or new.native_expires_at is distinct from old.native_expires_at)) then raise exception 'immutable credential owner or native evidence'; end if;
  if not ((old.state='ISSUING' and new.state in ('ISSUE_UNKNOWN','REVOKED')) or (old.state='ISSUE_UNKNOWN' and new.state in ('ACTIVE','REVOKED'))
   or (old.state='ACTIVE' and new.state in ('REVOKED','EXPIRED')) or (old.state in ('REVOKED','EXPIRED') and new.state=old.state and old.cleanup_state='PENDING')) then raise exception 'credential transition cannot revive or repeat create'; end if;
  if old.send_started_at is null and new.send_started_at is not null and (new.state<>'ISSUE_UNKNOWN' or new.send_started_at>clock_timestamp() or new.send_started_at<clock_timestamp()-interval '10 seconds') then raise exception 'send intent must precede the single side effect'; end if;
  if new.cleanup_state='CONFIRMED' and new.native_fingerprint is null and new.send_started_at is not null then raise exception 'unknown send cannot be declared absent'; end if;
 end if;
 if tg_op='INSERT' or new.state='ACTIVE' then
  select l.*,b.state binding_state,b.model_id,b.model_revision from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.id=new.lease_id into owner;
  if not found or owner.binding_id<>new.binding_id or owner.task_id<>new.task_id or owner.generation<>new.generation or owner.session_ref<>new.session_ref
   or owner.execution_instance_id<>new.execution_instance_id or owner.state<>'LIVE' or owner.expires_at<=clock_timestamp()
   or owner.binding_state not in ('PENDING','ACTIVE') or new.route<>'m-'||owner.model_id||'-r-'||owner.model_revision then raise exception 'credential differs from original temporal owner'; end if;
  if new.state='ACTIVE' and (owner.binding_state<>'ACTIVE' or new.native_expires_at<=clock_timestamp() or not exists(select 1 from enterprise_ai_native_delivery d where d.id=new.delivery_id and d.credential_id=new.id and d.state='AVAILABLE' and d.expires_at>clock_timestamp() and d.expires_at<=least(new.native_expires_at,owner.expires_at))) then raise exception 'credential activation needs original bounded delivery'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_credential_identity before insert or update or delete on enterprise_ai_native_credential for each row execute function enterprise_ai_native_credential_guard();

create function enterprise_ai_native_delivery_guard() returns trigger language plpgsql as $$
begin
 if tg_op='DELETE' then raise exception 'retained native delivery'; end if;
 if tg_op='INSERT' then
  if new.state<>'AVAILABLE' or new.version<>1 or new.claim_nonce is not null or new.claimed_at is not null or new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds' then raise exception 'invalid original delivery'; end if;
 else
  if (to_jsonb(new)-array['state','version','claim_nonce','claim_started_at','claimed_at'])<>(to_jsonb(old)-array['state','version','claim_nonce','claim_started_at','claimed_at']) or new.version<>old.version+1
   or (old.claim_nonce is not null and (new.claim_nonce is distinct from old.claim_nonce or new.claim_started_at is distinct from old.claim_started_at))
   or (old.claimed_at is not null and new.claimed_at is distinct from old.claimed_at) then raise exception 'immutable delivery owner or original expiry'; end if;
  if not ((old.state='AVAILABLE' and new.state in ('CLAIMING','INVALIDATED')) or (old.state='CLAIMING' and new.state in ('CLAIMED','INVALIDATED')) or (old.state='CLAIMED' and new.state='INVALIDATED')) then raise exception 'one-time delivery cannot reopen'; end if;
  if new.state='CLAIMING' and (old.expires_at<=clock_timestamp() or new.claim_started_at>clock_timestamp() or new.claim_started_at<clock_timestamp()-interval '10 seconds') then raise exception 'invalid or expired claim'; end if;
  if new.state='CLAIMED' and (new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '10 seconds' or new.expires_at<=clock_timestamp()) then raise exception 'invalid or expired confirmation'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_delivery_identity before insert or update or delete on enterprise_ai_native_delivery for each row execute function enterprise_ai_native_delivery_guard();

create function enterprise_ai_native_event_guard() returns trigger language plpgsql as $$
begin
 if tg_table_name='enterprise_ai_native_credential_event' then
  if not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.version=new.version and c.state=new.state and c.cleanup_state=new.cleanup_state) then raise exception 'credential event differs from current transition'; end if;
 else
  if not exists(select 1 from enterprise_ai_native_delivery d where d.id=new.delivery_id and d.version=new.version and d.state=new.state) then raise exception 'delivery event differs from current transition'; end if;
 end if;
 return new;
end $$;
create trigger enterprise_ai_native_credential_event_guard before insert on enterprise_ai_native_credential_event for each row execute function enterprise_ai_native_event_guard();
create trigger enterprise_ai_native_delivery_event_guard before insert on enterprise_ai_native_delivery_event for each row execute function enterprise_ai_native_event_guard();

create function enterprise_ai_native_history_guard() returns trigger language plpgsql as $$
begin
 if tg_table_name='enterprise_ai_native_credential' then
  if not exists(select 1 from enterprise_ai_native_credential_event e where e.credential_id=new.id and e.version=new.version and e.state=new.state and e.cleanup_state=new.cleanup_state)
   or (select count(*) from enterprise_ai_native_credential_event e where e.credential_id=new.id and e.version<=new.version)<>new.version then raise exception 'incomplete native credential history'; end if;
 else
  if not exists(select 1 from enterprise_ai_native_delivery_event e where e.delivery_id=new.id and e.version=new.version and e.state=new.state)
   or (select count(*) from enterprise_ai_native_delivery_event e where e.delivery_id=new.id and e.version<=new.version)<>new.version then raise exception 'incomplete native delivery history'; end if;
 end if;
 return null;
end $$;
create constraint trigger enterprise_ai_native_credential_history after insert or update on enterprise_ai_native_credential deferrable initially deferred for each row execute function enterprise_ai_native_history_guard();
create constraint trigger enterprise_ai_native_delivery_history after insert or update on enterprise_ai_native_delivery deferrable initially deferred for each row execute function enterprise_ai_native_history_guard();
