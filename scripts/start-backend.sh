#!/usr/bin/env bash
set -euo pipefail

daswork="$(dirname "${BASH_SOURCE[0]}")/../deployments/daswork/daswork"
if [[ $# -eq 0 ]]; then
    exec "$daswork" up --dev
elif [[ $# -eq 1 && $1 == --no-build ]]; then
    exec "$daswork" up
fi

echo "用法：$0 [--no-build]" >&2
exit 2
