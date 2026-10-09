#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(bash scripts/enterprise-compose.sh)
probe="enterprise_migration_probe_$$_$(date +%s)"
existing_probe="${probe}_existing"
cleanup() {
  "${compose[@]}" exec -T postgres sh -c 'dropdb --if-exists -U "$POSTGRES_USER" "$1"' sh "$probe" >/dev/null
  "${compose[@]}" exec -T postgres sh -c 'dropdb --if-exists -U "$POSTGRES_USER" "$1"' sh "$existing_probe" >/dev/null
}
trap cleanup EXIT

"${compose[@]}" exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" "$1"' sh "$probe"
"${compose[@]}" exec -T -e "POSTGRES_DB=$probe" postgres bash /opt/enterprise-database/bootstrap.sh >/dev/null
"${compose[@]}" exec -T -e "POSTGRES_DB=$probe" postgres sh -c \
  'psql --no-psqlrc -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /opt/enterprise-database/verify-contract.sql' >/dev/null
"${compose[@]}" exec -T -e "POSTGRES_DB=$probe" postgres bash /opt/enterprise-database/migrate.sh >/dev/null

"${compose[@]}" exec -T -e "POSTGRES_DB=$probe" postgres sh -c \
  'psql --no-psqlrc -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh \
  "update enterprise_schema_history set checksum=repeat('0',64) where version='V001'" >/dev/null
if "${compose[@]}" exec -T -e "POSTGRES_DB=$probe" postgres bash /opt/enterprise-database/migrate.sh >/dev/null 2>&1; then
  echo 'Checksum mismatch was not rejected.' >&2
  exit 1
fi
"${compose[@]}" exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" "$1"' sh "$existing_probe"
"${compose[@]}" exec -T -e "POSTGRES_DB=$existing_probe" postgres sh -c \
  'psql --no-psqlrc -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "create table existing_data(id integer)"' >/dev/null
if "${compose[@]}" exec -T -e "POSTGRES_DB=$existing_probe" postgres bash /opt/enterprise-database/migrate.sh >/dev/null 2>&1; then
  echo 'Existing database baseline was not rejected.' >&2
  exit 1
fi
history=$("${compose[@]}" exec -T -e "POSTGRES_DB=$existing_probe" postgres sh -c \
  'psql --no-psqlrc -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh \
  "select count(*) from pg_tables where schemaname='public' and tablename='enterprise_schema_history'")
[[ "$history" == 0 ]] || { echo 'Rejected baseline left schema history behind.' >&2; exit 1; }
echo 'Enterprise database checks passed: fresh socket bootstrap, identity/state constraints, repeated migration, checksum rejection, existing-database refusal without schema changes.'
