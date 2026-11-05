-- PF03: V2 proof and final send fact commit together. Intermediate legacy states
-- exist only inside this transaction, retaining the original counters/closure/cleanup.
create table enterprise_ai_native_request_admission (
    registration_id uuid primary key references enterprise_ai_native_request_registration(id),
    hold_id uuid not null unique,
    confirmation_hash text not null check(confirmation_hash ~ '^[0-9a-f]{64}$'),
    admitted_at timestamptz not null default clock_timestamp(),
    check(hold_id=registration_id),
    foreign key(hold_id) references enterprise_ai_native_request_hold(id) deferrable initially deferred
);

create function enterprise_ai_native_request_admission_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_REQUEST_ADMISSION_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_native_request_registration r
        cross join lateral enterprise_ai_native_registration_source(r.owner->>'nativeKeyFingerprint',r.logical_request_id,r.service_id,r.gateway_id,r.route) source
        where r.id=new.registration_id and r.state='PROVED' and r.expires_at>clock_timestamp()
            and r.confirmation_hash=new.confirmation_hash and new.hold_id=r.id
            and (r.owner-'expiresAt')=source.owner
            and (r.owner->>'expiresAt')::timestamptz<=source.source_expires_at
            and r.expires_at<=source.source_expires_at)
    then raise exception 'NATIVE_REQUEST_ADMISSION_PROOF_UNAVAILABLE'; end if;
    new.admitted_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_request_admission_guard before insert or update or delete on enterprise_ai_native_request_admission
    for each row execute function enterprise_ai_native_request_admission_guard();

-- Only this exact retained proof may materialize the existing send/closure ledger.
create or replace function enterprise_ai_native_registration_no_legacy_hold() returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_native_request_registration r where r.binding_id=new.binding_id and r.logical_request_id=new.logical_request_id)
        and not exists(select 1 from enterprise_ai_native_request_registration r
            join enterprise_ai_native_request_admission a on a.registration_id=r.id and a.hold_id=new.id
            where r.id=new.id and r.state='PROVED' and r.expires_at>clock_timestamp()
                and (new.service_id,new.gateway_id,new.credential_id,new.logical_request_id,new.binding_id,new.lease_id,new.task_id,new.generation,
                    new.native_thread_id,new.native_turn_id,new.request_digest,new.owner,new.owner_hash,new.nonce,new.issued_at,new.expires_at)
                    =(r.service_id,r.gateway_id,r.credential_id,r.logical_request_id,r.binding_id,r.lease_id,r.task_id,r.generation,
                    r.native_thread_id,r.native_turn_id,r.request_digest,r.owner,r.owner_hash,r.nonce,r.issued_at,r.expires_at)
                and a.confirmation_hash=r.confirmation_hash)
    then raise exception 'NATIVE_REQUEST_REGISTRATION_PROFILE_CONFLICT'; end if;
    return new;
end $function$;

-- There is no committed V2 HELD/CONFIRMED state and no separate send-permit step.
create function enterprise_ai_native_request_admission_commit_guard() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_native_request_registration r
        join enterprise_ai_native_request_hold h on h.id=new.hold_id
        join enterprise_ai_native_authenticated_request f on f.hold_id=h.id
        where r.id=new.registration_id and r.state='PROVED' and r.confirmation_hash=new.confirmation_hash
            and h.state='SEND_CLAIMED' and h.send_claimed_at>=new.admitted_at
            and h.confirmation_hash=r.confirmation_hash and h.confirmed_at>=r.confirmed_at
            and (h.service_id,h.gateway_id,h.credential_id,h.logical_request_id,h.binding_id,h.lease_id,h.task_id,h.generation,
                h.native_thread_id,h.native_turn_id,h.request_digest,h.owner,h.owner_hash,h.nonce,h.issued_at,h.expires_at)
                =(r.service_id,r.gateway_id,r.credential_id,r.logical_request_id,r.binding_id,r.lease_id,r.task_id,r.generation,
                r.native_thread_id,r.native_turn_id,r.request_digest,r.owner,r.owner_hash,r.nonce,r.issued_at,r.expires_at)
            and f.native_key_fingerprint=r.owner->>'nativeKeyFingerprint'
            and not enterprise_ai_native_generation_is_fenced(r.task_id,r.generation)
            and not enterprise_ai_native_authentication_is_terminated(r.task_id,r.generation)
            and enterprise_ai_native_turn_hold_source_is_current(h.id,true))
    then raise exception 'NATIVE_REQUEST_ADMISSION_ATOMIC_SEND_REQUIRED'; end if;
    return null;
end $function$;
create constraint trigger enterprise_ai_native_request_admission_commit after insert on enterprise_ai_native_request_admission
    deferrable initially deferred for each row execute function enterprise_ai_native_request_admission_commit_guard();

-- V1 still commits confirmation before its separate claim. Only a retained V2 proof
-- may finish the first activation and send occupancy in the same transaction.
create or replace function enterprise_ai_native_turn_activation_complete() returns trigger language plpgsql as $function$
begin
    if not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,true)
        or not exists(select 1 from enterprise_ai_native_request_hold h
            where h.id=new.hold_id and h.confirmation_hash=new.confirmation_hash
                and ((h.state='CONFIRMED' and not exists(select 1 from enterprise_ai_native_request_admission a where a.hold_id=h.id))
                    or (h.state='SEND_CLAIMED' and exists(select 1 from enterprise_ai_native_request_admission a
                        join enterprise_ai_native_request_registration r on r.id=a.registration_id
                        where a.hold_id=h.id and a.confirmation_hash=h.confirmation_hash
                            and r.state='PROVED' and r.confirmation_hash=a.confirmation_hash))))
    then raise exception 'NATIVE_TURN_ACTIVATION_INCOMPLETE'; end if;
    perform enterprise_ai_require_task_call_room(new.task_id,new.generation,0,false);
    return null;
end $function$;

create function enterprise_ai_native_registration_admitted_guard() returns trigger language plpgsql as $function$
begin
    if exists(select 1 from enterprise_ai_native_request_admission a where a.registration_id=old.id)
    then raise exception 'NATIVE_REQUEST_ADMITTED_PROOF_RETAINED'; end if;
    if tg_op='DELETE' then return old; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_registration_admitted_guard before update or delete on enterprise_ai_native_request_registration
    for each row execute function enterprise_ai_native_registration_admitted_guard();

create or replace function enterprise_ai_binding_lease_has_pending_request(lease uuid) returns boolean language sql as $function$
    select exists(select 1 from enterprise_ai_native_request_hold h
        where h.lease_id=lease and h.state in ('HELD','CONFIRMED') and h.expires_at>clock_timestamp())
        or exists(select 1 from enterprise_ai_native_request_registration r
            where r.lease_id=lease and r.state in ('REGISTERED','PROVED') and r.expires_at>clock_timestamp()
                and not exists(select 1 from enterprise_ai_native_request_admission a where a.registration_id=r.id))
$function$;
