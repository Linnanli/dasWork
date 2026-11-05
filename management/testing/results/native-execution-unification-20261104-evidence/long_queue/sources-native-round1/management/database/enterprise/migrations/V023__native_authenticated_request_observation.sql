-- A trusted native post-auth hook observation is retained independently of Main adoption and one-send permission.
create table enterprise_ai_native_authenticated_request (
    hold_id uuid primary key references enterprise_ai_native_request_hold(id),
    service_id varchar(128) not null,
    gateway_id varchar(128) not null,
    credential_id uuid not null references enterprise_ai_native_credential(id),
    logical_request_id uuid not null,
    native_key_fingerprint char(64) not null check(native_key_fingerprint~'^[0-9a-f]{64}$'),
    native_thread_id varchar(128) not null,
    native_turn_id varchar(128) not null,
    request_digest char(64) not null check(request_digest~'^[0-9a-f]{64}$'),
    owner_hash char(64) not null check(owner_hash~'^[0-9a-f]{64}$'),
    observed_at timestamptz not null default clock_timestamp(),
    unique(service_id,gateway_id,credential_id,logical_request_id)
);

create function enterprise_ai_native_authenticated_request_guard() returns trigger language plpgsql as $function$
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
                and enterprise_ai_native_replacement_source_is_current(c.id)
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
create trigger enterprise_ai_native_authenticated_request_guard before insert or update or delete on enterprise_ai_native_authenticated_request
    for each row execute function enterprise_ai_native_authenticated_request_guard();

create function enterprise_ai_native_candidate_hold_guard() returns trigger language plpgsql as $function$
begin
    if exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id)
        and new.state in ('CONFIRMED','SEND_CLAIMED') then raise exception 'NATIVE_KEY_ADOPTION_NOT_CONNECTED'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_candidate_hold_guard before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_candidate_hold_guard();

create function enterprise_ai_native_candidate_hold_authentication_guard() returns trigger language plpgsql as $function$
begin
    if exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id)
        and not exists(select 1 from enterprise_ai_native_authenticated_request where hold_id=new.id)
    then raise exception 'NATIVE_CANDIDATE_POST_AUTH_REQUIRED'; end if;
    return null;
end $function$;
create constraint trigger enterprise_ai_native_candidate_hold_authentication after insert on enterprise_ai_native_request_hold
    deferrable initially deferred for each row execute function enterprise_ai_native_candidate_hold_authentication_guard();
