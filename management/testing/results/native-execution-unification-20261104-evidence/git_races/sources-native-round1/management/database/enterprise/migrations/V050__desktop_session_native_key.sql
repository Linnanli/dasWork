-- One creation claim per normal Desktop session. Never store the native secret in business PG.
-- Historical task credentials retain their original identity and cleanup responsibilities.
create table enterprise_ai_session_key (
    session_ref uuid primary key references enterprise_ai_desktop_session(ref),
    specification jsonb not null check (jsonb_typeof(specification) = 'object'),
    claimed_at timestamptz not null default clock_timestamp(),
    native_fingerprint char(64) unique check (native_fingerprint ~ '^[0-9a-f]{64}$'),
    native_expires_at timestamptz,
    delivery_hash char(64) check (delivery_hash ~ '^[0-9a-f]{64}$'),
    check ((native_fingerprint is null) = (native_expires_at is null)),
    check (delivery_hash is null or native_fingerprint is not null),
    check (coalesce(specification->>'sessionRef' = session_ref::text, false)),
    check (coalesce(jsonb_typeof(specification->'durationSeconds') = 'number'
        and (specification->>'durationSeconds')::numeric > 0, false))
);

create function enterprise_ai_session_key_guard() returns trigger language plpgsql as $$
declare origin enterprise_ai_desktop_session%rowtype;
begin
    if tg_op = 'DELETE' then
        raise exception 'Session Key identity and cleanup evidence must be retained';
    end if;
    if tg_op = 'INSERT' then
        select * into strict origin from enterprise_ai_desktop_session where ref = new.session_ref for update;
        if origin.purpose <> 'NORMAL' or origin.revoked_at is not null or origin.expires_at <= clock_timestamp()
            or (new.specification->>'durationSeconds')::numeric <> extract(epoch from origin.expires_at - origin.issued_at)
            or new.native_fingerprint is not null or new.delivery_hash is not null then
            raise exception 'Session Key claim requires the original live normal-session duration';
        end if;
    else
        if new.session_ref is distinct from old.session_ref or new.specification is distinct from old.specification
            or new.claimed_at is distinct from old.claimed_at
            or (old.native_fingerprint is not null and (new.native_fingerprint is distinct from old.native_fingerprint
                or new.native_expires_at is distinct from old.native_expires_at))
            or (old.delivery_hash is not null and new.delivery_hash is distinct from old.delivery_hash) then
            raise exception 'Session Key creation and original expiry cannot be replaced or renewed';
        end if;
    end if;
    return new;
end $$;

create trigger enterprise_ai_session_key_guard before insert or update or delete on enterprise_ai_session_key
    for each row execute function enterprise_ai_session_key_guard();
