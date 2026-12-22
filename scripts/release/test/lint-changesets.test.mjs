import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { lineMajor, lintChangeset, parseChangeset, pendingChangesets, snapshotChangesets } from '../lint-changesets.mjs'

const packages = new Map([
  ['druxt', { version: '0.25.0' }],
  ['druxt-menu', { version: '0.22.0' }],
  ['druxt-views', { version: '0.23.0' }],
])

const changeset = (summary, releases = "'druxt': patch") => `---\n${releases}\n---\n\n${summary}\n`
// The packages are at 0.x. The line is 0.x unless a test names another.
const lint = (...args) => lintChangeset(changeset(...args), packages, 0)

test('passes a changeset in the project style', () => {
  assert.deepEqual(lint('fix(#836): `getSchema()` resolves `false` when the bundle has no display.\n\nCheck the result first.'), [])
  assert.deepEqual(lint('feat(#87, #88): pass `attrs` through to the wrapper.'), [])
})

test('parses quoted and bare frontmatter', () => {
  assert.deepEqual(parseChangeset("---\n'druxt': patch\ndruxt-menu: minor\n---\n\nfix(#1): a.").releases, { druxt: 'patch', 'druxt-menu': 'minor' })
  assert.equal(parseChangeset('fix(#1): no frontmatter.'), null)
})

test('needs a type and an issue or pull request in the prefix', () => {
  for (const summary of ['the cache keeps more.', 'fix: the cache keeps more.', 'fix(druxt): the cache keeps more.']) {
    assert.match(lint(summary).join('\n'), /must start with `type\(#N\): `/)
  }
})

test('writes the sentence lowercase, unless it opens with code', () => {
  assert.match(lint('fix(#1): The cache keeps more.').join('\n'), /starts its sentence with a capital/)
  assert.deepEqual(lint('fix(#1): `DruxtClient` keeps more.'), [])
})

test('says what is true now, not that something was fixed', () => {
  for (const verb of ['fix', 'Fixes', 'fixed']) {
    assert.match(lint(`fix(#1): ${verb.toLowerCase()} a query that reached Drupal empty.`).join('\n'), /renders as "Fixed …"/)
  }
})

test('refuses a package that is not published here, a bad bump and a major on 0.x', () => {
  assert.match(lint('fix(#1): a.', "'druxt-docgen': patch").join('\n'), /not a published package/)
  assert.match(lint('fix(#1): a.', "'druxt': tiny").join('\n'), /bump "tiny"/)
  assert.match(lint('fix(#1)!: a.', "'druxt': major").join('\n'), /publishes 1\.0\.0/)
})

test('takes a major that reaches the line\'s own major, and refuses one that passes it', () => {
  const major = changeset('feat(#1)!: the store renames `get`.', "'druxt': major")
  // On 1.0.x, a package at 0.x takes the major that publishes 1.0.0.
  assert.deepEqual(lintChangeset(major, packages, 1), [])
  // A package already at 1.x would publish 2.0.0, which is another line's.
  const released = new Map([['druxt', { version: '1.0.0' }]])
  assert.match(lintChangeset(major, released, 1).join('\n'), /publishes 2\.0\.0\. This line releases 1\.x/)
  // A candidate of 1.0.0 is short of 1.0.0, so a major from it publishes 1.0.0, as changesets versions it. That is
  // the case after `changeset pre exit`, when the major that made the candidates is pending again.
  const candidate = new Map([['druxt', { version: '1.0.0-rc.0' }]])
  assert.deepEqual(lintChangeset(major, candidate, 1), [])
  assert.match(lintChangeset(major, candidate, 0).join('\n'), /publishes 1\.0\.0\. This line releases 0\.x/)
  // A candidate of 2.0.0 on line 1 is past the line.
  const next = new Map([['druxt', { version: '2.0.0-rc.3' }]])
  assert.match(lintChangeset(major, next, 1).join('\n'), /publishes 2\.0\.0/)
  // On 0.x it is refused, and the message names the line.
  assert.match(lintChangeset(major, packages, 0).join('\n'), /This line releases 0\.x, so a breaking change here is a minor/)
})

