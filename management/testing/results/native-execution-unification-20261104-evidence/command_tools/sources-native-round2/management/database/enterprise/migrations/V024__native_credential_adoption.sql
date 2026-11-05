-- Adoption is derived from the existing Main-signed actual request confirmation, never from possession or delivery alone.
create table enterprise_ai_native_credential_adoption (
    credential_id uuid primary key references enterprise_ai_native_credential(id),
    replaces_credential_id uuid not null unique references enterprise_ai_native_credential(id),
    hold_id uuid not null unique references enterprise_ai_native_authenticated_request(hold_id),
    task_id uuid not null references enterprise_ai_task(id), generation bigint not null check(generation>0),
    binding_id uuid not null references enterprise_ai_binding(id), lease_id uuid not null references enterprise_ai_binding_lease(id),
    lease_sequence bigint not null check(lease_sequence>0),
    native_key_fingerprint char(64) not null check(native_key_fingerprint~'^[0-9a-f]{64}$'),
    confirmation_hash char(64) not null check(confirmation_hash~'^[0-9a-f]{64}$'),
    adopted_at timestamptz not null default clock_timestamp(),
    check(credential_id<>replaces_credential_id)
);

-- Current authority after adoption depends on the new Key; expiry/revocation/cleanup of its predecessor cannot revive it or stop the new Key.
create function enterprise_ai_native_adopted_key_is_current(candidate uuid) returns boolean language sql as $function$
    select exists(select 1 from enterprise_ai_native_credential_adoption a
        join enterprise_ai_native_credential_replacement r on r.credential_id=a.credential_id and r.replaces_credential_id=a.replaces_credential_id
        join enterprise_ai_generation_preparation p on p.credential_id=a.replaces_credential_id
        join enterprise_ai_native_credential c on c.id=a.credential_id
        join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
        join enterprise_ai_native_authenticated_request f on f.hold_id=a.hold_id
        join enterprise_ai_native_request_hold h on h.id=f.hold_id
        join enterprise_ai_generation g on (g.task_id,g.generation)=(p.task_id,p.generation)
        join enterprise_ai_native_turn_activation activation on (activation.task_id,activation.generation)=(g.task_id,g.generation)
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_binding b on b.id=p.binding_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
        join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id
        join sys_user u on u.user_id=p.runtime_actor_id
        join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
        join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
        join enterprise_ai_task_generation_clock timer on (timer.task_id,timer.generation)=(p.task_id,p.generation)
        cross join enterprise_ai_control_state control
        where a.credential_id=candidate and control.instance_id=1
        and (a.task_id,a.generation,a.binding_id,a.lease_id,a.lease_sequence)=(p.task_id,p.generation,p.binding_id,p.lease_id,l.sequence)
        and (r.binding_id,r.lease_id,r.lease_sequence)=(a.binding_id,a.lease_id,a.lease_sequence)
        and (c.task_id,c.generation,c.binding_id,c.lease_id,c.session_ref,c.execution_instance_id)
            =(p.task_id,p.generation,p.binding_id,p.lease_id,p.runtime_session_ref,p.runtime_execution_instance_id)
        and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp()
        and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES' and c.native_fingerprint=a.native_key_fingerprint
        and d.state='CLAIMED' and d.claimed_at is not null
        and (d.session_ref,d.execution_instance_id)=(p.runtime_session_ref,p.runtime_execution_instance_id)
        and (f.credential_id,f.native_key_fingerprint,f.owner_hash)=(c.id,c.native_fingerprint,h.owner_hash)
        and h.confirmation_hash=a.confirmation_hash and h.confirmed_at is not null
        and (h.task_id,h.generation,h.binding_id,h.lease_id)=(a.task_id,a.generation,a.binding_id,a.lease_id)
        and i.state='LIVE' and (h.service_id,h.gateway_id)=(o.service_id,o.gateway_id)
        and g.state='RUNNING' and t.state='RUNNING' and t.version=activation.task_version_after and b.state='ACTIVE'
        and g.thread_id=activation.native_thread_id and g.native_turn_id=activation.native_turn_id
        and l.state='LIVE' and l.expires_at>clock_timestamp() and l.policy_epoch=p.policy_epoch
        and (l.binding_id,l.task_id,l.generation,l.session_ref,l.execution_instance_id)=(p.binding_id,p.task_id,p.generation,p.runtime_session_ref,p.runtime_execution_instance_id)
        and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
        and (s.actor_id,s.auth_version)=(p.runtime_actor_id,p.runtime_auth_version)
        and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>clock_timestamp()
        and exists(select 1 from enterprise_instance root join enterprise_ai_desktop_identity identity on identity.instance_id=root.id
            where root.id=1 and root.state='READY' and identity.public_id=p.runtime_enterprise_id)
        and p.admission_profile='TRUSTED_MAIN_V1' and p.runtime_expires_at>clock_timestamp()
        and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
        and (p.policy_epoch,p.catalog_version)=(control.policy_epoch,control.catalog_version)
        and enterprise_ai_native_execution_key_is_current(c.id)
        and not enterprise_ai_native_generation_is_fenced(p.task_id,p.generation)
        and not exists(select 1 from enterprise_ai_native_authentication_failure f where (f.task_id,f.generation)=(p.task_id,p.generation))
        and not exists(select 1 from enterprise_ai_native_credential_authentication_failure f where (f.task_id,f.generation)=(p.task_id,p.generation))
        and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=p.generation+1
        and pointer.native_thread_id=g.thread_id and timer.state='OPEN' and timer.opened_at<=clock_timestamp()
        and (select ceil(coalesce(sum(extract(epoch from(coalesce(k.closed_at,clock_timestamp())-k.opened_at))*1000),0))
            from enterprise_ai_task_generation_clock k where k.task_id=p.task_id)<caps.max_active_millis
    );
