// cspell:ignore healthz trycloudflare
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * The merge-request note scripts call the GitLab API, so the API is stubbed: a `curl` earlier on the path records
 * each call and answers from files. `notes-<page>.json` is a page of notes, and `/user` is the token's own user.
 */
const scripts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.gitlab/scripts')
const MARKER = '<!-- vscode-tunnel -->'
const SELF = 9
const OTHER = 4

const CURL = `#!/usr/bin/env node
// A stand-in for curl, and for the notes API behind it. It keeps what was created and deleted, so a later call
// sees it. The first answer of a kind can be lost (recorded, then an error) or refused (not recorded), and with
// 'never' every one is refused.
const fs = require('node:fs')
const path = require('node:path')
const stub = process.env.STUB
const args = process.argv.slice(2)
fs.appendFileSync(path.join(stub, 'curl.log'), args.join(' ') + '\\n')
const read = (name, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(stub, name), 'utf8')) } catch { return fallback }
}
const write = (name, value) => fs.writeFileSync(path.join(stub, name), JSON.stringify(value))
const fails = (kind) => {
  const how = process.env[kind] || ''
  if (how === 'never') return how
  if (!how || fs.existsSync(path.join(stub, kind))) return ''
  fs.writeFileSync(path.join(stub, kind), '')
  return how
}
const url = args[args.length - 1]
const method = args.includes('--request') ? args[args.indexOf('--request') + 1] : 'GET'
if (url.endsWith('/user')) process.stdout.write('{"id": ${SELF}}')
else if (url.includes('/notes?')) {
  if (process.env.NOTES_BODY) process.stdout.write(process.env.NOTES_BODY)
  else {
    const page = Number((/&page=(\\d+)/.exec(url) || [0, 1])[1])
    const gone = read('deleted.json', [])
    const notes = read('notes-' + page + '.json', []).concat(page === 1 ? read('created.json', []) : [])
    process.stdout.write(JSON.stringify(notes.filter((note) => !gone.includes(note.id))))
  }
} else if (method === 'POST') {
  const how = fails('POST_ANSWER')
  const created = read('created.json', [])
  const body = fs.readFileSync(path.join(stub, 'body.md'), 'utf8')
  if (how !== 'refused' && how !== 'never') write('created.json', created.concat({ id: 900 + created.length, body, author: { id: ${SELF} }, system: false }))
  if (how) process.exit(22)
  process.stdout.write('{}')
} else if (method === 'DELETE') {
  const how = fails('DELETE_ANSWER')
  if (how !== 'refused' && how !== 'never') write('deleted.json', read('deleted.json', []).concat(Number(url.split('/').pop())))
  if (how) process.exit(22)
} else process.stdout.write('{}')
`

const note = (id, author, body = 'A note.') => ({ id, body, author: { id: author }, system: false })
const filler = (from) => Array.from({ length: 100 }, (_, i) => note(from + i, SELF))

