-- Gateway and deployment identities are separate authorities. Migration provisions no service or inference permission.
create table enterprise_ai_gateway_service_identity (
    id varchar(64) primary key check (id ~ '^[A-Za-z0-9._-]{1,64}$'),
    gateway_id varchar(64) not null unique check (gateway_id ~ '^[A-Za-z0-9._-]{1,64}$'),
    certificate_fingerprint char(64) not null unique check (certificate_fingerprint ~ '^[0-9a-f]{64}$'),
    state varchar(16) not null default 'LIVE' check (state in ('LIVE','REVOKED')),
    created_at timestamptz not null default now(),
    revoked_at timestamptz,
    check ((state='LIVE' and revoked_at is null) or (state='REVOKED' and revoked_at is not null))
);
create table enterprise_ai_gateway_service_event (
    id uuid primary key,
    identity_id varchar(64) not null references enterprise_ai_gateway_service_identity(id),
    event_type varchar(24) not null check (event_type in ('IDENTITY_REGISTERED','IDENTITY_REVOKED')),
    created_at timestamptz not null default now()
);
create trigger enterprise_ai_gateway_service_event_immutable before update or delete on enterprise_ai_gateway_service_event
    for each row execute function enterprise_ai_reject_snapshot_mutation();
create function enterprise_ai_gateway_service_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' or old.state<>'LIVE' or new.state<>'REVOKED'
        or (to_jsonb(new)-array['state','revoked_at'])<>(to_jsonb(old)-array['state','revoked_at']) then
        raise exception 'immutable gateway identity; revocation is permanent'; end if;
    return new;
end $$;
create trigger enterprise_ai_gateway_service_identity_guard before update or delete on enterprise_ai_gateway_service_identity
    for each row execute function enterprise_ai_gateway_service_guard();
-- Old V023 accounting records are retained without granting their gateway IDs an identity.
-- New requests need host-provisioned identities; old records still require that authenticated owner at each HTTP access.
alter table enterprise_ai_request add constraint enterprise_ai_request_gateway_owner
    foreign key(gateway_id) references enterprise_ai_gateway_service_identity(gateway_id) not valid;
