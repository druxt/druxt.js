// cspell:ignore healthz trycloudflare
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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

const CURL = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$STUB/curl.log"
url="\${!#}"
case "$url" in
  */user) printf '{"id": ${SELF}}' ;;
  */notes\\?*)
    page=1
    case "$url" in *"&page="*) page="\${url##*&page=}" ;; esac
    cat "$STUB/notes-\${page}.json" 2>/dev/null || printf '[]'
    ;;
  *) printf '{}' ;;
esac
`

const note = (id, author, body = 'A note.') => ({ id, body, author: { id: author }, system: false })
const filler = (from) => Array.from({ length: 100 }, (_, i) => note(from + i, SELF))

/** Runs one of the scripts against pages of notes, and returns what it printed and the calls it made. */
const run = (script, pages, interpreter) => {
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
      },
    })
    const calls = fs.readFileSync(path.join(stub, 'curl.log'), 'utf8').trim().split('\n')
    return { ...result, calls, writes: calls.filter((call) => /--request (PUT|POST|DELETE)/.test(call)) }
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

    it('take their own note over an older one by another user', () => {
      const pages = [[note(8, OTHER, MARKER), note(7, SELF, MARKER)]]
      const upsert = run('upsert-mr-note.sh', pages, interpreter)
      assert.match(upsert.writes[0], /--request PUT .*\/notes\/7$/)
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
  case "$arg" in http*) url="$arg" ;; esac
  prev="$arg"
done
case "$url" in
  */cloudflared-linux-*) cp "$STUB/cloudflared" "$out" ;;
  */code-server-*) : > "$out" ;;
  */healthz) ;;
  */user) printf '{"id": ${SELF}}' ;;
  */notes\\?*) printf '[{"id": 31, "system": false, "author": {"id": ${SELF}}, "body": "${MARKER}"}]' ;;
  */notes/31) case "$*" in *"--request DELETE"*) [ -z "\${FAIL_DELETE:-}" ] || exit 22 ;; esac ;;
esac
`
  const TAR = `#!/usr/bin/env bash
# tar -xzf <archive> -C <directory>: the one program the script runs from the archive.
dir="\${!#}"
bin="$(ls -d "$dir" >/dev/null && echo "$dir")/code-server-\${CODE_SERVER_VERSION}-linux-$(case "$(uname -m)" in aarch64 | arm64) echo arm64 ;; *) echo amd64 ;; esac)/bin"
mkdir -p "$bin"
printf '#!/usr/bin/env bash\\nexec sleep 30\\n' > "$bin/code-server"
chmod +x "$bin/code-server"
`
  const CLOUDFLARED = `#!/usr/bin/env bash
echo "INF |  https://fake-quick-tunnel.trycloudflare.com  |"
[ -n "\${TUNNEL_REGISTERS:-}" ] || exit 1
echo "INF Registered tunnel connection connIndex=0"
exec sleep 30
`

  /** Runs the script in an empty directory, and returns what it printed and the calls it made. */
  const tunnel = (env) => {
    const stub = fs.mkdtempSync(path.join(os.tmpdir(), 'druxt-tunnel-'))
    try {
      fs.mkdirSync(path.join(stub, 'bin'))
      fs.mkdirSync(path.join(stub, 'checkout'))
      fs.writeFileSync(path.join(stub, 'bin/curl'), TUNNEL_CURL, { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'bin/tar'), TAR, { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'bin/sha256sum'), '#!/usr/bin/env bash\ncat > /dev/null\n', { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'cloudflared'), CLOUDFLARED, { mode: 0o755 })
      fs.writeFileSync(path.join(stub, 'curl.log'), '')
      const result = spawnSync('bash', [path.join(scripts, 'run-vscode-tunnel.sh')], {
        encoding: 'utf8',
        env: {
          PATH: `${path.join(stub, 'bin')}:${process.env.PATH}`,
          STUB: stub,
          VSCODE_TUNNEL_DIR: path.join(stub, 'checkout'),
          VSCODE_TUNNEL_KEEP_ALIVE_MINUTES: '0',
          VSCODE_TUNNEL_PASSWORD: 'a password',
          CODE_SERVER_VERSION: '0.0.0',
          ...env,
        },
      })
      const calls = fs.readFileSync(path.join(stub, 'curl.log'), 'utf8').trim().split('\n').filter(Boolean)
      return { ...result, calls }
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

  it('deletes its note when the session ends, and fails when it cannot', () => {
    const ended = tunnel({ ...merge, TUNNEL_REGISTERS: '1' })
    assert.equal(ended.status, 0, ended.stderr)
    assert.equal(ended.calls.filter((call) => call.includes('--request DELETE')).length, 1)

    const stuck = tunnel({ ...merge, TUNNEL_REGISTERS: '1', FAIL_DELETE: '1' })
    assert.equal(stuck.status, 1)
    assert.match(stuck.stderr, /Could not delete the merge request note/)
  })
})
