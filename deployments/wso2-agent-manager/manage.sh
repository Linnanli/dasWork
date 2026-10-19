#!/usr/bin/env bash
set -euo pipefail
task_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
compose=(docker compose -f "$task_dir/compose.yml")
tools="dascowork-wso2-tools"
case "${1:-status}" in
  install)
    "${compose[@]}" up -d
    docker exec "$tools" bash -lc 'set -o pipefail; bash ./install.sh 2>&1 | tee /workspace/data/install.log'
    ;;
  start)
    "${compose[@]}" up -d
    docker exec "$tools" k3d cluster start amp-local
    ;;
  stop)
    docker exec "$tools" k3d cluster stop amp-local
    "${compose[@]}" stop
    ;;
  status)
    docker exec "$tools" k3d cluster list
    docker exec "$tools" kubectl get pods -A
    ;;
  logs)
    tail -n 80 "$task_dir/data/install.log"
    ;;
  credentials)
    docker exec "$tools" bash /home/wso2-amp/scripts/print-admin-credentials.sh http://console.amp.localhost:8080 amp-thunder
    ;;
  *)
    echo "Usage: $0 {install|start|stop|status|logs|credentials}" >&2
    exit 2
    ;;
esac
