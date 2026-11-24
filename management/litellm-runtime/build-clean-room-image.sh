#!/usr/bin/env bash
set -euo pipefail

runtime_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "$runtime_dir/../.." && pwd)"
upstream_base=8b304fa46
approved_base=b2bae43fdefdeab4ac7aae08dba402dbd9dddff7
product_paths=(litellm ':(exclude)litellm/enterprise' ':(exclude)litellm/litellm/proxy/enterprise')

product_export() {
  local source="$1" target="$2" source_commit source_tree product_tree
  if [[ "$source" != --worktree ]]; then
    source_commit="$(git -C "$repo_dir" rev-parse --verify "$source^{commit}")"
    source_tree="$source_commit"
  else
    source_commit="$(git -C "$repo_dir" rev-parse HEAD)"
  fi

  mkdir -- "$target"
  git clone --quiet --shared --no-checkout "$repo_dir" "$target"
  git -C "$target" checkout --quiet --detach "$approved_base"
  local manifest
  manifest="$(git -C "$target" rev-parse --absolute-git-dir)/daswork-export"

  if [[ "$source" == --worktree ]]; then
    # Snapshot the current product delta without touching the main index.
    source_tree="$(
      cd "$repo_dir"
      export GIT_INDEX_FILE="$manifest.index"
      git --git-dir="$target/.git" --work-tree="$repo_dir" read-tree "$source_commit"
      git --git-dir="$target/.git" --work-tree="$repo_dir" add -A -- "${product_paths[@]}"
      git --git-dir="$target/.git" write-tree
    )"
    rm -- "$manifest.index"
  fi

  git -C "$target" diff --relative=litellm --binary --full-index --no-renames \
    "$upstream_base" "$source_tree" -- "${product_paths[@]}" > "$manifest.patch"
  if [[ -s "$manifest.patch" ]]; then
    git -C "$target" apply --index "$manifest.patch"
  fi
  product_tree="$(git -C "$target" write-tree)"
  git -C "$target" diff --cached --name-status --no-renames -z > "$manifest.files"
  printf 'main_commit=%s\nproduct_tree=%s\npatch_sha256=%s\n' \
    "$source_commit" "$product_tree" "$(shasum -a 256 "$manifest.patch" | cut -d ' ' -f 1)" | tee "$manifest"
}

if [[ $# == 3 && "$1" == --export ]]; then
  product_export "$2" "$(cd -- "$(dirname -- "$3")" && pwd)/$(basename -- "$3")"
  exit
fi

if [[ $# != 4 || ! "$1" =~ ^[0-9a-f]{40}$ || ! "$3" =~ ^[0-9a-f]{40}$ || -z "$4" ]]; then
  echo 'Usage: bash build-clean-room-image.sh --export <main-commit|--worktree> <new-directory>' >&2
  echo '       bash build-clean-room-image.sh <main-commit> <product-worktree> <product-commit> <image-tag>' >&2
  exit 2
fi

main_commit="$1"
product_repo="$2"
product_commit="$3"
image_tag="$4"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/daswork-clean-room-build.XXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT
product_export "$main_commit" "$scratch/export"
source_tree="$(git -C "$scratch/export" write-tree)"
if [[ "$(git -C "$product_repo" rev-parse --verify "$product_commit^{tree}")" != "$source_tree" ]]; then
  echo 'The frozen product commit differs from the main commit export.' >&2
  exit 1
fi

context_dir="$scratch/context"
mkdir -- "$context_dir"
git -C "$product_repo" archive --format=tar "$product_commit" | tar -xf - -C "$context_dir"
if [[ -e "$context_dir/enterprise" || -L "$context_dir/enterprise" ||
      -e "$context_dir/litellm/proxy/enterprise" || -L "$context_dir/litellm/proxy/enterprise" ]]; then
  echo 'The exported product contains an upstream enterprise path.' >&2
  exit 1
fi

dockerfile="$context_dir/daswork_enterprise/Dockerfile"
lock_sha="$(shasum -a 256 "$context_dir/uv.lock" | cut -d ' ' -f 1)"
docker build --file "$dockerfile" --iidfile "$scratch/image-id" \
  --label 'org.daswork.litellm-runtime=clean-room' \
  --label "org.daswork.main-commit=$main_commit" \
  --label "org.daswork.source-commit=$product_commit" \
  --label "org.daswork.source-tree=$source_tree" \
  --label "org.daswork.uv-lock-sha256=$lock_sha" \
  --tag "$image_tag" "$context_dir"

printf 'product_commit=%s\nuv_lock_sha256=%s\n' "$product_commit" "$lock_sha"
awk '/^FROM / { print "base_image=" $2 }' "$dockerfile" | sort -u
docker image inspect "$(cat "$scratch/image-id")" --format 'image_id={{.Id}} platform={{.Os}}/{{.Architecture}}'
