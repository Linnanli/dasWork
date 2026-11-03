#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
enterprise_env_file=${ENTERPRISE_ENV_FILE:-.env.enterprise}
native_env_file=${ENTERPRISE_NATIVE_ENV_FILE:-.env.enterprise-native}
for env_file in "$enterprise_env_file" "$native_env_file"; do
  if [[ ! -f "$env_file" ]]; then
    echo '缺少企业或原生接入环境文件；请参阅 docs/enterprise-native-deployment.md。' >&2
    exit 1
  fi
done
# The default checks interpolation without printing credentials or changing any services.
if [[ $# -eq 0 ]]; then
  set -- config --quiet
fi
exec docker compose --project-name daswork-enterprise \
  --env-file "$enterprise_env_file" --env-file "$native_env_file" \
  -f compose.enterprise.yml -f compose.enterprise-native.yml "$@"
