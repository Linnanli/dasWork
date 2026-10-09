#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# This explicitly selected project owns separate volumes; no default compose or host DB fallback.
exec bash scripts/enterprise-compose.sh exec -T postgres bash /opt/enterprise-database/migrate.sh