test('reads the line\'s major from the base branch, and refuses a base branch that names no line', () => {
  assert.equal(lineMajor('origin/0.x'), 0)
  assert.equal(lineMajor('origin/1.0.x'), 1)
  assert.equal(lineMajor('2.0.x'), 2)
  assert.equal(lineMajor('origin/12.3.x'), 12)
  for (const odd of [undefined, '', 'origin/main', 'origin/x', 'origin/1.0', 'origin/1.0.x-next', 'origin/v1.x']) {
    assert.throws(() => lineMajor(odd), /names no release line/, String(odd))
  }
})

test('a changeset is not checked without its line', () => {
  assert.throws(() => lintChangeset(changeset('fix(#1): a.'), packages), /release line/)
})

test('a breaking change is not a patch', () => {
  assert.match(lint('fix(#1)!: the store renames `get`.').join('\n'), /breaking but releases a patch/)
  assert.match(lint('fix(#1): the store renames `get`.\n\nBREAKING CHANGE: rename the call.').join('\n'), /breaking but releases a patch/)
  assert.deepEqual(lint('fix(#1)!: the store renames `get`.', "'druxt': minor"), [])
})

test('a stable line takes no breaking change', () => {
  // From 1.0.0 a breaking change is a major release, and a major is another
  // line's. So on 1.x it is refused at any level, and sent to the next line.
  const stable = new Map([['druxt', { version: '1.0.0' }]])
  const on = (summary, releases) => lintChangeset(changeset(summary, releases), stable, 1).join('\n')
  assert.match(on('feat(#1)!: the store renames `get`.', "'druxt': minor"), /is breaking\. This line releases 1\.x, and a breaking change is a major release, which the next line takes/)
  assert.match(on('fix(#1): the store renames `get`.\n\nBREAKING CHANGE: rename the call.', "'druxt': patch"), /is breaking\. This line releases 1\.x/)
  assert.doesNotMatch(on('fix(#1)!: the store renames `get`.', "'druxt': patch"), /A breaking change is a minor on 0\.x/)
  assert.deepEqual(lintChangeset(changeset('feat(#1): the store has `peek`.', "'druxt': minor"), stable, 1), [])
  // A major past the line gets the same direction, not the 0.x one.
  assert.match(on('feat(#1): the store renames `get`.', "'druxt': major"), /publishes 2\.0\.0\. This line releases 1\.x, so a breaking change goes to the next line/)
  assert.doesNotMatch(on('feat(#1): the store renames `get`.', "'druxt': major"), /here is a minor/)
  // The major that reaches the line's own first version is the line's to take, marked breaking or not.
  assert.deepEqual(lintChangeset(changeset('feat(#1): the first stable release.', "'druxt': major"), packages, 1), [])
  assert.deepEqual(lintChangeset(changeset('feat(#1)!: the first stable release.', "'druxt': major"), packages, 1), [])
  // A breaking major past the line is refused once, by the version it publishes.
  assert.equal(lintChangeset(changeset('feat(#1)!: the store renames `get`.', "'druxt': major"), stable, 1).length, 1)
})

test('keeps headings and bare code blocks out of the changelog', () => {
  assert.match(lint('fix(#1): a.\n\n## Upgrading\n\nDo it.').join('\n'), /Markdown heading/)
  assert.deepEqual(lint('fix(#1): a.\n\n```sh\n# a shell comment, not a heading\n```'), [])
  assert.match(lint('fix(#1): a.\n\n```\nconst a = 1\n```').join('\n'), /without a language/)
  assert.deepEqual(lint('fix(#1): a.\n\n```js\nconst a = 1\n```\n\n```diff\n- a\n```'), [])
})

test('writes for the person upgrading, not about the change', () => {
  assert.match(lint('fix(#1): a query reaches Drupal whole, as this PR fixes.').join('\n'), /talks about the change itself/)
  assert.match(lint('fix(#1): a query reaches Drupal whole.\n\nWe now encode it.').join('\n'), /talks about the change itself/)
  // Code is not prose.
  assert.deepEqual(lint('fix(#1): `we.commit()` works.'), [])
})

