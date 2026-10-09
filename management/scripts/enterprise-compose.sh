#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .env.enterprise ]] || { echo '请先运行 scripts/init-enterprise-env.sh。' >&2; exit 1; }
exec docker compose --project-name dascowork-enterprise --env-file .env.enterprise -f compose.enterprise.yml "$@"
