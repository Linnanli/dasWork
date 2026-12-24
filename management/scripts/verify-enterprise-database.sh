#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# All writes belong to this disposable container. Existing compose databases and
# volumes are never used, reset or removed by this verification command.
probe="daswork-native-baseline-$$_$(date +%s)"
probe_id=''
work=$(mktemp -d)
cleanup() {
  if [[ -n "$probe_id" ]]; then docker rm -f "$probe_id" >/dev/null; fi
  rm -rf "$work"
}
trap cleanup EXIT
probe_id=$(docker run -d --name "$probe" --label daswork.verification=enterprise-native-baseline \
  --tmpfs /var/lib/postgresql/data:rw \
  -e POSTGRES_USER=native_probe -e POSTGRES_PASSWORD=isolated-native-probe \
  -e POSTGRES_DB=native_probe postgres:17-alpine)
echo "Disposable PostgreSQL container: $probe_id"
ready=false
for _ in {1..60}; do
  if docker exec "$probe_id" pg_isready -U native_probe -d native_probe >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
[[ "$ready" == true ]] || { echo 'Disposable PostgreSQL did not become ready.' >&2; exit 1; }
docker cp database/enterprise "$probe_id:/opt/enterprise-database" >/dev/null
migrate() {
  docker exec -e POSTGRES_DB="$1" -e POSTGRES_HOST=/var/run/postgresql "$probe_id" \
    bash "${2:-/opt/enterprise-database}/migrate.sh"
}
sql() {
  docker exec "$probe_id" psql --no-psqlrc -v ON_ERROR_STOP=1 -At -U native_probe -d "$1" -c "$2"
}
snapshot() {
  # Include rows as well as every user schema: a rejection must preserve both.
  docker exec "$probe_id" pg_dump --no-owner --no-privileges -U native_probe -d "$1" \
    | sed '/^\\restrict /d; /^\\unrestrict /d' > "$2"
}
refuses_unchanged() {
  snapshot "$1" "$work/before.sql"
  if migrate "$1" >"$work/rejection.log" 2>&1; then
    echo "Unsupported database was accepted: $1" >&2; exit 1
  fi
  snapshot "$1" "$work/after.sql"
  cmp "$work/before.sql" "$work/after.sql" >/dev/null || { echo "Rejection changed schema, data or history: $1" >&2; exit 1; }
}
migrate native_probe >/dev/null
docker exec "$probe_id" psql --no-psqlrc -v ON_ERROR_STOP=1 -U native_probe -d native_probe \
  -f /opt/enterprise-database/verify-contract.sql >/dev/null
# Matching applied history may coexist with real business data in other schemas.
sql native_probe "create schema retained_business; create table retained_business.existing_data(id integer,content text); insert into retained_business.existing_data values(23,'preserve matching-history data')" >/dev/null
snapshot native_probe "$work/fresh.sql"
migrate native_probe >/dev/null
snapshot native_probe "$work/repeated.sql"
cmp "$work/fresh.sql" "$work/repeated.sql" >/dev/null
migrations=(database/enterprise/migrations/V[0-9]*__*.sql)
[[ $(sql native_probe 'select count(*) from enterprise_schema_history') == "${#migrations[@]}" ]]
for rejected in checksum old_history unknown_version; do
  docker exec "$probe_id" createdb -U native_probe -T native_probe "$rejected"
done
sql checksum "update enterprise_schema_history set checksum=repeat('0',64) where version='V001'" >/dev/null
sql old_history "update enterprise_schema_history set description='ai_operation_and_preview',checksum=repeat('1',64) where version='V009'" >/dev/null
sql unknown_version "insert into enterprise_schema_history(version,description,checksum) values('V999','unknown',repeat('2',64))" >/dev/null
refuses_unchanged checksum
refuses_unchanged old_history
refuses_unchanged unknown_version
for rejected in existing_table existing_function custom_table custom_function custom_type custom_shell_type empty_history_custom; do
  docker exec "$probe_id" createdb -U native_probe "$rejected"
done
sql existing_table 'create table existing_data(id integer)' >/dev/null
sql existing_function 'create function existing_function() returns integer language sql as $$select 1$$' >/dev/null
sql custom_table "create schema business; create table business.existing_data(id integer,content text); insert into business.existing_data values(17,'preserve original business row')" >/dev/null
sql custom_function 'create schema business; create function business.existing_function() returns integer language sql as $$select 1$$' >/dev/null
sql custom_type "create schema business; create type business.existing_state as enum('KEEP')" >/dev/null
sql custom_shell_type 'create schema business; create type business.existing_shell' >/dev/null
sql empty_history_custom "create table public.enterprise_schema_history(version varchar(16),description varchar(200),checksum char(64)); create schema business; create sequence business.existing_sequence start with 73; create view business.existing_view as select 42 as original_value" >/dev/null
refuses_unchanged existing_table
refuses_unchanged existing_function
for rejected in custom_table custom_function custom_type custom_shell_type empty_history_custom; do
  refuses_unchanged "$rejected"
done
for rejected in custom_table custom_function custom_type custom_shell_type; do
  [[ $(sql "$rejected" "select to_regclass('public.enterprise_schema_history') is null") == t ]]
done
# A late V009 failure rolls back every native object and its history row. The
# already committed, unchanged general enterprise migrations remain resumable.
docker exec "$probe_id" createdb -U native_probe failed_native
docker exec "$probe_id" bash -c 'cp -a /opt/enterprise-database /opt/failed-baseline; printf "\nselect missing_native_baseline_function();\n" >> /opt/failed-baseline/migrations/V009__litellm_native_baseline.sql'
if migrate failed_native /opt/failed-baseline >"$work/failure.log" 2>&1; then echo 'Late baseline failure was not rejected.' >&2; exit 1; fi
[[ $(sql failed_native 'select count(*) from enterprise_schema_history') == 8 ]]
[[ $(sql failed_native "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname like 'enterprise_ai_%'") == 0 ]]
migrate failed_native >/dev/null
echo 'Enterprise native baseline checks passed: isolated fresh/repeated install, native contracts, history/checksum/unknown-database refusal before DDL, transactional rollback and retry.'
