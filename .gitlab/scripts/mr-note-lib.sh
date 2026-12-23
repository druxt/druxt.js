#!/usr/bin/env bash
# Shared helpers for the merge-request note scripts. Sourced, not executed.
#
# Environment:
#   GITLAB_API_TOKEN       required by every caller. See require_token.
#   CI_API_V4_URL          required. Set by GitLab CI.
#   CI_PROJECT_ID          required. Set by GitLab CI. Never defaulted to a
#                          literal: that works in one repository and is
#                          silently wrong in every other.
#   CI_MERGE_REQUEST_PROJECT_ID  the project the merge request is in, set by
#                          GitLab CI on merge-request pipelines. It is used
#                          over CI_PROJECT_ID: a merge request from a fork
#                          runs its pipeline in the fork.
#   CI_MERGE_REQUEST_IID   required. Only set on merge-request pipelines.
#   MR_NOTE_INTERPRETER    optional. Force `python3` or `node` for JSON
#                          parsing. Auto-detected otherwise; exists so the
#                          tests can exercise both branches.
#   MR_NOTE_MAX_PAGES      optional. How many pages of 100 notes to search
#                          before giving up. Default: 100.
#   GITLAB_API_ALLOW_HTTP  optional. Set to 1 for a GitLab that is served
#                          over plain HTTP on a network you trust. Without
#                          it the token is sent to an https API URL alone.
#
# Why two interpreters: these scripts run in two different images. The visual
# and preview jobs need node, because Playwright and the application build do.
# The workspace's own pipeline runs on a python image. A script that assumed
# either works in one and fails in the other, and it fails by finding no note
# at all, so every run posts a duplicate instead of erroring.

# Fail before anything reaches the network. Without this the request goes out
# unauthenticated and comes back as an opaque 401, which reads as an outage
# rather than as a missing variable.
require_token() {
  if [ -z "${GITLAB_API_TOKEN:-}" ]; then
    echo "GITLAB_API_TOKEN is not set; refusing to call the API." >&2
    return 1
  fi
}

# Echo the interpreter to parse JSON with, or fail naming both candidates.
json_interpreter() {
  local forced="${MR_NOTE_INTERPRETER:-}"
  if [ -n "$forced" ]; then
    if command -v "$forced" >/dev/null 2>&1; then
      printf '%s' "$forced"
      return 0
    fi
    echo "MR_NOTE_INTERPRETER=${forced} is not executable." >&2
    echo "Set it to python3 or node, or unset it to auto-detect." >&2
    return 1
  fi
  if command -v python3 >/dev/null 2>&1; then
    printf 'python3'
    return 0
  fi
  if command -v node >/dev/null 2>&1; then
    printf 'node'
    return 0
  fi
  echo "Neither python3 nor node is available to parse the API response." >&2
  return 1
}

# One page of notes, read from JSON on stdin, searched for the note that
# carries the marker $1 and that the user $2 wrote. Prints the note's id. With
# no such note it prints `more` when the page is full, so another may follow,
# and nothing when it is the last.
#
# Matching on the marker rather than the body means another job's note is
# never taken. Matching on the author means another person's note is never
# taken either: a reply that quotes the marker is theirs to keep. A page that
# is not a list of notes fails: it says nothing about the note, and read as
# "no note" it would have the caller add a second one, or leave the first up.
note_id_for() {
  local marker="$1" author="$2" interpreter
  interpreter="$(json_interpreter)" || return 1

  if [ "$interpreter" = "python3" ]; then
    python3 -c '
import json, sys

marker, author = sys.argv[1], sys.argv[2]
try:
    notes = json.load(sys.stdin)
except Exception:
    notes = None
if not isinstance(notes, list):
    sys.stderr.write("The notes endpoint did not answer a list of notes.\n")
    sys.exit(3)
for note in notes:
    if not isinstance(note, dict) or note.get("system"):
        continue
    if str((note.get("author") or {}).get("id", "")) != author:
        continue
    if marker in (note.get("body") or ""):
        sys.stdout.write(str(note.get("id", "")))
        break
else:
    if len(notes) >= 100:
        sys.stdout.write("more")
' "$marker" "$author"
  else
    node -e '
const fs = require("fs");
const [marker, author] = process.argv.slice(1);
let notes;
try {
  notes = JSON.parse(fs.readFileSync(0, "utf8"));
} catch { /* an unparseable body is no list, and fails below */ }
if (!Array.isArray(notes)) {
  process.stderr.write("The notes endpoint did not answer a list of notes.\n");
  process.exit(3);
}
const match = notes.find((n) => n && !n.system && n.author && String(n.author.id) === author && n.body && n.body.includes(marker));
process.stdout.write(match ? String(match.id) : notes.length >= 100 ? "more" : "");
' "$marker" "$author"
  fi
}

