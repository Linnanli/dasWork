#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -e .env.enterprise ]]; then
  echo '.env.enterprise 已存在，保持原配置。'
  exit 0
fi
umask 077
cat > .env.enterprise <<EOF
ENTERPRISE_POSTGRES_DB=dascowork_enterprise
ENTERPRISE_POSTGRES_USER=dascowork_enterprise
ENTERPRISE_POSTGRES_PORT=15433
ENTERPRISE_POSTGRES_PASSWORD=$(openssl rand -hex 24)
ENTERPRISE_REDIS_PORT=16380
ENTERPRISE_REDIS_PASSWORD=$(openssl rand -hex 24)
ENTERPRISE_DELIVERY_REDIS_PORT=16381
ENTERPRISE_DELIVERY_REDIS_PASSWORD=$(openssl rand -hex 24)
ENTERPRISE_DELIVERY_KEY=$(openssl rand -base64 32)
ENTERPRISE_JWT_SECRET=$(openssl rand -hex 32)
ENTERPRISE_BACKEND_PORT=18081
ENTERPRISE_WEB_PORT=8002
ENTERPRISE_IMAGE_TAG=local
ENTERPRISE_IMPORT_MAX_BYTES=10485760
ENTERPRISE_IMPORT_MAX_ROWS=5000
ENTERPRISE_IMPORT_VALIDATED=false
EOF
chmod 600 .env.enterprise
echo '已创建权限为 600 的 .env.enterprise；容量验收前默认关闭上传。'
