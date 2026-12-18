#!/usr/bin/env bash
# Installs a pinned Vale and the ai-tells style package, both checksum-verified.
#
# Usage: install-vale.sh <bin-dir> [<styles-dir>]
#
# Why not `vale sync`: it fetches whatever the package URL serves and verifies
# nothing. Here the version and its checksum move together, so a bump is a
# reviewed change rather than something that happens inside a job.
#
# Environment:
#   VALE_VERSION       pinned below. Overriding it requires VALE_SHA256 too,
#                      because the pinned checksums are for the pinned version.
#   VALE_SHA256        expected checksum of the Vale archive for this platform.
#   AI_TELLS_VERSION   pinned below. Same rule: override both or neither.
#   AI_TELLS_SHA256    expected checksum of the style package archive.
#
# Exit codes: 0 installed or already present, 1 checksum mismatch, 2 cannot run.

set -euo pipefail

bin_dir="${1:?usage: install-vale.sh <bin-dir> [<styles-dir>]}"
styles_dir="${2:-}"

pinned_vale="3.30.0"
pinned_ai_tells="1.37.0"
pinned_ai_tells_sha256="f8d1e981abbfbac1aa092d1623a1ac9bc935f0b15e8071e7a072915abddf0570"

vale_version="${VALE_VERSION:-$pinned_vale}"
ai_tells_version="${AI_TELLS_VERSION:-$pinned_ai_tells}"

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    asset="Linux_64-bit"
    pinned_vale_sha256="7405d6da97dc2484650a96fefad003f844ff968def2d7a816e6953f001ab4819" ;;
  Linux-aarch64|Linux-arm64)
    asset="Linux_arm64"
    pinned_vale_sha256="0ca729cfa7bf51f92033c7524a1c8ec9dfe8f6636935de0dc87d8a77ff5b0584" ;;
  Darwin-x86_64)
    asset="macOS_64-bit"
    pinned_vale_sha256="8e2f00a4b64a211b47ec97303c15cea6ded191d83baf3d548782194fbc4523fa" ;;
  Darwin-arm64)
    asset="macOS_arm64"
    pinned_vale_sha256="c8680746aef073cbb35d84b4e56de5c0d62d03e6d8b7eb6335410c145731cfdc" ;;
  *)
    echo "Unsupported platform: $(uname -s) $(uname -m)" >&2
    exit 2 ;;
esac

if [ "$vale_version" != "$pinned_vale" ] && [ -z "${VALE_SHA256:-}" ]; then
  echo "VALE_VERSION=${vale_version} is not the pinned ${pinned_vale}; set VALE_SHA256 for it." >&2
  exit 2
fi
if [ "$ai_tells_version" != "$pinned_ai_tells" ] && [ -z "${AI_TELLS_SHA256:-}" ]; then
  echo "AI_TELLS_VERSION=${ai_tells_version} is not the pinned ${pinned_ai_tells}; set AI_TELLS_SHA256 for it." >&2
  exit 2
fi
vale_sha256="${VALE_SHA256:-$pinned_vale_sha256}"
ai_tells_sha256="${AI_TELLS_SHA256:-$pinned_ai_tells_sha256}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# `sha256sum` on Linux, `shasum` on macOS. Either way the comparison is
# exact, and a mismatch removes the download so nothing later can run it.
verify() {
  local file="$1" expected="$2" actual
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | cut -d' ' -f1)"
  else
    actual="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  fi
  if [ "$actual" != "$expected" ]; then
    echo "checksum mismatch for $(basename "$file"): expected ${expected}, got ${actual}; refusing to install it." >&2
    rm -f "$file"
    return 1
  fi
}

# Bounded: a stalled release download must fail the job, not hang it.
fetch() {
  curl -sSfL --retry 3 --connect-timeout 15 --max-time 180 -o "$2" "$1"
}

# --- Vale --------------------------------------------------------------------

# `vale --version` prints `vale version X.Y.Z`; an unanchored grep would
# accept 3.17.10 when 3.17.1 is pinned, so the version is parsed out and
# compared exactly.
if [ -x "$bin_dir/vale" ] \
  && [ "$("$bin_dir/vale" --version 2>/dev/null | awk 'NR == 1 { print $NF }')" = "$vale_version" ]; then
  echo "vale ${vale_version} already installed in ${bin_dir}"
else
  archive="$work/vale.tar.gz"
  fetch "https://github.com/errata-ai/vale/releases/download/v${vale_version}/vale_${vale_version}_${asset}.tar.gz" "$archive"
  verify "$archive" "$vale_sha256" || exit 1
  tar -xzf "$archive" -C "$work" vale
  mkdir -p "$bin_dir"
  install -m 0755 "$work/vale" "$bin_dir/vale"
  echo "vale ${vale_version} installed in ${bin_dir}"
fi

# --- ai-tells ----------------------------------------------------------------

if [ -z "$styles_dir" ]; then
  exit 0
fi

marker="$styles_dir/ai-tells/.installed-version"
if [ -f "$marker" ] && [ "$(cat "$marker")" = "$ai_tells_version" ]; then
  echo "ai-tells ${ai_tells_version} already installed in ${styles_dir}"
else
  zip="$work/ai-tells.zip"
  fetch "https://github.com/tbhb/vale-ai-tells/releases/download/v${ai_tells_version}/ai-tells.zip" "$zip"
  verify "$zip" "$ai_tells_sha256" || exit 1

  # The package is a zip. Not every image has unzip, and every image that runs
  # this has one of the others.
  if command -v unzip >/dev/null 2>&1; then
    unzip -q -o "$zip" -d "$work/unpacked"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -m zipfile -e "$zip" "$work/unpacked"
  elif command -v bsdtar >/dev/null 2>&1; then
    mkdir -p "$work/unpacked" && bsdtar -xf "$zip" -C "$work/unpacked"
  else
    echo "No unzip, python3 or bsdtar available to unpack the style package." >&2
    exit 2
  fi

  if [ ! -d "$work/unpacked/ai-tells/styles/ai-tells" ]; then
    echo "The style package did not contain styles/ai-tells; its layout has changed." >&2
    exit 2
  fi
  mkdir -p "$styles_dir"
  rm -rf "$styles_dir/ai-tells"
  cp -R "$work/unpacked/ai-tells/styles/ai-tells" "$styles_dir/ai-tells"
  printf '%s\n' "$ai_tells_version" > "$marker"
  echo "ai-tells ${ai_tells_version} installed in ${styles_dir}"
fi

# --- the repository's own styles ----------------------------------------------
# vale/styles holds the rules this repository keeps itself. They are copied on
# every run, as they change with the repository and not with the pinned package.
own_styles="$(cd "$(dirname "$0")/.." && pwd)/vale/styles"
if [ -d "$own_styles" ]; then
  mkdir -p "$styles_dir"
  for style in "$own_styles"/*/; do
    name="$(basename "$style")"
    rm -rf "${styles_dir:?}/$name"
    cp -R "$style" "$styles_dir/$name"
    echo "style $name installed in ${styles_dir}"
  done
fi
