-- Short-lived requested statistics files; no historical budget, charge, balance or collection authority.
create table enterprise_ai_usage_export (
    id uuid primary key,
    actor_id bigint not null references sys_user(user_id),
    actor_auth_version bigint not null check(actor_auth_version>0),
    origin_session_ref text not null check(length(origin_session_ref) between 1 and 256),
    organization_version bigint not null check(organization_version>0),
    scope_digest text not null check(scope_digest ~ '^[0-9a-f]{64}$'),
    source_as_of timestamptz not null,
    created_at timestamptz not null default clock_timestamp(),
    expires_at timestamptz not null,
    row_count integer not null check(row_count between 1 and 10000),
    csv_sha256 text not null check(csv_sha256 ~ '^[0-9a-f]{64}$'),
    csv_content bytea not null check(octet_length(csv_content) between 1 and 4194304),
    check(source_as_of<=created_at and expires_at>created_at and expires_at<=source_as_of+interval '24 hours')
);
create index native_usage_export_expiry on enterprise_ai_usage_export(expires_at);
create function enterprise_ai_usage_export_guard() returns trigger language plpgsql as $function$
begin
    if tg_op='UPDATE' then raise exception 'statistics export is immutable'; end if;
    if tg_op='DELETE' and old.expires_at>clock_timestamp() then raise exception 'statistics export is not expired'; end if;
    return old;
end $function$;
create trigger native_usage_export_guard before update or delete on enterprise_ai_usage_export
    for each row execute function enterprise_ai_usage_export_guard();
