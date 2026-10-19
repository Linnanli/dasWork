-- Independent mTLS service identities; neither Web sessions nor command HMAC authorize these channels.
create table enterprise_ai_deployment_service_identity (
    id varchar(64) primary key check (id ~ '^[A-Za-z0-9._-]{1,64}$'),
    worker_id varchar(64) not null check (worker_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    certificate_fingerprint char(64) not null unique check (certificate_fingerprint ~ '^[0-9a-f]{64}$'),
    role varchar(24) not null default 'COORDINATOR' check (role='COORDINATOR'),
    state varchar(16) not null default 'LIVE' check (state in ('LIVE','REVOKED')),
    created_at timestamptz not null default now(),
    revoked_at timestamptz,
    check ((state='LIVE' and revoked_at is null) or (state='REVOKED' and revoked_at is not null))
);
create unique index enterprise_ai_deployment_live_worker on enterprise_ai_deployment_service_identity(worker_id) where state='LIVE';
create table enterprise_ai_deployment_service_scope (
    identity_id varchar(64) not null references enterprise_ai_deployment_service_identity(id),
    environment_id varchar(64) not null references enterprise_ai_deployment_environment(id),
    state varchar(16) not null default 'LIVE' check (state in ('LIVE','REVOKED')),
    created_at timestamptz not null default now(),
    revoked_at timestamptz,
    primary key(identity_id,environment_id),
    check ((state='LIVE' and revoked_at is null) or (state='REVOKED' and revoked_at is not null))
);
create table enterprise_ai_deployment_service_event (
    id uuid primary key,
    identity_id varchar(64) not null references enterprise_ai_deployment_service_identity(id),
    environment_id varchar(64) references enterprise_ai_deployment_environment(id),
    event_type varchar(24) not null check (event_type in ('IDENTITY_REGISTERED','SCOPE_REGISTERED','IDENTITY_REVOKED','SCOPE_REVOKED')),
    created_at timestamptz not null default now()
);
create trigger enterprise_ai_deployment_service_event_immutable before update or delete on enterprise_ai_deployment_service_event
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_deployment_service_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' or old.state<>'LIVE' or new.state<>'REVOKED'
        or (to_jsonb(new)-array['state','revoked_at'])<>(to_jsonb(old)-array['state','revoked_at']) then
        raise exception 'immutable service identity or scope; revocation is permanent'; end if;
    return new;
end $$;
create trigger enterprise_ai_deployment_service_identity_guard before update or delete on enterprise_ai_deployment_service_identity
    for each row execute function enterprise_ai_deployment_service_guard();
create trigger enterprise_ai_deployment_service_scope_guard before update or delete on enterprise_ai_deployment_service_scope
    for each row execute function enterprise_ai_deployment_service_guard();