# The id of the user the token belongs to, read from JSON on stdin.
user_id() {
  local interpreter
  interpreter="$(json_interpreter)" || return 1

  if [ "$interpreter" = "python3" ]; then
    python3 -c '
import json, sys

try:
    user = json.load(sys.stdin)
except Exception:
    user = {}
sys.stdout.write(str(user.get("id", "")) if isinstance(user, dict) else "")
'
  else
    node -e '
const fs = require("fs");
let user = {};
try { user = JSON.parse(fs.readFileSync(0, "utf8")) || {}; } catch { /* no user */ }
process.stdout.write(user.id === undefined ? "" : String(user.id));
'
  fi
}

# Echo the id of the note that carries the marker $1 and that this token's
# user wrote. Empty when there is none.
#
# GitLab answers the newest 100 notes at a time, so every page is read until
# the note is found or a page is short. A busy merge request otherwise hides
# the note, and each run adds another.
own_note_id() {
  local marker="$1" url author found page=1 max="${MR_NOTE_MAX_PAGES:-100}"
  url="$(notes_url)" || return 1
  author="$(api_curl "${CI_API_V4_URL:?CI_API_V4_URL is not set}/user" | user_id)" || return 1
  if [ -z "$author" ]; then
    echo "The API did not say which user the token belongs to." >&2
    return 1
  fi
  # A bound, so a server that always answers a full page cannot hold the job:
  # 100 pages is 10,000 notes.
  while [ "$page" -le "$max" ]; do
    found="$(api_curl "${url}?per_page=100&page=${page}" | note_id_for "$marker" "$author")" || return 1
    case "$found" in
      more) page=$((page + 1)) ;;
      *)
        printf '%s' "$found"
        return 0
        ;;
    esac
  done
  # Every page was full, so the note may be on one that was not read. "No
  # note" would be a guess: the caller would add a second note, or leave the
  # first one up. Failing is the answer that does neither.
  echo "The merge request has more than ${max} pages of notes; the search for this job's note stopped there." >&2
  return 1
}

# Echo the notes endpoint for this merge request.
notes_url() {
  local api project iid
  api="${CI_API_V4_URL:?CI_API_V4_URL is not set}"
  # The merge request's number is its own project's. On a merge request from
  # a fork the pipeline's project is the fork, where that number is another
  # merge request or none.
  project="${CI_MERGE_REQUEST_PROJECT_ID:-${CI_PROJECT_ID:?CI_PROJECT_ID is not set}}"
  iid="${CI_MERGE_REQUEST_IID:?CI_MERGE_REQUEST_IID is not set; this job needs a merge-request pipeline}"
  printf '%s/projects/%s/merge_requests/%s/notes' "$api" "$project" "$iid"
}

# curl with retries and the token header, as an array to expand at the call
# site. The token is passed as a header value, never on a URL, so it does not
# land in a log line that echoes the request target. --fail makes an HTTP
# error, such as a 401 on an expired token, fail the call rather than hand
# its error body on as if it were the answer, and -S prints curl's reason.
#
# The token is sent over HTTPS alone. Over plain HTTP anyone on the path can
# read it, so an API URL that is not https is refused before curl runs,
# unless GITLAB_API_ALLOW_HTTP=1 says the instance is served that way.
api_curl() {
  api_protocols || return 1
  curl -sS --fail --retry 3 --retry-delay 2 --max-time 30 --proto "$api_proto" \
    --header "PRIVATE-TOKEN: ${GITLAB_API_TOKEN}" "$@"
}

# The same, sent once. curl repeats a request whose answer was lost, and a
# create that the server had recorded would then be recorded twice. The
# caller looks for the note before it sends a create again.
api_curl_once() {
  api_protocols || return 1
  curl -sS --fail --max-time 30 --proto "$api_proto" \
    --header "PRIVATE-TOKEN: ${GITLAB_API_TOKEN}" "$@"
}

# Set api_proto to the protocols curl may use, or fail when the API URL would
# send the token in the clear.
api_protocols() {
  api_proto="=https"
  case "${CI_API_V4_URL:-}" in
    https://*) return 0 ;;
  esac
  if [ "${GITLAB_API_ALLOW_HTTP:-}" = "1" ]; then
    api_proto="=http,https"
    return 0
  fi
  echo "CI_API_V4_URL is not an https URL, so the API token would travel in the clear. Nothing was sent." >&2
  echo "For a GitLab served over plain HTTP on a network you trust, set GITLAB_API_ALLOW_HTTP=1." >&2
  return 1
}
