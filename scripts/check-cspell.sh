#!/usr/bin/env sh
# cspell over this checkout as it is now: every file git tracks or would add,
# edits that are not committed included. Run from a worktree under .worktrees/
# cspell checks nothing in place, because the repository's exclude file ignores
# that directory and cspell honours it, so this copies the files to a scratch
# directory first.
set -eu
root="$(git rev-parse --show-toplevel)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
# The tracked files and the new ones git does not ignore. A file deleted here
# is still in the index, and a submodule is a directory: both are left out.
(
  cd "$root"
  git -c core.quotePath=false ls-files --cached --others --exclude-standard \
    | while IFS= read -r file; do
      if [ -f "$file" ] || [ -L "$file" ]; then printf '%s\n' "$file"; fi
    done \
    | tar -cf - -T -
) | (cd "$scratch" && tar -xf -)
cd "$scratch"
# Captured first, so set -e sees cspell's own status: a pipe into grep would
# report grep's, and a run full of spelling errors still prints a file count.
out="$(node "$root/node_modules/cspell/bin.mjs" lint --no-progress --no-must-find-files --gitignore --dot \
  "**/*.{js,mjs,ts,vue,json,md,yml,yaml}" "scripts/**/*.sh" 2>&1)" || { printf '%s\n' "$out" >&2; exit 1; }
printf '%s\n' "$out" >&2
printf '%s\n' "$out" | grep -q 'Files checked: [1-9]'
