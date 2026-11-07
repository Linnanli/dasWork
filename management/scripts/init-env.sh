#!/usr/bin/env bash
set -euo pipefail
echo "旧部署入口已停用。请使用 deployments/daswork/daswork；新环境不会自动接管旧数据。" >&2
exit 2
