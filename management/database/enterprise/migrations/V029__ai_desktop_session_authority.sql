-- Desktop login authority only. Neither an execution-instance registration nor inference qualification.
create table enterprise_ai_desktop_identity (
    instance_id integer primary key references enterprise_instance(id),
    public_id uuid not null unique default gen_random_uuid(),
    created_at timestamptz not null default clock_timestamp()
);
insert into enterprise_ai_desktop_identity(instance_id) values (1);

create table enterprise_ai_desktop_session (
    ref uuid primary key,
    instance_id integer not null references enterprise_ai_desktop_identity(instance_id),
    token_fingerprint char(64) not null unique check (token_fingerprint ~ '^[0-9a-f]{64}$'),
    actor_id bigint not null references sys_user(user_id) check (actor_id>0),
    auth_version bigint not null check (auth_version>0),
    credential_generation bigint not null check (credential_generation>=0),
    purpose varchar(24) not null check (purpose in ('NORMAL','PASSWORD_CHANGE')),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    revoked_at timestamptz,
    check (expires_at>issued_at),
    check (purpose<>'NORMAL' or expires_at<=issued_at+interval '8 hours')
);
create index enterprise_ai_desktop_session_actor on enterprise_ai_desktop_session(actor_id,auth_version);

create function enterprise_ai_desktop_identity_guard() returns trigger language plpgsql as $$
begin
    raise exception 'Desktop enterprise identity is immutable';
end;
$$;
create trigger enterprise_ai_desktop_identity_immutable before update or delete on enterprise_ai_desktop_identity
    for each row execute function enterprise_ai_desktop_identity_guard();

create function enterprise_ai_desktop_session_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'Desktop session authority history cannot be removed'; end if;
    if row(new.ref,new.instance_id,new.token_fingerprint,new.actor_id,new.auth_version,new.credential_generation,new.purpose,new.issued_at,new.expires_at)
       is distinct from row(old.ref,old.instance_id,old.token_fingerprint,old.actor_id,old.auth_version,old.credential_generation,old.purpose,old.issued_at,old.expires_at)
    then raise exception 'Desktop session origin and original expiry are immutable'; end if;
    if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at
    then raise exception 'Desktop session revocation cannot be changed'; end if;
    if old.revoked_at is null and new.revoked_at is not null then new.revoked_at=clock_timestamp(); end if;
    return new;
end;
$$;
create trigger enterprise_ai_desktop_session_immutable before update or delete on enterprise_ai_desktop_session
    for each row execute function enterprise_ai_desktop_session_guard();
