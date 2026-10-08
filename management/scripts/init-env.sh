#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -e .env ]]; then
  echo '.env 已存在，保持原配置。'
  exit 0
fi
umask 077
postgres_password=$(openssl rand -hex 24)
redis_password=$(openssl rand -hex 24)
jwt_secret=$(openssl rand -hex 32)
cat > .env <<EOF
POSTGRES_DB=dascowork
POSTGRES_USER=dascowork
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=15432
POSTGRES_PASSWORD=${postgres_password}
REDIS_HOST=127.0.0.1
REDIS_PORT=16379
REDIS_PASSWORD=${redis_password}
MANAGEMENT_JWT_SECRET=${jwt_secret}
MANAGEMENT_PORT=8080
WEB_PORT=8000
EOF
echo '已创建权限为 600 的 .env；凭据不会提交到 Git。'

