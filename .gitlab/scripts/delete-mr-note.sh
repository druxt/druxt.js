#!/usr/bin/env bash
# Delete every merge-request note of this user's that carries a marker.
#
# Usage: delete-mr-note.sh <marker>
#
# The counterpart to upsert-mr-note.sh. A failure note that stays after the
# failure is fixed is worse than no note: it reports a problem that no longer
# exists, and a reviewer has no way to tell it is stale.
#
# Absence of a matching note is success, not an error: the common case is a
# pipeline that never failed in the first place.
#
# Environment: see mr-note-lib.sh.

set -euo pipefail

script_dir="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source-path=SCRIPTDIR source=mr-note-lib.sh
. "$script_dir/mr-note-lib.sh"

marker="${1:?usage: delete-mr-note.sh <marker>}"

require_token

url="$(notes_url)"

# Every note with the marker goes, not the first alone: a create that was
# recorded twice leaves two. After each delete the notes are read again, so
# the script ends on what is there, not on what a delete answered. A delete
# whose answer was lost has still removed its note, and one that changed
# nothing fails the script on the next look.
deleted=0
last_id=""
while :; do
  existing_id="$(own_note_id "$marker")"
  [ -n "$existing_id" ] || break
  if [ "$existing_id" = "$last_id" ]; then
    echo "Note ${existing_id} carries ${marker} and is still there after a delete." >&2
    exit 1
  fi
  api_curl --request DELETE "${url}/${existing_id}" > /dev/null || true
  last_id="$existing_id"
  deleted=$((deleted + 1))
done

if [ "$deleted" -gt 0 ]; then
  echo "Deleted ${deleted} merge-request note(s); the last was ${last_id}"
else
  echo "No note carries ${marker}; nothing to delete."
fi
