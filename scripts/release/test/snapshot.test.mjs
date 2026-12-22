import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { leavePreMode, snapshotChangeset, snapshotDependents } from '../snapshot.mjs'

const pkg = (name, deps = {}, extra = {}) => ({ dir: `/nowhere/${name}`, manifest: { name, version: '1.0.0', dependencies: deps, ...extra } })

test('a package that depends on a released sibling joins the snapshot', () => {
  const packages = [pkg('core'), pkg('breadcrumb', { core: '^1.0.0' }), pkg('menu', { core: '^1.0.0' })]
  assert.deepEqual(snapshotDependents({ packages, released: ['core', 'menu'] }), ['breadcrumb'])
})

test('a dependent of a dependent joins too', () => {
  const packages = [pkg('core'), pkg('router', { core: '^1.0.0' }), pkg('site', { router: '^1.0.0' })]
  assert.deepEqual(snapshotDependents({ packages, released: ['core'] }), ['router', 'site'])
})

test('peer dependencies count', () => {
  const packages = [pkg('core'), pkg('blocks', {}, { peerDependencies: { core: '^1.0.0' } })]
  assert.deepEqual(snapshotDependents({ packages, released: ['core'] }), ['blocks'])
})

test('a package that depends on nothing released stays out', () => {
  const packages = [pkg('core'), pkg('views', { core: '^1.0.0' }), pkg('site', { views: '^1.0.0' }), pkg('menu', { core: '^1.0.0' })]
  assert.deepEqual(snapshotDependents({ packages, released: ['views'] }), ['site'])
})

test('private packages stay out', () => {
  const packages = [pkg('core'), pkg('utils', { core: '^1.0.0' }, { private: true })]
  assert.deepEqual(snapshotDependents({ packages, released: ['core'] }), [])
})

test('the changeset gives each package a patch', () => {
  assert.equal(snapshotChangeset(['breadcrumb', 'site']), "---\n'breadcrumb': patch\n'site': patch\n---\n\nBuilt against the snapshot of the packages it depends on.\n")
})

test('leaving pre mode drops the changesets a candidate has versioned', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshot-'))
  const directory = path.join(root, '.changeset')
  fs.mkdirSync(directory)
  const write = (name, body) => fs.writeFileSync(path.join(directory, name), body)
  const files = () => fs.readdirSync(directory).sort()
  write('README.md', 'About changesets.')
  write('one-major.md', "---\n'druxt': major\n---\n\nfeat: a major.\n")
  write('a-fix.md', "---\n'druxt': patch\n---\n\nfix: a fix.\n")

  // Outside pre mode there is nothing to leave.
  leavePreMode(root)
  assert.deepEqual(files(), ['README.md', 'a-fix.md', 'one-major.md'])

  // In pre mode the versioned changeset keeps its file. Left in the snapshot,
  // it would release its packages again, from a fix that names none of them.
  write('pre.json', JSON.stringify({ mode: 'pre', tag: 'rc', initialVersions: {}, changesets: ['one-major'] }))
  leavePreMode(root)
  assert.deepEqual(files(), ['README.md', 'a-fix.md'])

  // After `changeset pre exit` the stable release is due those changesets
  // again. A snapshot is not: a candidate has already carried them.
  write('one-major.md', "---\n'druxt': major\n---\n\nfeat: a major.\n")
  write('pre.json', JSON.stringify({ mode: 'exit', tag: 'rc', initialVersions: {}, changesets: ['one-major'] }))
  leavePreMode(root)
  assert.deepEqual(files(), ['README.md', 'a-fix.md'])
  fs.rmSync(root, { recursive: true })
})
