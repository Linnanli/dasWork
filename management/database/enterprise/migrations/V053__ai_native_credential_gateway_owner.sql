-- Host-provisioned ownership only. Existing credentials are deliberately not backfilled from a hold or request declaration.
create table enterprise_ai_native_credential_gateway (
    credential_id uuid primary key references enterprise_ai_native_credential(id),
    service_id varchar(64) not null references enterprise_ai_gateway_service_identity(id),
    gateway_id varchar(64) not null references enterprise_ai_gateway_service_identity(gateway_id),
    admin_origin varchar(2048) not null check(admin_origin ~ '^https://'),
    admin_certificate_fingerprint char(64) not null check(admin_certificate_fingerprint ~ '^[0-9a-f]{64}$'),
    created_at timestamptz not null default clock_timestamp()
);
create function enterprise_ai_native_credential_gateway_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_GATEWAY_RETAINED'; end if;
    if new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id
            and c.contract_version='LITELLM_NATIVE_V1' and c.state='ISSUING' and c.send_started_at is null
            and c.xmin=pg_current_xact_id()::xid)
        or not exists(select 1 from enterprise_ai_gateway_service_identity i where i.id=new.service_id and i.gateway_id=new.gateway_id and i.state='LIVE')
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_ORIGIN_INVALID'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_credential_gateway_control before insert on enterprise_ai_native_credential_gateway
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_credential_gateway_guard before insert or update or delete on enterprise_ai_native_credential_gateway
    for each row execute function enterprise_ai_native_credential_gateway_guard();

create function enterprise_ai_native_gateway_issue_guard() returns trigger language plpgsql as $$
begin
    if new.contract_version='LITELLM_NATIVE_V1' and old.send_started_at is null and new.send_started_at is not null
        and not exists(select 1 from enterprise_ai_native_credential_gateway o join enterprise_ai_gateway_service_identity i
            on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE' where o.credential_id=new.id)
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_gateway_issue_guard before update on enterprise_ai_native_credential
    for each row execute function enterprise_ai_native_gateway_issue_guard();

create function enterprise_ai_native_gateway_hold_guard() returns trigger language plpgsql as $$
begin
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED'))
        and exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.contract_version='LITELLM_NATIVE_V1')
        and not exists(select 1 from enterprise_ai_native_credential_gateway o join enterprise_ai_gateway_service_identity i
            on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE'
            where o.credential_id=new.credential_id and o.service_id=new.service_id and o.gateway_id=new.gateway_id)
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_gateway_hold_guard before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_gateway_hold_guard();

create function enterprise_ai_native_gateway_failure_guard() returns trigger language plpgsql as $$
begin
    if exists(select 1 from enterprise_ai_native_request_hold h join enterprise_ai_native_credential c on c.id=h.credential_id
            where h.id=new.hold_id and c.contract_version='LITELLM_NATIVE_V1')
        and not exists(select 1 from enterprise_ai_native_request_hold h join enterprise_ai_native_credential_gateway o on o.credential_id=h.credential_id
            join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE'
            where h.id=new.hold_id and o.service_id=new.service_id and o.gateway_id=new.gateway_id)
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_gateway_failure_guard before insert on enterprise_ai_native_authentication_failure
    for each row execute function enterprise_ai_native_gateway_failure_guard();
