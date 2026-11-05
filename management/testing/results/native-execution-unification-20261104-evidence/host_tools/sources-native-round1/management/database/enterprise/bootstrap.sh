#!/usr/bin/env bash
set -euo pipefail
# The official image's initial temporary server accepts Unix sockets only.
export POSTGRES_HOST=/var/run/postgresql POSTGRES_PORT=5432
exec bash /opt/enterprise-database/migrate.sh