test('a changeset for several packages reads correctly in each changelog', () => {
  const both = "'druxt-menu': patch\n'druxt-views': patch"
  assert.deepEqual(lint('fix(#905): generated stories load when a label holds a quote.', both), [])
  assert.match(lint('fix(#1): this package loads stories with quotes.', both).join('\n'), /says "this package"/)

  const owned = lint('fix(#1): `DruxtMenu` renders a quoted label.', both).join('\n')
  assert.match(owned, /`DruxtMenu` from druxt-menu, which reads as off-topic in the changelogs of druxt-views/)
  assert.deepEqual(lint('fix(#1): in `druxt-menu`, `DruxtMenu` renders a quoted label.', both), [])

  // Core components are shared, and one package alone has no other changelog.
  assert.deepEqual(lint('fix(#1): `DruxtClient` sends a quoted label.', both), [])
  assert.deepEqual(lint('fix(#1): `DruxtMenu` renders a quoted label.', "'druxt-menu': patch"), [])
})

test('a package named twice is refused, as changesets refuses it', () => {
  assert.match(lint('fix(#1): a.', "'druxt': patch\n'druxt': minor").join('\n'), /names "druxt" more than once/)
})

test('reads fences as Markdown does: tildes, and a closing fence at least as long', () => {
  // A heading-like line inside a tilde block is code.
  assert.deepEqual(lint('fix(#1): a.\n\n~~~js\n# not a heading\n~~~'), [])
  assert.match(lint('fix(#1): a.\n\n~~~\nconst a = 1\n~~~').join('\n'), /without a language/)
  // A shorter fence inside a longer one does not close it.
  assert.deepEqual(lint('fix(#1): a.\n\n````md\n```\n# still code\n```\n````'), [])
  // Once the block closes, a heading after it counts.
  assert.match(lint('fix(#1): a.\n\n```js\na()\n```\n\n# After').join('\n'), /Markdown heading/)
})

test('a heading after a tab, or with no text, is still a heading', () => {
  assert.match(lint('fix(#1): a.\n\n##\tUpgrading').join('\n'), /Markdown heading/)
  assert.match(lint('fix(#1): a.\n\n###').join('\n'), /Markdown heading/)
  // A hash with no space is a tag, not a heading.
  assert.deepEqual(lint('fix(#1): a.\n\n#hashtag in a sentence.'), [])
})

test('a changeset that pre mode has versioned is no longer pending', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'druxt-changesets-'))
  fs.mkdirSync(path.join(root, '.changeset'))
  const write = (name, text) => fs.writeFileSync(path.join(root, '.changeset', name), text)
  write('README.md', '# Changesets\n')
  write('one-major.md', changeset('feat(#1120)!: the first stable release.', "'druxt': major"))
  write('a-fix.md', changeset('fix(#1): `get()` keeps its query.'))
  const ids = () => pendingChangesets(root).map(({ id }) => id)
  const snapshot = () => snapshotChangesets(root).map(({ id }) => id)

  // Outside pre mode, every changeset is pending.
  assert.deepEqual(ids(), ['a-fix', 'one-major'])

  // A candidate has versioned the major: its file stays, and its id is recorded.
  write('pre.json', JSON.stringify({ mode: 'pre', tag: 'rc', initialVersions: {}, changesets: ['one-major'] }))
  assert.deepEqual(ids(), ['a-fix'])
  // The package is at 1.0.0-rc.0 by then. Checked again, the major would be
  // refused as one that publishes 2.0.0, and every candidate would fail.
  const candidate = new Map([['druxt', { version: '1.0.0-rc.0' }]])
  assert.deepEqual(pendingChangesets(root).flatMap(({ source }) => lintChangeset(source, candidate, 1)), [])

  assert.deepEqual(snapshot(), ['a-fix'])
  // After `changeset pre exit`, the ids are still listed until the version commit removes the files.
  write('pre.json', JSON.stringify({ mode: 'exit', tag: 'rc', initialVersions: {}, changesets: ['one-major'] }))
  assert.deepEqual(ids(), ['a-fix', 'one-major'])
  // The stable release is due the major again. A development snapshot is not, so the push that leaves pre mode
  // cuts none.
  assert.deepEqual(snapshot(), ['a-fix'])
  // The major is pending again then, with the package still at a candidate. It passes, as it publishes 1.0.0.
  assert.deepEqual(pendingChangesets(root).flatMap(({ source }) => lintChangeset(source, candidate, 1)), [])
  fs.rmSync(root, { recursive: true })
})
