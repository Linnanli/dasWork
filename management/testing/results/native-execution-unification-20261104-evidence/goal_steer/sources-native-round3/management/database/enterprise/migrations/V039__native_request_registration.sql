-- PF04: registration and Main proof are metadata only. No task slot or activation
-- is created here. V1 holds remain unchanged until the final V2 admission owner exists.
create table enterprise_ai_native_request_registration (
    id uuid primary key,
    service_id varchar(128) not null,
    gateway_id varchar(128) not null,
    credential_id uuid not null references enterprise_ai_native_credential(id),
    logical_request_id uuid not null,
    binding_id uuid not null references enterprise_ai_binding(id),
    lease_id uuid not null references enterprise_ai_binding_lease(id),
    task_id uuid not null references enterprise_ai_task(id),
    generation bigint not null check(generation>0),
    native_thread_id varchar(128) not null check(native_thread_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    native_turn_id varchar(128) not null check(native_turn_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    route text not null check(length(route) between 1 and 256 and route ~ '^[A-Za-z0-9._:/-]+$'),
    request_digest text not null check(request_digest ~ '^[0-9a-f]{64}$'),
    owner jsonb not null check(jsonb_typeof(owner)='object'),
    owner_hash text not null check(owner_hash ~ '^[0-9a-f]{64}$'),
    nonce text not null check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null default clock_timestamp(),
    expires_at timestamptz not null,
    state varchar(24) not null default 'REGISTERED' check(state in ('REGISTERED','PROVED','CANCELLED','EXPIRED')),
    version bigint not null default 1 check(version>0),
    confirmation_hash text check(confirmation_hash ~ '^[0-9a-f]{64}$'),
    confirmed_at timestamptz,
    unique(binding_id,logical_request_id),
    foreign key(service_id) references enterprise_ai_gateway_service_identity(id),
    check(expires_at>issued_at and expires_at<=issued_at+interval '10 seconds'),
    check((confirmation_hash is null)=(confirmed_at is null)),
    check(state<>'PROVED' or confirmed_at is not null),
    check(confirmed_at is null or confirmed_at>=issued_at and confirmed_at<expires_at)
);

-- Only exact credential/preparation associations. Current business authorization,
-- limits, activation and adoption belong to final admission, never this source.
create function enterprise_ai_native_registration_source(fingerprint text,logical uuid,service text,gateway text,requested_route text)
returns table(owner jsonb,source_expires_at timestamptz) language sql as $function$
    select jsonb_build_object(
        'enterpriseId',p.runtime_enterprise_id::text,'credentialId',c.id::text,'logicalRequestId',logical::text,
        'taskId',c.task_id::text,'generation',c.generation::text,'taskVersion',t.version::text,
        'authVersion',p.runtime_auth_version::text,'policyEpoch',p.policy_epoch::text,
        'bindingId',c.binding_id::text,'leaseId',c.lease_id::text,'leaseSequence',l.sequence::text,
        'sessionRef',p.runtime_session_ref::text,'executionInstanceId',p.runtime_execution_instance_id::text,
        'processGeneration',null,'nativeThreadId',g.thread_id,'nativeKeyFingerprint',c.native_fingerprint,
        'proofKeyFingerprint',p.runtime_key_fingerprint,'publicKey',e.public_key),
        least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at)
    from enterprise_ai_native_credential c
    join enterprise_ai_native_credential_gateway w on w.credential_id=c.id
    join enterprise_ai_gateway_service_identity i on i.id=w.service_id and i.gateway_id=w.gateway_id
    join enterprise_ai_generation_preparation p on p.binding_id=c.binding_id and p.lease_id=c.lease_id
        and p.task_id=c.task_id and p.generation=c.generation
    join enterprise_ai_generation g on g.task_id=c.task_id and g.generation=c.generation
    join enterprise_ai_task t on t.id=c.task_id
    join enterprise_ai_binding b on b.id=c.binding_id and b.task_id=c.task_id and b.generation=c.generation
    join enterprise_ai_binding_lease l on l.id=c.lease_id and l.binding_id=c.binding_id
    join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
    join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
    join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
    where c.native_fingerprint=fingerprint and c.route=requested_route
        and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES'
        and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp()
        and w.service_id=service and w.gateway_id=gateway and i.state='LIVE'
        and b.purpose='BUSINESS' and l.state='LIVE'
        and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
        and d.session_ref=p.runtime_session_ref and d.execution_instance_id=p.runtime_execution_instance_id
        and d.state='CLAIMED' and d.claimed_at is not null
        and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
        and e.session_ref=p.runtime_session_ref and e.key_fingerprint=p.runtime_key_fingerprint
        and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
        and (c.id=p.credential_id or exists(select 1 from enterprise_ai_native_credential_replacement r
            where r.credential_id=c.id and r.binding_id=p.binding_id and r.lease_id=p.lease_id))
$function$;

create function enterprise_ai_native_registration_guard() returns trigger language plpgsql as $function$
declare source record;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='DELETE' then raise exception 'NATIVE_REQUEST_REGISTRATION_RETAINED'; end if;
    if tg_op='INSERT' then
        select * into source from enterprise_ai_native_registration_source(new.owner->>'nativeKeyFingerprint',new.logical_request_id,new.service_id,new.gateway_id,new.route);
        if not found or (new.owner-'expiresAt') is distinct from source.owner
            or (new.owner->>'expiresAt')::timestamptz is distinct from source.source_expires_at
            or new.credential_id::text is distinct from new.owner->>'credentialId'
            or new.binding_id::text is distinct from new.owner->>'bindingId'
            or new.lease_id::text is distinct from new.owner->>'leaseId'
            or new.task_id::text is distinct from new.owner->>'taskId'
            or new.generation::text is distinct from new.owner->>'generation'
            or new.native_thread_id is distinct from new.owner->>'nativeThreadId'
            or new.state<>'REGISTERED' or new.version<>1 or new.confirmed_at is not null or new.confirmation_hash is not null
            or exists(select 1 from enterprise_ai_native_request_hold h where h.binding_id=new.binding_id and h.logical_request_id=new.logical_request_id)
        then raise exception 'NATIVE_REQUEST_REGISTRATION_SOURCE_INVALID'; end if;
        new.issued_at=clock_timestamp();
        new.expires_at=least(new.issued_at+interval '10 seconds',source.source_expires_at);
    else
        if (to_jsonb(new)-array['state','version','confirmation_hash','confirmed_at'])
            is distinct from (to_jsonb(old)-array['state','version','confirmation_hash','confirmed_at'])
            or new.version<>old.version+1
            or (old.confirmed_at is not null and (new.confirmed_at is distinct from old.confirmed_at or new.confirmation_hash is distinct from old.confirmation_hash))
        then raise exception 'NATIVE_REQUEST_REGISTRATION_IMMUTABLE'; end if;
        if not (old.state='REGISTERED' and new.state in ('PROVED','CANCELLED','EXPIRED')
            or old.state='PROVED' and new.state in ('CANCELLED','EXPIRED'))
        then raise exception 'NATIVE_REQUEST_REGISTRATION_CANNOT_REOPEN'; end if;
        if new.state='PROVED' then
            new.confirmed_at=clock_timestamp();
            if new.expires_at<=new.confirmed_at then raise exception 'NATIVE_REQUEST_REGISTRATION_EXPIRED'; end if;
        elsif new.confirmed_at is distinct from old.confirmed_at or new.confirmation_hash is distinct from old.confirmation_hash then
            raise exception 'NATIVE_REQUEST_REGISTRATION_PROOF_IMMUTABLE';
        end if;
        if new.state='EXPIRED' and new.expires_at>clock_timestamp() then raise exception 'NATIVE_REQUEST_REGISTRATION_STILL_LIVE'; end if;
    end if;
    return new;
end $function$;
create trigger enterprise_ai_native_registration_guard before insert or update or delete on enterprise_ai_native_request_registration
    for each row execute function enterprise_ai_native_registration_guard();

create table enterprise_ai_native_registration_event (
    registration_id uuid not null references enterprise_ai_native_request_registration(id),
    version bigint not null,
    state varchar(24) not null,
    recorded_at timestamptz not null default clock_timestamp(),
    primary key(registration_id,version)
);
create function enterprise_ai_native_registration_history() returns trigger language plpgsql as $function$
begin
    if tg_table_name='enterprise_ai_native_registration_event' then
        if tg_op<>'INSERT' or not exists(select 1 from enterprise_ai_native_request_registration r
            where r.id=new.registration_id and r.version=new.version and r.state=new.state)
        then raise exception 'NATIVE_REQUEST_REGISTRATION_HISTORY_RETAINED'; end if;
        new.recorded_at=clock_timestamp();return new;
    end if;
    insert into enterprise_ai_native_registration_event(registration_id,version,state) values(new.id,new.version,new.state);
    return null;
end $function$;
create trigger enterprise_ai_native_registration_history after insert or update on enterprise_ai_native_request_registration
    for each row execute function enterprise_ai_native_registration_history();
create trigger enterprise_ai_native_registration_event_guard before insert or update or delete on enterprise_ai_native_registration_event
    for each row execute function enterprise_ai_native_registration_history();

-- A pending V2 request cannot be re-registered in V1 to bypass its signed profile.
-- Final admission integration will require a separate, verified materialization contract.
create function enterprise_ai_native_registration_no_legacy_hold() returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_native_request_registration r where r.binding_id=new.binding_id and r.logical_request_id=new.logical_request_id)
    then raise exception 'NATIVE_REQUEST_REGISTRATION_PROFILE_CONFLICT'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_registration_no_legacy_hold before insert on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_registration_no_legacy_hold();

create index enterprise_ai_native_registration_pending_lease on enterprise_ai_native_request_registration(lease_id,expires_at)
    where state in ('REGISTERED','PROVED');
create or replace function enterprise_ai_binding_lease_has_pending_request(lease uuid) returns boolean language sql as $function$
    select exists(select 1 from enterprise_ai_native_request_hold h
        where h.lease_id=lease and h.state in ('HELD','CONFIRMED') and h.expires_at>clock_timestamp())
        or exists(select 1 from enterprise_ai_native_request_registration r
            where r.lease_id=lease and r.state in ('REGISTERED','PROVED') and r.expires_at>clock_timestamp())
$function$;
