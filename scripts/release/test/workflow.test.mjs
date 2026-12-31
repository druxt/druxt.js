import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The release steps are shell in workflow files, which no other test runs, so
// they are read as text, without the comment lines.
const read = (file) => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n')

const workflow = read('.github/workflows/release.yml')

/** One job of the release workflow, from its name to the next job. */
const job = (name) => {
  const match = new RegExp(`^ {2}${name}:\\n(?:(?: {4}.*)?(?:\\n|$))+`, 'm').exec(workflow)
  assert.ok(match, `the workflow has a ${name} job`)
  return match[0]
}

/** Asserts that a text holds these parts, in this order. */
const inOrder = (text, parts) => {
  let from = 0
  for (const part of parts) {
    const at = text.indexOf(part, from)
    assert.ok(at >= 0, `"${part}" comes next`)
    from = at + part.length
  }
}

const STEPS = [
  'rm -f .changeset/pre.json',
  'node scripts/release/snapshot.mjs',
  'yarn changeset version --snapshot dev',
  'yarn build',
  'node scripts/release/pin-siblings.mjs',
  'yarn release:check --require-packages',
  'node scripts/release/pack.mjs dev-packages',
]

test('the snapshot job pins the packages between the build and the pack', () => {
  inOrder(job('snapshot'), STEPS)
})

test('the GitLab rehearsal runs the steps of the snapshot job', () => {
  inOrder(read('.gitlab-ci.yml'), STEPS)
})

test('the snapshot job packs only the versions it made, and cannot publish', () => {
  assert.match(job('snapshot'), /check\.mjs --list-unpublished --tag=dev/)
  assert.doesNotMatch(job('snapshot'), /id-token|npm publish/)
})

test('the dev job publishes from 2.0.x only, behind the variable of this line', () => {
  const condition = /^ {4}if: >-\n((?: {6}.*\n)+)/m.exec(job('dev'))
  assert.ok(condition, 'the dev job has a condition')
  assert.deepEqual(condition[1].trim().split(/\s*&&\s*/), [
    "github.event_name != 'pull_request'",
    "github.ref == 'refs/heads/2.0.x'",
    "vars.NPM_PUBLISH_2X == 'true'",
    "needs.snapshot.outputs.count != '0'",
  ])
  assert.match(job('dev'), /npm publish "\.\/dev-packages\/\$file" --tag dev --access public/)
})

// The step's own shell, run with an npm that answers from the environment: ON_NPM
// lists the versions it has, and REFUSES names a tarball it will not publish.
const NPM = `#!/bin/bash
case "$1" in
  view) [[ " $ON_NPM " == *" $2 "* ]] && echo "\${2##*@}" && exit 0; echo 'npm error code E404' >&2; exit 1 ;;
  publish) echo "$*" >> "$CALLS"; [[ "$2" != "$REFUSES" ]] ;;
  *) exit 2 ;;
esac
`

/** Runs the dev job's publish step for core and client, and returns its exit status and what it published. */
const publishDev = (t, env = {}) => {
  const step = /^ {6}- name: Publish under the dev tag\n(?: {8}.*\n)*? {8}run: \|\n((?: {10}.*(?:\n|$))+)/m.exec(job('dev'))
  assert.ok(step, 'the dev job has a publish step')

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-job-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'bin'))
  fs.mkdirSync(path.join(dir, 'dev-packages'))
  fs.writeFileSync(path.join(dir, 'bin/npm'), NPM, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, 'dev-packages/manifest.json'), JSON.stringify([
    { name: '@druxt/core', version: '2.0.0-dev.1', file: 'core.tgz' },
    { name: '@druxt/client', version: '2.0.0-dev.1', file: 'client.tgz' },
  ]))

  const calls = path.join(dir, 'calls')
  fs.writeFileSync(calls, '')
  // The flags GitHub gives a step with `shell: bash`.
  const { status } = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step[1]], {
    cwd: dir,
    env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, CALLS: calls, GITHUB_STEP_SUMMARY: `${dir}/summary`, ON_NPM: '', REFUSES: '', ...env },
  })
  return { status, published: fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) }
}

const CORE = 'publish ./dev-packages/core.tgz --tag dev --access public'
const CLIENT = 'publish ./dev-packages/client.tgz --tag dev --access public'

test('the dev job publishes every package in the order of the manifest', (t) => {
  assert.deepEqual(publishDev(t), { status: 0, published: [CORE, CLIENT] })
})

test('the dev job skips a version npm has, so a rerun finishes a partial publish', (t) => {
  assert.deepEqual(publishDev(t, { ON_NPM: '@druxt/core@2.0.0-dev.1' }), { status: 0, published: [CLIENT] })
})

test('the dev job publishes a version when npm only has another one of the package', (t) => {
  assert.deepEqual(publishDev(t, { ON_NPM: '@druxt/core@2.0.0-dev.0' }), { status: 0, published: [CORE, CLIENT] })
})

test('the dev job stops at a publish npm refuses', (t) => {
  assert.deepEqual(publishDev(t, { REFUSES: './dev-packages/core.tgz' }), { status: 1, published: [CORE] })
})

test('the version and release jobs are off until the first alpha', () => {
  for (const name of ['version', 'release']) assert.match(job(name), /^ {4}if: \$\{\{ false \}\}$/m, name)
})
