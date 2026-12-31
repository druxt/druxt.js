import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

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

test('the version and release jobs are off until the first alpha', () => {
  for (const name of ['version', 'release']) assert.match(job(name), /^ {4}if: \$\{\{ false \}\}$/m, name)
})
