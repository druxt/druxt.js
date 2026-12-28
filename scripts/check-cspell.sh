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
# The tracked files and the new ones git does not ignore, copied by Node from
# git's NUL-separated list. A name is then only ever a name: git quotes none
# of them, and none can be read as an option. A file deleted here is still in
# the index, and a submodule is a directory: both are left out. So is a file
# whose directory is now a file, or a link to another directory, which git
# lists until the change is staged.
(cd "$root" && git ls-files -z --cached --others --exclude-standard) | node -e '
const fs = require("node:fs")
const path = require("node:path")
const [root, scratch] = process.argv.slice(1)
// Whether a directory above the file is now a link: the file git lists is then
// one of another directory, read where that directory is.
const links = new Map()
const linked = (dir) => {
  if (dir === "." || dir === "") return false
  if (!links.has(dir)) {
    const stat = fs.lstatSync(path.join(root, dir), { throwIfNoEntry: false })
    links.set(dir, Boolean(stat && stat.isSymbolicLink()) || linked(path.dirname(dir)))
  }
  return links.get(dir)
}
for (const name of fs.readFileSync(0, "utf8").split("\0")) {
  if (!name) continue
  if (linked(path.dirname(name))) continue
  const from = path.join(root, name)
  let stat
  try {
    stat = fs.lstatSync(from, { throwIfNoEntry: false })
  } catch (error) {
    if (error.code !== "ENOTDIR") throw error
  }
  if (!stat || !(stat.isFile() || stat.isSymbolicLink())) continue
  const to = path.join(scratch, name)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  if (stat.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to)
  else fs.copyFileSync(from, to)
}
' "$root" "$scratch"
cd "$scratch"
# Captured first, so set -e sees cspell's own status: a pipe into grep would
# report grep's, and a run full of spelling errors still prints a file count.
out="$(node "$root/node_modules/cspell/bin.mjs" lint --no-progress --no-must-find-files --gitignore --dot \
  "**/*.{js,mjs,ts,vue,json,md,yml,yaml}" "scripts/**/*.sh" 2>&1)" || { printf '%s\n' "$out" >&2; exit 1; }
printf '%s\n' "$out" >&2
printf '%s\n' "$out" | grep -q 'Files checked: [1-9]'
