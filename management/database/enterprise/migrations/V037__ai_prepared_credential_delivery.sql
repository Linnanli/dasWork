-- A prepared Desktop credential can be delivered before turn/start. Key creation does not activate its binding.
-- This retained-source check is not an independent runtime/model qualification issuer or a dispatch permit.
-- Initial lease construction precedes the original receipt; V036 deferred constraints require that complete immutable receipt at commit.
create function enterprise_ai_prepared_credential_source_is_current(binding uuid) returns boolean language sql volatile as $$
    with moment as materialized(select clock_timestamp() now)
    select exists(
        select 1 from enterprise_ai_generation_preparation p
        join enterprise_ai_generation g using(task_id,generation)
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_desktop_task_owner o on o.task_id=p.task_id
        join enterprise_ai_binding b on b.id=p.binding_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join sys_user u on u.user_id=s.actor_id
        join enterprise_ai_desktop_identity i on i.instance_id=s.instance_id
        join enterprise_ai_model m on m.id=g.model_id
        join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
        join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
        join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
        join enterprise_ai_task_generation_clock timer on timer.task_id=p.task_id and timer.generation=p.generation
        cross join enterprise_ai_control_state control cross join moment
        where p.binding_id=binding and control.instance_id=1
        and g.state='PREPARED' and g.native_turn_id is null and g.thread_id=pointer.native_thread_id
        and b.task_id=p.task_id and b.generation=p.generation and b.model_id=g.model_id and b.model_revision=g.model_revision and b.state='PENDING' and b.purpose='BUSINESS'
        and t.state='READY' and t.version=p.task_version and o.actor_id=p.runtime_actor_id
        and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null and u.auth_version=s.auth_version
        and e.session_ref=s.ref and e.id=g.execution_instance_id and g.session_ref=s.ref and e.expires_at>moment.now and e.key_fingerprint=p.runtime_key_fingerprint
        and i.public_id=p.runtime_enterprise_id and p.runtime_qualified_at<=moment.now and p.runtime_expires_at>moment.now
        and p.policy_epoch=control.policy_epoch and g.policy_epoch=p.policy_epoch and p.catalog_version=control.catalog_version
        and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision and m.active_release_id is not null
        and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=2
        and timer.state='OPEN' and timer.opened_at<=moment.now and ceil(extract(epoch from(moment.now-timer.opened_at))*1000)<caps.max_active_millis
        and not exists(select 1 from enterprise_ai_billing_model_pause pause where pause.model_id=m.id)
        and not exists(select 1 from enterprise_ai_request r where r.task_id=p.task_id)
    );
$$;

create or replace function enterprise_ai_native_credential_guard() returns trigger language plpgsql as $$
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
  if new.state='ACTIVE' and ((owner.binding_state<>'ACTIVE' and not (owner.binding_state='PENDING' and enterprise_ai_prepared_credential_source_is_current(new.binding_id))) or new.native_expires_at<=clock_timestamp() or not exists(select 1 from enterprise_ai_native_delivery d where d.id=new.delivery_id and d.credential_id=new.id and d.state='AVAILABLE' and d.expires_at>clock_timestamp() and d.expires_at<=least(new.native_expires_at,owner.expires_at))) then raise exception 'credential activation needs original bounded delivery'; end if;
 end if;
 return new;
end $$;
-- Current prepared origin is rechecked at mutation and commit; revocation/invalidation remains possible after origin loss.
create function enterprise_ai_prepared_credential_guard() returns trigger language plpgsql as $$
declare original enterprise_ai_generation_preparation; credential enterprise_ai_native_credential;
begin
    if tg_table_name='enterprise_ai_binding' then
        if new.state='ACTIVE' and exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation and g.state='PREPARED')
        then raise exception 'PREPARED_BINDING_REQUIRES_NATIVE_TURN'; end if;
        return new;
    elsif tg_table_name='enterprise_ai_native_credential' then
        if new.state not in ('ISSUE_UNKNOWN','ACTIVE') then return new; end if;
        select * into original from enterprise_ai_generation_preparation where binding_id=new.binding_id;
        if not found then return new; end if;
        if new.id<>original.credential_id or new.delivery_id<>original.delivery_id or new.lease_id<>original.lease_id
            or new.task_id<>original.task_id or new.generation<>original.generation or new.session_ref<>original.runtime_session_ref
            or new.execution_instance_id<>original.runtime_execution_instance_id or new.protocol<>'RESPONSES'
        then raise exception 'PREPARED_CREDENTIAL_ORIGIN_INVALID'; end if;
    else
        if new.state='INVALIDATED' then return new; end if;
        select * into original from enterprise_ai_generation_preparation where delivery_id=new.id;
        if not found then return new; end if;
        if new.credential_id<>original.credential_id or new.session_ref<>original.runtime_session_ref or new.execution_instance_id<>original.runtime_execution_instance_id
        then raise exception 'PREPARED_CREDENTIAL_ORIGIN_INVALID'; end if;
        select * into credential from enterprise_ai_native_credential where id=original.credential_id;
        if new.state in ('CLAIMING','CLAIMED') and (credential.state<>'ACTIVE' or credential.native_expires_at<=clock_timestamp())
        then raise exception 'PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE'; end if;
    end if;
    if not exists(select 1 from enterprise_ai_binding_lease l where l.id=original.lease_id and l.binding_id=original.binding_id
        and l.task_id=original.task_id and l.generation=original.generation and l.session_ref=original.runtime_session_ref
        and l.execution_instance_id=original.runtime_execution_instance_id and l.policy_epoch=original.policy_epoch
        and l.state='LIVE' and l.sequence=1 and l.expires_at>clock_timestamp())
        or not enterprise_ai_prepared_credential_source_is_current(original.binding_id)
    then raise exception 'PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE'; end if;
    return new;
end $$;

-- Existing inconsistent history requires reconciliation; no binding is silently deactivated and no Key is reconstructed.
do $$ begin
    if exists(select 1 from enterprise_ai_generation g join enterprise_ai_binding b using(task_id,generation) where g.state='PREPARED' and b.state='ACTIVE')
    then raise exception 'PREPARED_CREDENTIAL_HISTORY_REQUIRES_RECONCILIATION'; end if;
end $$;
create trigger enterprise_ai_prepared_binding_guard before insert or update on enterprise_ai_binding for each row execute function enterprise_ai_prepared_credential_guard();
create trigger enterprise_ai_prepared_native_credential_guard before insert or update on enterprise_ai_native_credential for each row execute function enterprise_ai_prepared_credential_guard();
create trigger enterprise_ai_prepared_native_delivery_guard before insert or update on enterprise_ai_native_delivery for each row execute function enterprise_ai_prepared_credential_guard();
create constraint trigger enterprise_ai_prepared_binding_commit after insert or update on enterprise_ai_binding deferrable initially deferred for each row execute function enterprise_ai_prepared_credential_guard();
create constraint trigger enterprise_ai_prepared_native_credential_commit after insert or update on enterprise_ai_native_credential deferrable initially deferred for each row execute function enterprise_ai_prepared_credential_guard();
create constraint trigger enterprise_ai_prepared_native_delivery_commit after insert or update on enterprise_ai_native_delivery deferrable initially deferred for each row execute function enterprise_ai_prepared_credential_guard();