$function$;
create function enterprise_ai_native_candidate_source_is_current(candidate uuid) returns boolean language sql as $function$
    select enterprise_ai_native_replacement_source_is_current(candidate) or enterprise_ai_native_adopted_key_is_current(candidate);
$function$;

create function enterprise_ai_native_credential_adoption_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_ADOPTION_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not enterprise_ai_native_replacement_source_is_current(new.credential_id)
        or not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,true)
        or not exists(select 1 from enterprise_ai_native_credential_replacement r
            join enterprise_ai_native_authenticated_request f on f.hold_id=new.hold_id
            join enterprise_ai_native_request_hold h on h.id=f.hold_id
            join enterprise_ai_native_credential c on c.id=r.credential_id
            join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
            where (r.credential_id,r.replaces_credential_id,r.binding_id,r.lease_id,r.lease_sequence)
                =(new.credential_id,new.replaces_credential_id,new.binding_id,new.lease_id,new.lease_sequence)
            and (h.task_id,h.generation,h.credential_id,h.binding_id,h.lease_id,h.owner->>'leaseSequence')
                =(new.task_id,new.generation,new.credential_id,new.binding_id,new.lease_id,new.lease_sequence::text)
            and h.state='CONFIRMED' and h.expires_at>clock_timestamp() and h.confirmation_hash=new.confirmation_hash
            and f.credential_id=c.id and f.native_key_fingerprint=new.native_key_fingerprint and c.native_fingerprint=new.native_key_fingerprint
            and d.state='CLAIMED' and d.claimed_at is not null
            and exists(select 1 from enterprise_ai_replacement_key_receipt x where x.credential_id=c.id and x.action='CLAIM' and x.state='ACCEPTED'))
    then raise exception 'NATIVE_CREDENTIAL_ADOPTION_SOURCE_UNAVAILABLE'; end if;
    new.adopted_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_credential_adoption_guard before insert or update or delete on enterprise_ai_native_credential_adoption
    for each row execute function enterprise_ai_native_credential_adoption_guard();

create function enterprise_ai_native_credential_adoption_commit_guard() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_native_delivery d on d.id=c.delivery_id
            where c.id=new.replaces_credential_id and c.state='REVOKED' and c.cleanup_state in ('PENDING','CONFIRMED') and d.state='INVALIDATED')
        or not enterprise_ai_native_adopted_key_is_current(new.credential_id)
    then raise exception 'NATIVE_CREDENTIAL_ADOPTION_WITHDRAWAL_REQUIRED'; end if;
    return null;
end $function$;
create constraint trigger enterprise_ai_native_credential_adoption_commit after insert on enterprise_ai_native_credential_adoption
    deferrable initially deferred for each row execute function enterprise_ai_native_credential_adoption_commit_guard();

create or replace function enterprise_ai_native_candidate_hold_guard() returns trigger language plpgsql as $function$
begin
    if new.state in ('HELD','CONFIRMED','SEND_CLAIMED') and exists(select 1 from enterprise_ai_native_credential_adoption where replaces_credential_id=new.credential_id)
        then raise exception 'NATIVE_REPLACED_KEY_WITHDRAWN'; end if;
    if new.state in ('CONFIRMED','SEND_CLAIMED') and exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id) then
        if not exists(select 1 from enterprise_ai_native_authenticated_request where hold_id=new.id)
            or not enterprise_ai_native_candidate_source_is_current(new.credential_id)
            or (new.state='SEND_CLAIMED' and not exists(select 1 from enterprise_ai_native_credential_adoption where credential_id=new.credential_id))
        then raise exception 'NATIVE_KEY_ADOPTION_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $function$;
