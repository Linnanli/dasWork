#!/usr/bin/env bash
set -euo pipefail

# Electron uses a real Secret Service session for the isolated test profile.
exec dbus-run-session -- bash -c '
  set -euo pipefail
  export XDG_CURRENT_DESKTOP=GNOME
  export XDG_DATA_HOME
  XDG_DATA_HOME=$(mktemp -d "${RUNNER_TEMP:-/tmp}/daswork-keyring.XXXXXX")
  trap '\''rm -rf -- "$XDG_DATA_HOME"'\'' EXIT
  openssl rand -hex 32 | gnome-keyring-daemon --components=secrets --unlock >/dev/null
  "$@"
' daswork-runtime-e2e "$@"
