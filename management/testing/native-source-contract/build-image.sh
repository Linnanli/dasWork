#!/usr/bin/env bash
set -euo pipefail
fixture_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "$fixture_dir/../../.." && pwd)"
source_dir="$repo_dir/reference-projects/litellm"
commit=246c0e126b6ef09654af058a9f0cb966ad78c18d
patch_id=none
image_tag=daswork/litellm-native-source-contract:246c0e12
runtime_dir="$repo_dir/management/litellm-runtime"
patch_bundle="$runtime_dir/off-peak-dates-v1"
case "${1:-}" in
  "") [[ "$#" == 0 ]] || { echo 'Unexpected arguments' >&2; exit 1; } ;;
  --off-peak-dates)
    [[ "$#" == 1 ]] || { echo 'Unexpected arguments' >&2; exit 1; }
    patch_id=daswork-router-cost-replay-off-peak-dates-v1
    image_tag=daswork/litellm-native-source-contract:246c0e12-off-peak-dates-v1
    ;;
  --installed-baseline)
    [[ "$#" == 1 ]] || { echo 'Unexpected arguments' >&2; exit 1; }
    exec bash "$runtime_dir/build-image.sh" --test-baseline
    ;;
  *) echo 'Usage: build-image.sh [--off-peak-dates|--installed-baseline]' >&2; exit 1 ;;
esac
[[ "$(git -C "$source_dir" rev-parse HEAD)" == "$commit" ]] || { echo 'Fixed reference commit mismatch' >&2; exit 1; }
context_dir="$(mktemp -d "${TMPDIR:-/tmp}/daswork-native-source.XXXXXX")"
trap 'rm -rf -- "$context_dir"' EXIT
git -C "$source_dir" archive --format=tar --output="$context_dir/source.tar" "$commit"
tar -xf "$context_dir/source.tar" -C "$context_dir" litellm enterprise/litellm_enterprise enterprise/pyproject.toml litellm-proxy-extras/litellm_proxy_extras litellm-proxy-extras/pyproject.toml schema.prisma pyproject.toml
rm "$context_dir/source.tar"
if [[ "$patch_id" != none ]]; then
  python3 "$patch_bundle/apply-patches.py" "$context_dir"
fi
cp "$fixture_dir/Dockerfile" "$context_dir/Dockerfile"
cp "$fixture_dir/start_proxy.py" "$context_dir/start_proxy.py"
cp "$fixture_dir/check-cost-replay.py" "$context_dir/check-cost-replay.py"
cp "$repo_dir/management/backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json" "$context_dir/pricing-schema.json"
cp "$patch_bundle/manifest.json" "$context_dir/runtime-patch-manifest.json"
docker build --network=none --build-arg "DASWORK_RUNTIME_PATCH=$patch_id" --tag "$image_tag" "$context_dir"
