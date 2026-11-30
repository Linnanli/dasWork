#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../desktop-app"

if [[ ! -e .env ]]; then
    cp .env.example .env
fi

if [[ ! -x node_modules/.bin/electron-vite || ! -f node_modules/electron/path.txt ||
    package-lock.json -nt node_modules/.package-lock.json ]]; then
    npm ci
fi

client=vendors/codex-app-server-client
if [[ -f "$client/dist/index.js" && -f "$client/dist/index.cjs" && -f "$client/dist/src/index.d.ts" &&
    -z "$(find "$client/src" "$client/scripts" "$client/package.json" "$client"/tsconfig*.json package-lock.json \
        -newer "$client/dist/index.js" -print -quit)" ]]; then
    exec npm --ignore-scripts run dev
fi

exec npm run dev
