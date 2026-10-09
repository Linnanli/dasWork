#!/usr/bin/env bash
set -euo pipefail
umask 077
database_root=$(cd "$(dirname "$0")" && pwd)
sql_input=$(mktemp)
trap 'rm -f "$sql_input"' EXIT

cat > "$sql_input" <<'SQL'
\set ON_ERROR_STOP on
select pg_advisory_lock(741024028);
begin;
create table if not exists enterprise_schema_history (
    version varchar(16) primary key,
    description varchar(200) not null,
    checksum char(64) not null,
    applied_at timestamptz not null default now()
);
do $$
begin
    if not exists (select 1 from enterprise_schema_history) and exists (
        select 1 from pg_tables where schemaname = 'public'
        and tablename <> 'enterprise_schema_history'
    ) then
        raise exception 'Enterprise baseline requires an empty database; existing databases are not upgraded implicitly';
    end if;
end;
$$;
commit;
SQL

for migration in "$database_root"/migrations/V[0-9]*__*.sql; do
  filename=$(basename "$migration")
  version=${filename%%__*}
  description=${filename#*__}
  description=${description%.sql}
  [[ "$version" =~ ^V[0-9]+$ && "$description" =~ ^[a-z0-9_]+$ ]] || { echo 'Invalid migration filename.' >&2; exit 1; }
  [[ "$migration" != *"'"* && "$migration" != *$'\n'* ]] || { echo 'Invalid migration path.' >&2; exit 1; }
  if command -v sha256sum >/dev/null; then
    checksum=$(sha256sum "$migration" | cut -d' ' -f1)
  else
    checksum=$(shasum -a 256 "$migration" | cut -d' ' -f1)
  fi
  cat >> "$sql_input" <<SQL
do \$\$
begin
  if exists (select 1 from enterprise_schema_history where version='$version' and checksum <> '$checksum') then
    raise exception 'Migration checksum mismatch: $version';
  end if;
end;
\$\$;
select not exists(select 1 from enterprise_schema_history where version='$version') as apply_migration \gset
\if :apply_migration
begin;
\i '$migration'
insert into enterprise_schema_history(version,description,checksum) values('$version','$description','$checksum');
commit;
\endif
SQL
done
printf 'select pg_advisory_unlock(741024028);\n' >> "$sql_input"
PGPASSWORD=${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required} psql \
  --no-psqlrc --host="${POSTGRES_HOST:-127.0.0.1}" --port="${POSTGRES_PORT:-5432}" \
  --username="${POSTGRES_USER:?POSTGRES_USER is required}" --dbname="${POSTGRES_DB:?POSTGRES_DB is required}" \
  --file="$sql_input"
