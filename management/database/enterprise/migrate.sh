#!/usr/bin/env bash
set -euo pipefail
umask 077
database_root=$(cd "$(dirname "$0")" && pwd)
runner_work=$(mktemp -d)
sql_input="$runner_work/run.sql"
mkdir "$runner_work/migrations"
trap 'rm -rf "$runner_work"' EXIT

# Build the entire trusted manifest before connecting. Preflight checks every applied row
# before creating schema history or running any migration, including the first file.
manifest='['
ordinal=0
for migration in "$database_root"/migrations/V[0-9]*__*.sql; do
  filename=$(basename "$migration")
  version=${filename%%__*}
  description=${filename#*__}
  description=${description%.sql}
  ordinal=$((ordinal+1))
  expected_version=$(printf 'V%03d' "$ordinal")
  [[ "$version" == "$expected_version" && "$description" =~ ^[a-z0-9_]+$ ]] || { echo 'Migration manifest must be contiguous from V001.' >&2; exit 1; }
  [[ "$migration" != *"'"* && "$migration" != *$'\n'* ]] || { echo 'Invalid migration path.' >&2; exit 1; }
  # Execute the same private snapshot whose checksum enters preflight. A source
  # file changing during a long install must not bypass the validated manifest.
  cp "$migration" "$runner_work/migrations/$filename"
  if command -v sha256sum >/dev/null; then
    checksum=$(sha256sum "$runner_work/migrations/$filename" | cut -d' ' -f1)
  else
    checksum=$(shasum -a 256 "$runner_work/migrations/$filename" | cut -d' ' -f1)
  fi
  [[ "$checksum" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid migration checksum.' >&2; exit 1; }
  [[ "$ordinal" == 1 ]] || manifest+=','
  manifest+="{\"version\":\"$version\",\"description\":\"$description\",\"checksum\":\"$checksum\"}"
done
[[ "$ordinal" -ge 1 ]] || { echo 'Migration manifest is empty.' >&2; exit 1; }
manifest+=']'
cat > "$sql_input" <<SQL
\set ON_ERROR_STOP on
select pg_advisory_lock(741024028);
do \$preflight\$
declare
    expected jsonb := '$manifest'::jsonb;
    applied jsonb;
    applied_count integer;
    history_relation regclass := to_regclass('public.enterprise_schema_history');
    user_objects_exist boolean;
begin
    -- Business objects can live outside public. Only PostgreSQL-owned schemas
    -- are excluded; a same-named history table in another schema is not trusted.
    user_objects_exist := exists(
        select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname<>'information_schema' and n.nspname !~ '^pg_'
          and c.relkind in ('r','p','v','m','S','f') and c.oid is distinct from history_relation
    ) or exists(
        select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname<>'information_schema' and n.nspname !~ '^pg_'
    ) or exists(
        select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace
        where n.nspname<>'information_schema' and n.nspname !~ '^pg_'
          and t.typelem=0
          and (t.typrelid=0 or exists(select 1 from pg_class c where c.oid=t.typrelid and c.relkind='c'))
    );
    if history_relation is null then
        if user_objects_exist then
            raise exception 'Native baseline requires an empty database; existing databases are not upgraded or reset';
        end if;
        return;
    end if;
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''version'',version,''description'',description,''checksum'',checksum) order by version),''[]''::jsonb) from public.enterprise_schema_history' into applied;
    applied_count:=jsonb_array_length(applied);
    if applied_count=0 then
        if user_objects_exist then
            raise exception 'Empty migration history cannot adopt existing database objects';
        end if;
    elsif applied_count>jsonb_array_length(expected)
       or applied<>(select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) from jsonb_array_elements(expected) with ordinality e(value,ord) where ord<=applied_count) then
        raise exception 'Unsupported migration history or checksum mismatch; the native baseline does not upgrade retired AI schemas';
    end if;
end;
\$preflight\$;
begin;
create table if not exists public.enterprise_schema_history (
    version varchar(16) primary key,
    description varchar(200) not null,
    checksum char(64) not null,
    applied_at timestamptz not null default now()
);
commit;
SQL
for migration in "$runner_work"/migrations/V[0-9]*__*.sql; do
  filename=$(basename "$migration")
  version=${filename%%__*}
  description=${filename#*__}
  description=${description%.sql}
  if command -v sha256sum >/dev/null; then
    checksum=$(sha256sum "$migration" | cut -d' ' -f1)
  else
    checksum=$(shasum -a 256 "$migration" | cut -d' ' -f1)
  fi
  cat >> "$sql_input" <<SQL
select not exists(select 1 from public.enterprise_schema_history where version='$version') as apply_migration \gset
\if :apply_migration
begin;
\i '$migration'
insert into public.enterprise_schema_history(version,description,checksum) values('$version','$description','$checksum');
commit;
\endif
SQL
done
printf 'select pg_advisory_unlock(741024028);\n' >> "$sql_input"
PGPASSWORD=${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required} psql \
  --no-psqlrc --host="${POSTGRES_HOST:-127.0.0.1}" --port="${POSTGRES_PORT:-5432}" \
  --username="${POSTGRES_USER:?POSTGRES_USER is required}" --dbname="${POSTGRES_DB:?POSTGRES_DB is required}" \
  --file="$sql_input"
