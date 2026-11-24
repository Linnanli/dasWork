#!/bin/sh
set -eu

# The installed wheel supplies the native extension. Python files and data
# resolve to the selected read-only Git export.
overlay="$(mktemp -d)"
mkdir "$overlay/litellm"
cp -as /product/litellm/. "$overlay/litellm/"
native="$(python -c 'from litellm.rust_bridge import _native; print(_native.__file__)')"
ln -s "$native" "$overlay/litellm/rust_bridge/"
export PYTHONPATH="$overlay:/product${PYTHONPATH:+:$PYTHONPATH}"
export PYTHONDONTWRITEBYTECODE=1
exec python -m uvicorn litellm.proxy.proxy_server:app "$@"