/** Runs one of the scripts against pages of notes, and returns what it printed and the calls it made. */
const run = (script, pages, interpreter, env = {}) => {
  const stub = fs.mkdtempSync(path.join(os.tmpdir(), 'druxt-notes-'))
  try {
    fs.mkdirSync(path.join(stub, 'bin'))
    fs.writeFileSync(path.join(stub, 'bin/curl'), CURL, { mode: 0o755 })
    fs.writeFileSync(path.join(stub, 'curl.log'), '')
    fs.writeFileSync(path.join(stub, 'body.md'), `${MARKER}\nThe note.\n`)
    pages.forEach((notes, i) => fs.writeFileSync(path.join(stub, `notes-${i + 1}.json`), JSON.stringify(notes)))
    const args = script === 'upsert-mr-note.sh' ? [MARKER, path.join(stub, 'body.md')] : [MARKER]
    const result = spawnSync('bash', [path.join(scripts, script), ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${path.join(stub, 'bin')}:${process.env.PATH}`,
        STUB: stub,
        GITLAB_API_TOKEN: 'test-token',
        CI_API_V4_URL: 'https://gitlab.example/api/v4',
        CI_PROJECT_ID: '4242',
        CI_MERGE_REQUEST_IID: '7',
        MR_NOTE_INTERPRETER: interpreter,
        GITLAB_API_ALLOW_HTTP: '',
        ...env,
      },
    })
    const calls = fs.readFileSync(path.join(stub, 'curl.log'), 'utf8').trim().split('\n').filter(Boolean)
    const created = fs.existsSync(path.join(stub, 'created.json')) ? JSON.parse(fs.readFileSync(path.join(stub, 'created.json'), 'utf8')) : []
    return { ...result, calls, created, writes: calls.filter((call) => /--request (PUT|POST|DELETE)/.test(call)) }
  } finally {
    fs.rmSync(stub, { recursive: true, force: true })
  }
}

for (const interpreter of ['python3', 'node']) {
  describe(`the merge-request note scripts, parsing with ${interpreter}`, () => {
    it('find their note on a later page, and update or delete that one', () => {
      const pages = [filler(1000), [note(31, SELF, `${MARKER}\nAn earlier run.`)]]
      const upsert = run('upsert-mr-note.sh', pages, interpreter)
      assert.equal(upsert.status, 0, upsert.stderr)
      assert.equal(upsert.writes.length, 1)
      assert.match(upsert.writes[0], /--request PUT .*\/notes\/31$/)
      const removed = run('delete-mr-note.sh', pages, interpreter)
      assert.equal(removed.status, 0, removed.stderr)
      assert.equal(removed.writes.length, 1)
      assert.match(removed.writes[0], /--request DELETE .*\/notes\/31$/)
    })

    it('stop at the last page, and create a note when none carries the marker', () => {
      const upsert = run('upsert-mr-note.sh', [filler(1000), [note(1, SELF), note(2, SELF), note(3, SELF)]], interpreter)
      assert.equal(upsert.status, 0, upsert.stderr)
      assert.deepEqual(upsert.calls.filter((call) => call.includes('/notes?')).map((call) => call.replace(/.*&page=/, 'page ')), ['page 1', 'page 2'])
      assert.equal(upsert.writes.length, 1)
      assert.match(upsert.writes[0], /--request POST .*\/notes$/)
    })

    it('leave a note with the marker alone when another user wrote it', () => {
      const pages = [[note(5, OTHER, `> ${MARKER}\nA quote of the notice.`)]]
      const upsert = run('upsert-mr-note.sh', pages, interpreter)
      assert.equal(upsert.status, 0, upsert.stderr)
      assert.equal(upsert.writes.length, 1)
      assert.match(upsert.writes[0], /--request POST .*\/notes$/)
      const removed = run('delete-mr-note.sh', pages, interpreter)
      assert.equal(removed.status, 0, removed.stderr)
      assert.deepEqual(removed.writes, [])
      assert.match(removed.stdout, /nothing to delete/)
    })

    // The search has a bound. Past it, "no note" is not known, and acting on it would add a duplicate or leave the
    // note up, so the scripts fail and write nothing.
    it('fail, and write nothing, when every page up to the limit is full', () => {
      const pages = [filler(1000), filler(2000), [note(31, SELF, MARKER)]]
      const upsert = run('upsert-mr-note.sh', pages, interpreter, { MR_NOTE_MAX_PAGES: '2' })
      assert.notEqual(upsert.status, 0)
      assert.match(upsert.stderr, /more than 2 pages of notes/)
      assert.deepEqual(upsert.writes, [])
      const removed = run('delete-mr-note.sh', pages, interpreter, { MR_NOTE_MAX_PAGES: '2' })
      assert.notEqual(removed.status, 0)
      assert.deepEqual(removed.writes, [])
      // One more page allowed, and the note on it is found.
      const found = run('upsert-mr-note.sh', pages, interpreter, { MR_NOTE_MAX_PAGES: '3' })
      assert.equal(found.status, 0, found.stderr)
      assert.match(found.writes[0], /--request PUT .*\/notes\/31$/)
    })

    // A page that is no list of notes says nothing about the note. An HTML error page with status 200, or a cut-off
    // answer, read as "no note" would add a duplicate, or leave the note up.
    it('fail, and write nothing, when the notes answer is not a list', () => {
      for (const body of ['<html><body>Sign in</body></html>', '{"message": "401 Unauthorized"}', '[{"id": 31,']) {
        const upsert = run('upsert-mr-note.sh', [], interpreter, { NOTES_BODY: body })
        assert.notEqual(upsert.status, 0, body)
        assert.deepEqual(upsert.writes, [], body)
        const removed = run('delete-mr-note.sh', [], interpreter, { NOTES_BODY: body })
        assert.notEqual(removed.status, 0, body)
        assert.deepEqual(removed.writes, [], body)
      }
      // An empty list is an answer: there is no note.
      const none = run('upsert-mr-note.sh', [[]], interpreter)
      assert.equal(none.status, 0, none.stderr)
      assert.match(none.writes[0], /--request POST/)
    })

    // A merge request from a fork runs its pipeline in the fork, and its number is the target project's.
    it('use the merge request\'s own project, not the pipeline\'s', () => {
      const upsert = run('upsert-mr-note.sh', [[]], interpreter, { CI_MERGE_REQUEST_PROJECT_ID: '99' })
      assert.equal(upsert.status, 0, upsert.stderr)
      assert.match(upsert.writes[0], /\/projects\/99\/merge_requests\/7\/notes$/)
      assert.ok(upsert.calls.filter((call) => call.includes('/merge_requests/')).every((call) => call.includes('/projects/99/')))
    })

    it('take their own note over an older one by another user', () => {
      const pages = [[note(8, OTHER, MARKER), note(7, SELF, MARKER)]]
      const upsert = run('upsert-mr-note.sh', pages, interpreter)
      assert.match(upsert.writes[0], /--request PUT .*\/notes\/7$/)
    })

    // curl repeats a request whose answer was lost. A create the server had recorded would be recorded twice.
    it('send a create once, and look for the note before sending it again', () => {
      const creates = (result) => result.writes.filter((call) => call.includes('--request POST'))
      const lost = run('upsert-mr-note.sh', [[]], interpreter, { POST_ANSWER: 'lost' })
      assert.equal(lost.status, 0, lost.stderr)
      assert.equal(creates(lost).length, 1)
      assert.equal(lost.created.length, 1)
      assert.doesNotMatch(creates(lost)[0], /--retry/)
      const refused = run('upsert-mr-note.sh', [[]], interpreter, { POST_ANSWER: 'refused' })
      assert.equal(refused.status, 0, refused.stderr)
      assert.equal(creates(refused).length, 2)
      assert.equal(refused.created.length, 1)
      const never = run('upsert-mr-note.sh', [[]], interpreter, { POST_ANSWER: 'never' })
      assert.notEqual(never.status, 0)
      assert.equal(creates(never).length, 2)
    })

    it('delete every note of their own that carries the marker, and end on what is left', () => {
      const pages = [[note(31, SELF, MARKER), note(32, OTHER, MARKER), note(33, SELF, MARKER)]]
      const removed = run('delete-mr-note.sh', pages, interpreter)
      assert.equal(removed.status, 0, removed.stderr)
      assert.deepEqual(removed.writes.map((call) => call.replace(/.*\//, '')), ['31', '33'])
      // A delete whose answer was lost has removed its note, and that is what counts.
      const lost = run('delete-mr-note.sh', [[note(31, SELF, MARKER)]], interpreter, { DELETE_ANSWER: 'lost' })
      assert.equal(lost.status, 0, lost.stderr)
      assert.equal(lost.writes.length, 1)
      // One that changes nothing fails, after a single try for the note.
      const never = run('delete-mr-note.sh', [[note(31, SELF, MARKER)]], interpreter, { DELETE_ANSWER: 'never' })
      assert.notEqual(never.status, 0)
      assert.equal(never.writes.length, 1)
      assert.match(never.stderr, /still there/)
    })

    it('send the token to an https API alone, unless the instance is said to be served over plain HTTP', () => {
      for (const script of ['upsert-mr-note.sh', 'delete-mr-note.sh']) {
        const pages = [[note(31, SELF, MARKER)]]
        const refused = run(script, pages, interpreter, { CI_API_V4_URL: 'http://gitlab.example/api/v4' })
        assert.notEqual(refused.status, 0, script)
        assert.match(refused.stderr, /GITLAB_API_ALLOW_HTTP/, script)
        assert.deepEqual(refused.calls, [], script)
        const allowed = run(script, pages, interpreter, { CI_API_V4_URL: 'http://gitlab.example/api/v4', GITLAB_API_ALLOW_HTTP: '1' })
        assert.equal(allowed.status, 0, allowed.stderr)
        assert.equal(allowed.writes.length, 1, script)
        assert.ok(allowed.calls.every((call) => call.includes('--proto =http,https')), script)
        const secure = run(script, pages, interpreter)
        assert.ok(secure.calls.every((call) => call.includes('--proto =https ')), script)
      }
    })
  })
}

/**
 * The tunnel script, run whole with everything it fetches and starts stubbed: `curl` writes a stand-in for each
 * download, `sha256sum` and `tar` accept it, and the stand-in cloudflared says what the test tells it to.
 */
describe('the VS Code tunnel script', () => {
  const TUNNEL_CURL = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$STUB/curl.log"
out=""
url=""
prev=""
for arg in "$@"; do
  [ "$prev" = "-o" ] && out="$arg"
  case "$arg" in http*) url="$arg" ;; body=\\<*) cp "\${arg#body=<}" "$STUB/note.md" ;; esac
  prev="$arg"
done
case "$url" in
  */cloudflared-linux-*) cp "$STUB/cloudflared" "$out" ;;
  */code-server-*) : > "$out" ;;
  */healthz) ;;
  */user) printf '{"id": ${SELF}}' ;;
  */notes\\?*) if [ -e "$STUB/deleted" ]; then printf '[]'; else printf '[{"id": 31, "system": false, "author": {"id": ${SELF}}, "body": "${MARKER}"}]'; fi ;;
  */notes/31) case "$*" in *"--request DELETE"*) [ -z "\${FAIL_DELETE:-}" ] || exit 22; : > "$STUB/deleted" ;; esac ;;
esac
`
  const TAR = `#!/usr/bin/env bash
# tar -xzf <archive> -C <directory>: the one program the script runs from the archive.
dir="\${!#}"
bin="$(ls -d "$dir" >/dev/null && echo "$dir")/code-server-\${CODE_SERVER_VERSION}-linux-$(case "$(uname -m)" in aarch64 | arm64) echo arm64 ;; *) echo amd64 ;; esac)/bin"
mkdir -p "$bin"
printf '#!/usr/bin/env bash\\nprintf "%%s" "\${GITLAB_API_TOKEN:-absent}" > "$STUB/editor-token.txt"\\nprintf "%%s %%s %%s %%s %%s" "\${CLOUDFLARE_TUNNEL_TOKEN:-absent}" "\${VSCODE_TUNNEL_PASSWORD:-absent}" "\${PASSWORD:-absent}" "\${HASHED_PASSWORD:-absent}" "\${PORT:-absent}" > "$STUB/editor-secrets.txt"\\nexec "$REAL_SLEEP" 30\\n' > "$bin/code-server"
chmod +x "$bin/code-server"
`
  const CLOUDFLARED = `#!/usr/bin/env bash
printf '%s' "\${CLOUDFLARE_TUNNEL_TOKEN:-absent}" > "$STUB/tunnel-token.txt"
printf '%s' "\${VSCODE_TUNNEL_PASSWORD:-absent}" > "$STUB/tunnel-password.txt"
echo $$ > "$STUB/tunnel.pid"
# \`early\`: the URL arrives after the script's first look for it, and the tunnel is gone before its second.
[ "\${TUNNEL_DIES:-}" != early ] || "$REAL_SLEEP" 0.3
"$REAL_SLEEP" "\${TUNNEL_URL_AFTER:-0}"
echo "INF |  https://fake-quick-tunnel.trycloudflare.com  |"
[ -n "\${TUNNEL_REGISTERS:-}" ] || exit 1
echo "INF Registered tunnel connection connIndex=0"
case "\${TUNNEL_DIES:-}" in now | early) exit 1 ;; esac
[ -z "\${TUNNEL_DIES:-}" ] || { "$REAL_SLEEP" 1; exit 1; }
exec "$REAL_SLEEP" 30
`
  // A clock the test moves. \`date +%s\` reads it, and a sleep moves it on by the time asked for and takes a moment
  // of real time. With TUNNEL_STOPS_AFTER, the tunnel stops in the sleep that brings the session's sleeps to that
  // many seconds. A short sleep, such as the wait for the tunnel's URL, is no part of the session's time.
  const DATE = `#!/usr/bin/env bash
if [ "$*" = "+%s" ]; then cat "$STUB/clock"; else exec "$REAL_DATE" "$@"; fi
`
  const SLEEP = `#!/usr/bin/env bash
seconds="\${1%.*}"
echo "\${seconds:-0}" >> "$STUB/sleeps.log"
echo $(( $(cat "$STUB/clock") + \${seconds:-0} )) > "$STUB/clock"
if [ "\${seconds:-0}" -ge 5 ]; then
  echo $(( $(cat "$STUB/held") + seconds )) > "$STUB/held"
  if [ -n "\${TUNNEL_STOPS_AFTER:-}" ] && [ "$(cat "$STUB/held")" -ge "$TUNNEL_STOPS_AFTER" ] && [ -e "$STUB/tunnel.pid" ]; then
    kill "$(cat "$STUB/tunnel.pid")" 2>/dev/null
    rm -f "$STUB/tunnel.pid"
  fi
fi
exec "$REAL_SLEEP" 0.1
`

  const which = (program) => execFileSync('bash', ['-c', `command -v ${program}`], { encoding: 'utf8' }).trim()
  const GREP = which('grep')
  /** Runs the script in an empty directory, and returns what it printed and the calls it made. */
  const tunnel = (env) => {
    const stub = fs.mkdtempSync(path.join(os.tmpdir(), 'druxt-tunnel-'))
    try {
      fs.mkdirSync(path.join(stub, 'bin'))
      fs.mkdirSync(path.join(stub, 'checkout'))
      fs.writeFileSync(path.join(stub, 'bin/curl'), TUNNEL_CURL, { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'bin/tar'), TAR, { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'bin/sha256sum'), '#!/usr/bin/env bash\ncat >> "$STUB/sha256.log"\n', { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'cloudflared'), CLOUDFLARED, { mode: 0o755 })
      if (env.FAKE_CLOCK) {
        fs.writeFileSync(path.join(stub, 'bin/date'), DATE, { mode: 0o755 })
        fs.writeFileSync(path.join(stub, 'bin/sleep'), SLEEP, { mode: 0o755 })
        fs.writeFileSync(path.join(stub, 'clock'), '1000\n')
        fs.writeFileSync(path.join(stub, 'held'), '0\n')
      }
      // The real grep, then a pause. What the tunnel does in the pause happens between two looks of the script.
      if (env.SLOW_GREP) fs.writeFileSync(path.join(stub, 'bin/grep'), `#!/usr/bin/env bash\nstatus=0\n${GREP} "$@" || status=$?\nsleep ${env.SLOW_GREP}\nexit $status\n`, { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'curl.log'), '')
      const result = spawnSync('bash', [path.join(scripts, 'run-vscode-tunnel.sh')], {
        encoding: 'utf8',
        env: {
          PATH: `${path.join(stub, 'bin')}:${process.env.PATH}`,
          STUB: stub,
          REAL_SLEEP: which('sleep'),
          REAL_DATE: which('date'),
          VSCODE_TUNNEL_DIR: path.join(stub, 'checkout'),
          VSCODE_TUNNEL_KEEP_ALIVE_MINUTES: '0',
          VSCODE_TUNNEL_POLL_SECONDS: '1',
          VSCODE_TUNNEL_PASSWORD: 'a password',
          CODE_SERVER_VERSION: '0.0.0',
          CODE_SERVER_SHA256: 'the-stand-in-editor-checksum',
          ...env,
        },
      })
      const calls = fs.readFileSync(path.join(stub, 'curl.log'), 'utf8').trim().split('\n').filter(Boolean)
      const read = (name) => (fs.existsSync(path.join(stub, name)) ? fs.readFileSync(path.join(stub, name), 'utf8') : undefined)
      const sleeps = (read('sleeps.log') ?? '').split('\n').filter(Boolean).map(Number)
      return { ...result, calls, sleeps, note: read('note.md'), editorToken: read('editor-token.txt'), tunnelToken: read('tunnel-token.txt'), tunnelPassword: read('tunnel-password.txt'), editorSecrets: read('editor-secrets.txt'), checksums: read('sha256.log') }
    } finally {
      fs.rmSync(stub, { recursive: true, force: true })
    }
  }
  const merge = { GITLAB_API_TOKEN: 'test-token', CI_API_V4_URL: 'https://gitlab.example/api/v4', CI_PROJECT_ID: '4242', CI_MERGE_REQUEST_IID: '7' }

  it('refuses a password with a line break in it, before it fetches anything', () => {
    for (const password of ['a password\n', 'two\nlines', 'a password\r\n']) {
      const result = tunnel({ VSCODE_TUNNEL_PASSWORD: password })
      assert.equal(result.status, 1)
      assert.match(result.stderr, /line break/)
      assert.deepEqual(result.calls, [])
    }
  })

  // The sign-in form's password is trimmed before it is compared, so one that starts or ends with a space or a
  // tab could never be typed.
  it('refuses a password that starts or ends with a space, before it fetches anything', () => {
    for (const password of [' a password', 'a password ', '\ta password', 'a password\t']) {
      const result = tunnel({ VSCODE_TUNNEL_PASSWORD: password })
      assert.equal(result.status, 1, JSON.stringify(password))
      assert.match(result.stderr, /starts or ends with a space/)
      assert.deepEqual(result.calls, [])
    }
    // A space inside it is part of the password.
    assert.equal(tunnel({ TUNNEL_REGISTERS: '1', VSCODE_TUNNEL_PASSWORD: 'a password' }).status, 0)
  })

  it('opens a Quick Tunnel once cloudflared registers a connection', () => {
    const result = tunnel({ TUNNEL_REGISTERS: '1' })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /URL: +https:\/\/fake-quick-tunnel\.trycloudflare\.com/)
  })

  it('reports no URL for a Quick Tunnel that printed one and never connected', () => {
    const result = tunnel({ ...merge })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /did not register a connection/)
    assert.doesNotMatch(result.stdout, /VS Code server/)
    assert.deepEqual(result.calls.filter((call) => /--request (PUT|POST)/.test(call)), [])
  })

  // The tunnel prints its URL and ends while the script is between its look at the log and its look at the process.
  // Looked at in that order, the URL was never read, and the script said the tunnel had reported none.
  it('reads a URL the tunnel printed just before it ended', () => {
    const result = tunnel({ TUNNEL_URL_AFTER: '0.15', SLOW_GREP: '0.4' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /did not register a connection/)
    assert.doesNotMatch(result.stderr, /did not report a URL/)
  })

  it('ends the session, and fails, when the tunnel stops before its time is up', () => {
    // `early` and `now` stop the tunnel as soon as it has registered, before the script starts to hold the session.
    // With `early` the script is asleep at that moment, and has long since seen the process end by the time it
    // holds: a wait for the next process to end misses it. `1` stops the tunnel a second later, during the hold.
    for (const dies of ['early', 'now', '1']) {
      const started = Date.now()
      const result = tunnel({ TUNNEL_REGISTERS: '1', TUNNEL_DIES: dies, VSCODE_TUNNEL_KEEP_ALIVE_MINUTES: '1' })
      assert.equal(result.status, 1, dies)
      assert.match(result.stderr, /stopped before the session's time was up/, dies)
      // It does not wait out the minute for a tunnel that has gone.
      assert.ok(Date.now() - started < 30_000, `${dies}: ${Date.now() - started} ms`)
    }
  })

  // The session's time can run out with a service gone: the last look is after the last sleep, not before it.
  it('looks at the editor and the tunnel once more when the session\'s time is up', () => {
    const result = tunnel({ TUNNEL_REGISTERS: '1', TUNNEL_DIES: 'early', VSCODE_TUNNEL_KEEP_ALIVE_MINUTES: '0' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /stopped before the session's time was up/)
  })

  // The clock is the test's own: a sleep moves it on at once, and the tunnel stops in the sleep that reaches the end
  // of the session. With a poll of 40 seconds and a session of 60, that sleep is the last one, cut to 20.
  it('fails when the tunnel stops during the last sleep of the session', () => {
    const session = { TUNNEL_REGISTERS: '1', FAKE_CLOCK: '1', VSCODE_TUNNEL_KEEP_ALIVE_MINUTES: '1', VSCODE_TUNNEL_POLL_SECONDS: '40' }
    const stopped = tunnel({ ...session, TUNNEL_STOPS_AFTER: '60' })
    assert.equal(stopped.status, 1, stopped.stderr)
    assert.match(stopped.stderr, /stopped before the session's time was up/)
    assert.deepEqual(stopped.sleeps.filter((seconds) => seconds >= 5), [40, 20])
    // The same session with the tunnel up to the end is a success, after the same two sleeps.
    const held = tunnel(session)
    assert.equal(held.status, 0, held.stderr)
    assert.deepEqual(held.sleeps.filter((seconds) => seconds >= 5), [40, 20])
  })

  it('starts a named tunnel with its token as an argument, and not in the tunnel\'s environment', () => {
    const result = tunnel({ TUNNEL_REGISTERS: '1', CLOUDFLARE_TUNNEL_TOKEN: 'the-tunnel-token', VSCODE_TUNNEL_HOSTNAME: 'editor.example' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.tunnelToken, 'absent')
    assert.match(result.stdout, /URL: +https:\/\/editor\.example/)
  })

  // The editor is a shell for whoever signs in, and the tunnel writes a log the job prints. Neither is started
  // with the tunnel's own token or the editor's password in its environment.
  it('starts the editor and the tunnel without the tunnel token and the password in their environment', () => {
    const named = tunnel({ TUNNEL_REGISTERS: '1', CLOUDFLARE_TUNNEL_TOKEN: 'the-tunnel-token', VSCODE_TUNNEL_HOSTNAME: 'editor.example' })
    assert.equal(named.status, 0, named.stderr)
    assert.equal(named.editorSecrets, 'absent absent absent absent absent')
    assert.equal(named.tunnelPassword, 'absent')
    const quick = tunnel({ TUNNEL_REGISTERS: '1' })
    assert.equal(quick.status, 0, quick.stderr)
    assert.equal(quick.editorSecrets, 'absent absent absent absent absent')
    assert.equal(quick.tunnelPassword, 'absent')
  })

  // code-server reads PASSWORD, HASHED_PASSWORD and PORT from its environment before its config file. Left in,
  // a variable of the job's would replace the password or the port this script set.
  it('starts the editor without a password or a port from the job\'s own variables', () => {
    const result = tunnel({ TUNNEL_REGISTERS: '1', PASSWORD: 'another password', HASHED_PASSWORD: 'a hash', PORT: '3000' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.editorSecrets, 'absent absent absent absent absent')
  })

  // The pinned checksums are those of the pinned releases, so another release comes with its own.
  it('refuses another release that comes without its checksum, before it fetches anything', () => {
    for (const [env, name] of [[{ CLOUDFLARED_VERSION: '2030.1.1' }, 'CLOUDFLARED_SHA256'], [{ CODE_SERVER_SHA256: '' }, 'CODE_SERVER_SHA256']]) {
      const result = tunnel({ TUNNEL_REGISTERS: '1', ...env })
      assert.equal(result.status, 1, name)
      assert.match(result.stderr, new RegExp(name))
      assert.deepEqual(result.calls, [])
    }
  })

  it('checks another release against the checksum given with it, and a pinned release against its own', () => {
    const pinned = tunnel({ TUNNEL_REGISTERS: '1' })
    assert.equal(pinned.status, 0, pinned.stderr)
    assert.match(pinned.checksums, /^[0-9a-f]{64} {2}\S+\/cloudflared$/m)
    assert.match(pinned.checksums, /^the-stand-in-editor-checksum {2}\S+\/code-server\.tar\.gz$/m)
    const other = tunnel({ TUNNEL_REGISTERS: '1', CLOUDFLARED_VERSION: '2030.1.1', CLOUDFLARED_SHA256: 'the-other-tunnel-checksum' })
    assert.equal(other.status, 0, other.stderr)
    assert.match(other.checksums, /^the-other-tunnel-checksum {2}\S+\/cloudflared$/m)
    assert.ok(other.calls.some((call) => call.includes('/download/2030.1.1/cloudflared-linux-')), other.calls.join('\n'))
  })

  it('starts the editor without the token that writes the notes', () => {
    const result = tunnel({ ...merge, TUNNEL_REGISTERS: '1' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.editorToken, 'absent')
  })

  it('says in its note when the session ends', () => {
    const result = tunnel({ ...merge, TUNNEL_REGISTERS: '1', VSCODE_TUNNEL_KEEP_ALIVE_MINUTES: '0' })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.note, /It closes when the job ends, at about \d{4}-\d\d-\d\d \d\d:\d\d UTC/)
  })

  it('deletes its note when the session ends, and fails when it cannot', () => {
    const ended = tunnel({ ...merge, TUNNEL_REGISTERS: '1' })
    assert.equal(ended.status, 0, ended.stderr)
    assert.equal(ended.calls.filter((call) => call.includes('--request DELETE')).length, 1)

    const stuck = tunnel({ ...merge, TUNNEL_REGISTERS: '1', FAIL_DELETE: '1' })
    assert.equal(stuck.status, 1)
    assert.match(stuck.stderr, /Could not delete the merge request note/)
  })
})
