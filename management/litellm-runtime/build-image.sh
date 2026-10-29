#!/usr/bin/env bash
set -euo pipefail
runtime_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "$runtime_dir/../.." && pwd)"
source_dir="$repo_dir/reference-projects/litellm"
commit=246c0e126b6ef09654af058a9f0cb966ad78c18d
patch_id=daswork-router-cost-replay-v1
patch_bundle=cost-replay-v1
image_tag=daswork/litellm-native-runtime:246c0e12-cost-replay-v1
case "${1:-}" in
  "") [[ "$#" == 0 ]] || { echo 'Unexpected arguments' >&2; exit 1; } ;;
  --baseline) [[ "$#" == 1 ]] || { echo 'Unexpected arguments' >&2; exit 1; }; patch_id=none; image_tag=daswork/litellm-native-runtime:246c0e12-unpatched ;;
  --off-peak-dates) [[ "$#" == 1 ]] || { echo 'Unexpected arguments' >&2; exit 1; }; patch_bundle=off-peak-dates-v1; patch_id=daswork-router-cost-replay-off-peak-dates-v1; image_tag=daswork/litellm-native-runtime:246c0e12-off-peak-dates-v1 ;;
  *) echo 'Usage: build-image.sh [--baseline|--off-peak-dates]' >&2; exit 1 ;;
esac
[[ "$(git -C "$source_dir" rev-parse HEAD)" == "$commit" ]] || { echo 'Fixed source commit mismatch' >&2; exit 1; }
[[ -z "$(git -C "$source_dir" status --porcelain)" ]] || { echo 'Fixed reference tree must be clean' >&2; exit 1; }
context_dir="$(mktemp -d "${TMPDIR:-/tmp}/daswork-native-runtime.XXXXXX")"
trap 'rm -rf -- "$context_dir"' EXIT
git -C "$source_dir" archive --format=tar --output="$context_dir/source.tar" "$commit"
tar -xf "$context_dir/source.tar" -C "$context_dir"
rm "$context_dir/source.tar"
if [[ "$patch_id" != none ]]; then
  python3 "$runtime_dir/$patch_bundle/apply-patches.py" "$context_dir"
fi
mkdir "$context_dir/daswork"
cp "$runtime_dir/Dockerfile" "$context_dir/daswork/Dockerfile"
cp "$runtime_dir/verify-runtime.py" "$runtime_dir/runtime-lock.json" "$runtime_dir/install-rust.py" "$runtime_dir/rust-toolchain-artifacts.json" "$context_dir/daswork/"
cp "$runtime_dir/$patch_bundle/manifest.json" "$context_dir/daswork/runtime-patch-manifest.json"
printf '%s\n' "$patch_id" > "$context_dir/daswork/runtime-patch.txt"
docker build --file "$context_dir/daswork/Dockerfile" --build-arg "DASWORK_RUNTIME_PATCH=$patch_id" --tag "$image_tag" "$context_dir"
