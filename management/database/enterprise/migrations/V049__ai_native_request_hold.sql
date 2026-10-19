-- Durable metadata-only first-request hold. Installation supplies no signed-turn, runtime qualification or dispatch authority.
-- No request/response body, Key material, amount, budget, Java accounting reservation or A11 collection is stored here.
create table enterprise_ai_native_request_hold (
    id uuid primary key,
    service_id varchar(64) not null references enterprise_ai_gateway_service_identity(id),
    gateway_id varchar(64) not null references enterprise_ai_gateway_service_identity(gateway_id),
    credential_id uuid not null references enterprise_ai_native_credential(id),
    logical_request_id uuid not null,
    binding_id uuid not null,
    lease_id uuid not null,
    task_id uuid not null,
    generation bigint not null check(generation>0),
    native_thread_id varchar(128) not null check(native_thread_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    native_turn_id varchar(128) not null check(native_turn_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
    request_digest char(64) not null check(request_digest ~ '^[0-9a-f]{64}$'),
    owner jsonb not null check(jsonb_typeof(owner)='object'),
    owner_hash char(64) not null check(owner_hash ~ '^[0-9a-f]{64}$'),
    nonce char(64) not null unique check(nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null check(expires_at>issued_at and expires_at<=issued_at+interval '10 seconds'),
    state varchar(24) not null default 'HELD' check(state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN','UPSTREAM_FINISHED','EXPIRED','CANCELLED','REJECTED')),
    version bigint not null default 1 check(version>0),
    confirmation_hash char(64) check(confirmation_hash ~ '^[0-9a-f]{64}$'),
    confirmed_at timestamptz,
    send_claimed_at timestamptz,
    foreign key(lease_id,binding_id,task_id,generation) references enterprise_ai_binding_lease(id,binding_id,task_id,generation),
    unique(binding_id,logical_request_id),
    check((confirmation_hash is null)=(confirmed_at is null)),
    check(state not in ('CONFIRMED','SEND_CLAIMED','UNKNOWN','UPSTREAM_FINISHED') or confirmed_at is not null),
    check((send_claimed_at is not null)=(state in ('SEND_CLAIMED','UNKNOWN','UPSTREAM_FINISHED'))),
    check(confirmed_at is null or (confirmed_at>=issued_at and confirmed_at<expires_at)),
    check(send_claimed_at is null or (send_claimed_at>=confirmed_at and send_claimed_at<expires_at))
);
create index enterprise_ai_native_request_hold_task on enterprise_ai_native_request_hold(task_id,generation,state);
create table enterprise_ai_native_request_hold_event (
    hold_id uuid not null references enterprise_ai_native_request_hold(id),
    version bigint not null,
    state varchar(24) not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(hold_id,version)
);
create function enterprise_ai_native_request_hold_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'NATIVE_REQUEST_HOLD_RETAINED'; end if;
    if tg_op='INSERT' then
        if new.state<>'HELD' or new.version<>1 or new.confirmed_at is not null or new.send_claimed_at is not null
            or new.issued_at>clock_timestamp() or new.issued_at<clock_timestamp()-interval '10 seconds'
            or not exists(select 1 from enterprise_ai_gateway_service_identity i where i.id=new.service_id and i.gateway_id=new.gateway_id and i.state='LIVE')
            or not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.binding_id=new.binding_id and c.lease_id=new.lease_id and c.task_id=new.task_id and c.generation=new.generation)
        then raise exception 'NATIVE_REQUEST_HOLD_ORIGIN_INVALID'; end if;
    else
        if (to_jsonb(new)-array['state','version','confirmation_hash','confirmed_at','send_claimed_at'])
            <>(to_jsonb(old)-array['state','version','confirmation_hash','confirmed_at','send_claimed_at']) or new.version<>old.version+1
            or (old.confirmed_at is not null and (new.confirmed_at is distinct from old.confirmed_at or new.confirmation_hash is distinct from old.confirmation_hash))
            or (old.send_claimed_at is not null and new.send_claimed_at is distinct from old.send_claimed_at)
        then raise exception 'NATIVE_REQUEST_HOLD_IMMUTABLE'; end if;
        if not ((old.state='HELD' and new.state in ('CONFIRMED','EXPIRED','CANCELLED','REJECTED'))
            or (old.state='CONFIRMED' and new.state in ('SEND_CLAIMED','EXPIRED','CANCELLED','REJECTED'))
            or (old.state='SEND_CLAIMED' and new.state in ('UNKNOWN','UPSTREAM_FINISHED'))
            or (old.state='UNKNOWN' and new.state='UPSTREAM_FINISHED'))
        then raise exception 'NATIVE_REQUEST_HOLD_CANNOT_REOPEN'; end if;
        if old.confirmed_at is null and new.confirmed_at is not null and (new.state<>'CONFIRMED' or new.confirmed_at>clock_timestamp() or new.confirmed_at<clock_timestamp()-interval '10 seconds' or new.expires_at<=clock_timestamp())
        then raise exception 'NATIVE_REQUEST_HOLD_CONFIRMATION_EXPIRED'; end if;
        if old.send_claimed_at is null and new.send_claimed_at is not null and (new.state<>'SEND_CLAIMED' or new.send_claimed_at>clock_timestamp() or new.send_claimed_at<clock_timestamp()-interval '10 seconds' or new.expires_at<=clock_timestamp())
        then raise exception 'NATIVE_REQUEST_HOLD_SEND_EXPIRED'; end if;
        if new.state='EXPIRED' and new.expires_at>clock_timestamp() then raise exception 'NATIVE_REQUEST_HOLD_STILL_LIVE'; end if;
    end if;
    return new;
end $$;
create function enterprise_ai_native_request_hold_history() returns trigger language plpgsql as $$
begin
    insert into enterprise_ai_native_request_hold_event(hold_id,version,state) values(new.id,new.version,new.state);
    return null;
end $$;
create trigger enterprise_ai_native_request_hold_control before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_request_hold_guard before insert or update or delete on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_request_hold_guard();
create trigger enterprise_ai_native_request_hold_history after insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_request_hold_history();
create trigger enterprise_ai_native_request_hold_event_immutable before update or delete on enterprise_ai_native_request_hold_event
    for each row execute function enterprise_ai_reject_snapshot_mutation();
