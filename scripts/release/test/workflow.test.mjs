import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// Two steps of the release workflow that pre mode depends on. They are shell
// in a workflow file, which no other test runs, so they are read as text.
const workflow = fs.readFileSync(fileURLToPath(new URL('../../../.github/workflows/release.yml', import.meta.url)), 'utf8')

// The workflow without its comment lines. A step or a trigger that is
// commented out is still in the text, and must not pass for one that runs.
const active = workflow
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n')

test('a dev snapshot leaves pre mode before it is versioned', () => {
  // With pre.json in place, `changeset version --snapshot` refuses to run.
  // The script leaves pre mode, as the snapshot tests cover. A bare `rm` of
  // the file would bring back the changesets a candidate has versioned.
  const leave = active.indexOf('node scripts/release/snapshot.mjs')
  const version = active.indexOf('yarn changeset version --snapshot dev')
  assert.ok(leave > 0, 'the snapshot job runs the script that leaves pre mode')
  assert.ok(version > leave, 'and does so before it versions the snapshot')
  assert.doesNotMatch(workflow, /rm -f \.changeset\/pre\.json/)
})

test('a prerelease is published under the next dist-tag, and released as a pre-release', () => {
  // The workflow's own lines, run in bash, so the shell is what is tested.
  const lines = /^ *tag=""\n *case "\$version" in\n.*\n *esac$/m.exec(workflow)
  assert.ok(lines, 'the publish step works the tag out of the version')
  const tagOf = (version) => execFileSync('bash', ['-c', `version="$1"\n${lines[0]}\nprintf %s "$tag"`, 'bash', version], { encoding: 'utf8' })
  assert.equal(tagOf('1.0.0'), '')
  assert.equal(tagOf('1.0.0-rc.0'), 'next')
  assert.equal(tagOf('1.0.0-rc.12'), 'next')
  assert.equal(tagOf('2.0.0-alpha.1'), 'next')
  // The tag is worked out before either use, and both uses take it.
  const tag = workflow.indexOf(lines[0])
  const publish = workflow.indexOf('npm publish "./release-packages/$file" --access public ${tag:+--tag "$tag"}')
  const release = workflow.indexOf('--notes-file "release-packages/$file.md" ${tag:+--prerelease}')
  assert.ok(publish > tag, 'npm gets the dist-tag')
  assert.ok(release > publish, 'and the GitHub Release is marked a pre-release')
})

test('a candidate\'s version commit starts the release, and cuts no dev snapshot', () => {
  // In pre mode, `changeset version` keeps the changeset files and changes
  // .changeset/pre.json alone, so the push must be matched by that file.
  const push = /^ {2}push:\n(?: {4}.*\n)+/m.exec(active)
  assert.ok(push, 'the workflow runs on a push')
  assert.match(push[0], /- '\.changeset\/\*\.md'/)
  assert.match(push[0], /- '\.changeset\/pre\.json'/)
  // The snapshot counts what is pending, not the files: a changeset a
  // candidate has versioned keeps its file.
  assert.match(workflow, /count=\$\(node --input-type=module -e "import \{ snapshotChangesets \} from '\.\/scripts\/release\/lint-changesets\.mjs'/)
  assert.doesNotMatch(workflow, /count=\$\(find \.changeset/)
})

test('a snapshot packs only the versions it made', () => {
  // The version job packs whatever npm lacks. The snapshot job must not: a
  // candidate that waits for approval is one of those, and the dev job
  // publishes with no approval.
  const snapshot = /^ {2}snapshot:\n(?:(?: {4}.*)?\n)+/m.exec(active)
  assert.ok(snapshot, 'the workflow has a snapshot job')
  const pack = / {6}- name: Pack the tarballs\n(?:(?: {8}.*)?\n)+/.exec(snapshot[0])
  assert.ok(pack, 'the snapshot job packs the tarballs')
  assert.match(pack[0], /check\.mjs --list-unpublished --tag=dev/)
  // A candidate's version commit leaves nothing pending. The step would then
  // list no snapshot version and fail the job, so it runs only for a snapshot.
  assert.match(pack[0], /^ {8}if: steps\.pending\.outputs\.count != '0'$/m)
})

test('the GitLab rehearsal counts and prepares a snapshot as the workflow does', () => {
  const gitlab = fs.readFileSync(fileURLToPath(new URL('../../../.gitlab-ci.yml', import.meta.url)), 'utf8')
  assert.match(gitlab, /import \{ snapshotChangesets \} from '\.\/scripts\/release\/lint-changesets\.mjs'/)
  assert.match(gitlab, /node scripts\/release\/snapshot\.mjs\n\s+yarn changeset version --snapshot dev/)
  assert.doesNotMatch(gitlab, /rm -f \.changeset\/pre\.json/)
})
