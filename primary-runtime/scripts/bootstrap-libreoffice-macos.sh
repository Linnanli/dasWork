#!/usr/bin/env bash
set -euo pipefail

target="${1:?Expected a macOS target}"
work="${2:?Expected a bootstrap working directory}"
lock="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)/libreoffice-build.lock.json"
case "$target" in
  darwin-x64) arch=x86_64; bottle_tag=sequoia ;;
  darwin-arm64) arch=arm64; bottle_tag=arm64_sequoia ;;
  *) echo "Unsupported macOS LibreOffice target: $target" >&2; exit 1 ;;
esac
test "$(uname -m)" = "$arch"
export HOMEBREW_NO_AUTO_UPDATE=1
if ! command -v autoconf >/dev/null; then brew install autoconf; fi
if ! command -v pkg-config >/dev/null; then brew install pkgconf; fi

expected="$(jq -r --arg target "$target" '.bootstrapTools.gnuMake.bottleSha256[$target]' "$lock")"
formula="$(brew info --json=v2 make | jq -r --arg tag "$bottle_tag" '.formulae[0].bottle.stable.files[$tag].sha256')"
test "$formula" = "$expected"
brew fetch --force-bottle make
bottle="$(brew --cache --force-bottle make)"
test "$(shasum -a 256 "$bottle" | cut -d ' ' -f 1)" = "$expected"
brew install make
gmake --version | sed -n '1p'

mkdir -p "$work"
for tool in automake gperf; do
  version="$(jq -r --arg tool "$tool" '.bootstrapTools[$tool].version' "$lock")"
  expected="$(jq -r --arg tool "$tool" '.bootstrapTools[$tool].sourceSha256' "$lock")"
  extension=tar.gz
  if [[ "$tool" = automake ]]; then extension=tar.xz; fi
  archive="$work/$tool-$version.$extension"
  curl --fail --location --retry 3 --connect-timeout 30 --max-time 300 \
    --output "$archive" "https://ftpmirror.gnu.org/gnu/$tool/$tool-$version.$extension"
  test "$(shasum -a 256 "$archive" | cut -d ' ' -f 1)" = "$expected"
  tar -xf "$archive" -C "$work"
  (
    cd "$work/$tool-$version"
    ./configure --prefix="$work/install"
    gmake -j3
    gmake install
  )
done
