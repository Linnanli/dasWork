#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 || ! "$1" =~ ^[0-9a-f]{40}$ || -z "$2" ]]; then
  echo 'Usage: bash build-clean-room-image.sh <full-fork-commit> <image-tag>' >&2
  exit 2
fi

fork_commit="$1"
image_tag="$2"
runtime_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "$runtime_dir/../.." && pwd)"

subtree="$(git -C "$repo_dir" rev-parse --verify HEAD:litellm)"
[[ "$(git -C "$repo_dir" cat-file -t "$subtree")" == tree ]] || {
  echo 'The committed LiteLLM path must be a subtree.' >&2
  exit 1
}

# The squash commit records the source commit and tree in an ordinary clone.
matched_tree=false
while read -r imported_commit imported_tree; do
  if [[ "$imported_tree" == "$subtree" ]] &&
    git -C "$repo_dir" show -s --format=%B "$imported_commit" | grep -Fxq 'git-subtree-dir: litellm'; then
    matched_tree=true
    break
  fi
done < <(git -C "$repo_dir" log HEAD --format='%H %T' --fixed-strings \
  --grep="git-subtree-split: $fork_commit")
[[ "$matched_tree" == true ]] || {
  echo 'The committed LiteLLM tree does not match the selected fork import.' >&2
  exit 1
}

context_dir="$(mktemp -d "${TMPDIR:-/tmp}/daswork-clean-room-build.XXXXXX")"
trap 'rm -rf -- "$context_dir"' EXIT
git -C "$repo_dir" archive --format=tar "$subtree" | tar -xf - -C "$context_dir"
[[ -f "$context_dir/daswork_enterprise/Dockerfile" ]] || {
  echo 'The imported commit lacks the clean-room Dockerfile.' >&2
  exit 1
}
if [[ -e "$context_dir/enterprise" || -L "$context_dir/enterprise" ||
      -e "$context_dir/litellm/proxy/enterprise" || -L "$context_dir/litellm/proxy/enterprise" ]]; then
  echo 'The committed LiteLLM tree contains an upstream enterprise path.' >&2
  exit 1
fi

docker build --file "$context_dir/daswork_enterprise/Dockerfile" \
  --label 'org.daswork.litellm-runtime=clean-room' \
  --label "org.daswork.source-commit=$fork_commit" \
  --label "org.daswork.source-tree=$subtree" \
  --tag "$image_tag" "$context_dir"
