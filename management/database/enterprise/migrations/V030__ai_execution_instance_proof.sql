-- Proof of key possession is necessary identity evidence, never runtime/binary qualification.
create table enterprise_ai_execution_challenge (
    id uuid primary key,
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    request_id uuid not null,
    execution_instance_id uuid not null unique,
    public_key text not null check (length(public_key)=60),
    key_fingerprint varchar(64) not null check (key_fingerprint ~ '^[0-9a-f]{64}$'),
    nonce varchar(64) not null check (nonce ~ '^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    unique(session_ref,request_id),
    check (expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check (consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at))
);
create index enterprise_ai_execution_challenge_pending on enterprise_ai_execution_challenge(session_ref,expires_at) where consumed_at is null;

create table enterprise_ai_execution_instance (
    id uuid primary key references enterprise_ai_execution_challenge(execution_instance_id),
    challenge_id uuid not null unique references enterprise_ai_execution_challenge(id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    public_key text not null,
    key_fingerprint varchar(64) not null,
    registered_at timestamptz not null,
    expires_at timestamptz not null,
    check (expires_at>registered_at)
);

create function enterprise_ai_execution_challenge_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'Execution challenge history cannot be removed'; end if;
    if row(new.id,new.session_ref,new.request_id,new.execution_instance_id,new.public_key,new.key_fingerprint,new.nonce,new.issued_at,new.expires_at)
       is distinct from row(old.id,old.session_ref,old.request_id,old.execution_instance_id,old.public_key,old.key_fingerprint,old.nonce,old.issued_at,old.expires_at)
    then raise exception 'Execution challenge identity and original deadline are immutable'; end if;
    if old.consumed_at is not null or new.consumed_at is null then raise exception 'Execution challenge consumption is irreversible'; end if;
    new.consumed_at=clock_timestamp();
    if new.consumed_at>=old.expires_at then raise exception 'Execution challenge expired before consumption'; end if;
    return new;
end;
$$;
create trigger enterprise_ai_execution_challenge_immutable before update or delete on enterprise_ai_execution_challenge
    for each row execute function enterprise_ai_execution_challenge_guard();

create function enterprise_ai_execution_instance_guard() returns trigger language plpgsql as $$
declare source enterprise_ai_execution_challenge; origin enterprise_ai_desktop_session;
begin
    if tg_op<>'INSERT' then raise exception 'Execution instance proof history is immutable'; end if;
    select * into source from enterprise_ai_execution_challenge where id=new.challenge_id;
    select * into origin from enterprise_ai_desktop_session where ref=source.session_ref;
    if source.consumed_at is null or new.id<>source.execution_instance_id or new.session_ref<>source.session_ref
       or new.public_key<>source.public_key or new.key_fingerprint<>source.key_fingerprint
       or new.registered_at<>source.consumed_at or new.expires_at<>origin.expires_at
       or origin.revoked_at is not null or origin.purpose<>'NORMAL' or origin.expires_at<=clock_timestamp()
    then raise exception 'Execution instance does not match its consumed Desktop challenge'; end if;
    return new;
end;
$$;
create trigger enterprise_ai_execution_instance_immutable before insert or update or delete on enterprise_ai_execution_instance
    for each row execute function enterprise_ai_execution_instance_guard();