create function enterprise_ai_native_candidate_confirmation_commit_guard() returns trigger language plpgsql as $function$
begin
    if new.state in ('CONFIRMED','SEND_CLAIMED') and exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id)
        and not exists(select 1 from enterprise_ai_native_credential_adoption where credential_id=new.credential_id)
    then raise exception 'NATIVE_KEY_ADOPTION_REQUIRED'; end if;
    return null;
end $function$;
create constraint trigger enterprise_ai_native_candidate_confirmation_commit after insert or update on enterprise_ai_native_request_hold
    deferrable initially deferred for each row execute function enterprise_ai_native_candidate_confirmation_commit_guard();

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_turn_hold_source_is_current(hold uuid, active boolean)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    with moment as materialized(select clock_timestamp() now)
    select exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_native_credential c on c.id=h.credential_id
        join enterprise_ai_native_delivery d on d.id=c.delivery_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        cross join moment
        where h.id=hold and h.state in ('CONFIRMED','SEND_CLAIMED') and h.expires_at>moment.now
        and ((h.credential_id=p.credential_id and not exists(select 1 from enterprise_ai_native_credential_adoption x where x.replaces_credential_id=c.id))
            or (exists(select 1 from enterprise_ai_native_credential_replacement r where r.credential_id=c.id and r.replaces_credential_id=p.credential_id)
                and exists(select 1 from enterprise_ai_native_authenticated_request f where f.hold_id=h.id)
                and enterprise_ai_native_candidate_source_is_current(c.id)))
        and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.native_thread_id=g.thread_id
        and not exists(select 1 from enterprise_ai_generation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
        and not exists(select 1 from enterprise_ai_goal_turn_activation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.native_thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
        and c.contract_version='LITELLM_NATIVE_V1' and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED'
        and c.native_expires_at>moment.now and c.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
        and d.credential_id=c.id and c.delivery_id=d.id and c.binding_id=p.binding_id and c.lease_id=p.lease_id
        and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
        and l.binding_id=p.binding_id and l.task_id=p.task_id and l.generation=p.generation and l.state='LIVE'
        and l.policy_epoch=p.policy_epoch and l.expires_at>moment.now and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
        and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>moment.now
        and exists(select 1 from enterprise_instance i join enterprise_ai_desktop_identity di on di.instance_id=i.id where i.id=1 and i.state='READY' and di.public_id=p.runtime_enterprise_id)
        and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
        and (h.owner->>'enterpriseId')=p.runtime_enterprise_id::text and (h.owner->>'credentialId')=c.id::text
        and (h.owner->>'logicalRequestId')=h.logical_request_id::text and (h.owner->>'taskId')=p.task_id::text
        and (h.owner->>'generation')=p.generation::text and (h.owner->>'authVersion')=p.runtime_auth_version::text
        and (h.owner->>'policyEpoch')=p.policy_epoch::text and (h.owner->>'bindingId')=p.binding_id::text
        and (h.owner->>'leaseId')=p.lease_id::text and (h.owner->>'leaseSequence')=l.sequence::text
        and (h.owner->>'sessionRef')=p.runtime_session_ref::text and (h.owner->>'executionInstanceId')=p.runtime_execution_instance_id::text
        and (h.owner->>'nativeThreadId')=g.thread_id and (h.owner->>'nativeKeyFingerprint')=c.native_fingerprint
        and (h.owner->>'proofKeyFingerprint')=p.runtime_key_fingerprint and (h.owner->>'publicKey')=e.public_key
        and (h.owner->>'expiresAt')::timestamptz<=least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at)
        and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and enterprise_ai_native_execution_key_is_current(c.id)
        and ((not active and l.sequence=1 and (h.owner->>'taskVersion')=p.task_version::text
                and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
            or ((active or p.execution_mode='GOAL') and a.hold_id is not null and g.state='RUNNING' and g.native_turn_id=a.native_turn_id
                and (h.native_turn_id=a.native_turn_id or (p.execution_mode='GOAL' and (not active or exists(
                    select 1 from enterprise_ai_goal_turn_activation ga where ga.task_id=p.task_id and ga.generation=p.generation
                        and ga.native_thread_id=h.native_thread_id and ga.native_turn_id=h.native_turn_id))))
                and g.thread_id=a.native_thread_id
                and t.state='RUNNING' and t.version=a.task_version_after
                and (h.owner->>'taskVersion')=(case when h.id=a.hold_id then a.task_version_before else a.task_version_after end)::text
                and exists(select 1 from enterprise_ai_binding b where b.id=p.binding_id and b.state='ACTIVE')
                and exists(select 1 from enterprise_ai_control_state cs where cs.instance_id=1 and cs.policy_epoch=p.policy_epoch and cs.catalog_version=p.catalog_version)
                and exists(select 1 from sys_user u where u.user_id=p.runtime_actor_id and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                and exists(select 1 from enterprise_ai_model m where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision)))
    );
$function$
;


create or replace function enterprise_ai_native_authenticated_request_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_AUTHENTICATED_REQUEST_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_native_credential c on c.id=h.credential_id
        join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
        join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id
        where h.id=new.hold_id and h.state='HELD' and h.expires_at>clock_timestamp()
            and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp()
            and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES' and i.state='LIVE'
            and (new.service_id,new.gateway_id,new.credential_id,new.logical_request_id,new.native_thread_id,new.native_turn_id,new.request_digest,new.owner_hash)
                =(h.service_id,h.gateway_id,h.credential_id,h.logical_request_id,h.native_thread_id,h.native_turn_id,h.request_digest,h.owner_hash)
            and (h.service_id,h.gateway_id)=(o.service_id,o.gateway_id)
            and new.native_key_fingerprint=c.native_fingerprint and h.owner->>'nativeKeyFingerprint'=c.native_fingerprint
            and enterprise_ai_native_execution_key_is_current(c.id))
    then raise exception 'NATIVE_AUTHENTICATED_REQUEST_SOURCE_UNAVAILABLE'; end if;
    if exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id)
        and not exists(select 1 from enterprise_ai_native_credential_replacement r
            join enterprise_ai_generation_preparation p on p.credential_id=r.replaces_credential_id
            join enterprise_ai_native_credential c on c.id=r.credential_id
            join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
            join enterprise_ai_native_request_hold h on h.id=new.hold_id
            join enterprise_ai_task t on t.id=p.task_id
            join enterprise_ai_binding_lease l on l.id=p.lease_id
            join enterprise_ai_generation g on (g.task_id,g.generation)=(p.task_id,p.generation)
            join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
            where r.credential_id=new.credential_id and d.state='CLAIMED' and d.claimed_at is not null
                and enterprise_ai_native_candidate_source_is_current(c.id)
                and exists(select 1 from enterprise_ai_replacement_key_receipt a where a.credential_id=c.id and a.action='CLAIM' and a.state='ACCEPTED')
                and (h.task_id,h.generation,h.binding_id,h.lease_id,h.native_thread_id)=(p.task_id,p.generation,p.binding_id,p.lease_id,g.thread_id)
                and h.owner->>'enterpriseId'=p.runtime_enterprise_id::text and h.owner->>'credentialId'=c.id::text
                and h.owner->>'logicalRequestId'=h.logical_request_id::text and h.owner->>'taskId'=p.task_id::text
                and h.owner->>'generation'=p.generation::text and h.owner->>'taskVersion'=t.version::text
                and h.owner->>'authVersion'=p.runtime_auth_version::text and h.owner->>'policyEpoch'=p.policy_epoch::text
                and h.owner->>'bindingId'=p.binding_id::text and h.owner->>'leaseId'=p.lease_id::text
                and h.owner->>'leaseSequence'=l.sequence::text and h.owner->>'sessionRef'=p.runtime_session_ref::text
                and h.owner->>'executionInstanceId'=p.runtime_execution_instance_id::text and h.owner->>'nativeThreadId'=g.thread_id
                and h.owner->>'proofKeyFingerprint'=p.runtime_key_fingerprint and h.owner->>'publicKey'=e.public_key
                and h.owner->'processGeneration'='null'::jsonb
                and (h.owner->>'expiresAt')::timestamptz<=least(c.native_expires_at,l.expires_at,e.expires_at,p.runtime_expires_at,
                    (select expires_at from enterprise_ai_desktop_session where ref=p.runtime_session_ref)))
    then raise exception 'NATIVE_CANDIDATE_AUTHENTICATION_SOURCE_UNAVAILABLE'; end if;
    new.observed_at=clock_timestamp();return new;
end $function$;
