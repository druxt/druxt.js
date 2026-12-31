import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkPackages } from '../check.mjs'
import { pinSiblings, workspaceRanges } from '../pin-siblings.mjs'

const SNAPSHOT = '2.0.0-dev.20261231000000'

const pkg = (name, extra = {}) => ({ dir: `/nowhere/${name}`, manifest: { name, version: SNAPSHOT, ...extra } })

const script = (name) => fileURLToPath(new URL(`../${name}.mjs`, import.meta.url))

/** A repository with these package manifests, which the callback runs in. */
const withRepository = (manifests, run) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-pin-'))
  try {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }))
    for (const manifest of manifests) {
      fs.mkdirSync(path.join(root, 'packages', manifest.name), { recursive: true })
      fs.writeFileSync(path.join(root, 'packages', manifest.name, 'package.json'), JSON.stringify(manifest))
    }
    run(root)
  } finally {
    fs.rmSync(root, { recursive: true })
  }
}

test('every form of workspace range becomes the exact version of the sibling', () => {
  for (const range of ['workspace:^', 'workspace:~', 'workspace:*', 'workspace:^2.0.0-alpha.0']) {
    const [core] = pinSiblings([pkg('client'), pkg('core', { dependencies: { client: range } })])
    assert.deepEqual(core.manifest.dependencies, { client: SNAPSHOT }, range)
  }
})

test('every dependency field is pinned, and outside ranges are left alone', () => {
  const core = pkg('core', {
    dependencies: { client: 'workspace:^', defu: '^6.1.4' },
    peerDependencies: { devtools: 'workspace:^', nuxt: '^4.4.4' },
    optionalDependencies: { client: 'workspace:^' },
    devDependencies: { devtools: 'workspace:^' },
  })
  const [{ dir, manifest }] = pinSiblings([pkg('client'), core, pkg('devtools')])
  assert.equal(dir, core.dir)
  assert.deepEqual(manifest.dependencies, { client: SNAPSHOT, defu: '^6.1.4' })
  assert.deepEqual(manifest.peerDependencies, { devtools: SNAPSHOT, nuxt: '^4.4.4' })
  assert.deepEqual(manifest.optionalDependencies, { client: SNAPSHOT })
  assert.deepEqual(manifest.devDependencies, { devtools: SNAPSHOT })
})

test('a sibling keeps its own version when the versions differ', () => {
  const client = { dir: '/nowhere/client', manifest: { name: 'client', version: '2.0.0-alpha.0' } }
  const [core] = pinSiblings([client, pkg('core', { dependencies: { client: 'workspace:^' } })])
  assert.deepEqual(core.manifest.dependencies, { client: '2.0.0-alpha.0' })
})

test('the pinned set passes the release check, which refuses it before', () => {
  const packages = [pkg('client'), pkg('core', { dependencies: { client: 'workspace:^' } })]
  assert.match(checkPackages({ packages, files: false })[0], /does not resolve from npm/)
  assert.deepEqual(checkPackages({ packages: [packages[0], ...pinSiblings(packages)], files: false }), [])
})

test('packages with no workspace range, and private packages, are not changed', () => {
  const packages = [pkg('client'), pkg('utils', { private: true, dependencies: { client: 'workspace:^' } })]
  assert.deepEqual(pinSiblings(packages), [])
})

test('a workspace range that names no published sibling is refused', () => {
  const missing = [pkg('core', { dependencies: { client: 'workspace:^' } })]
  assert.throws(() => pinSiblings(missing), /core: dependencies\.client is "workspace:\^", which names no package of this release/)
  const unpublished = [pkg('client', { private: true }), pkg('core', { devDependencies: { client: 'workspace:^' } })]
  assert.throws(() => pinSiblings(unpublished), /core: devDependencies\.client/)
})

test('the ranges a manifest still holds are listed', () => {
  const { manifest } = pkg('core', { dependencies: { client: SNAPSHOT }, peerDependencies: { devtools: 'workspace:^' } })
  assert.deepEqual(workspaceRanges(manifest), ['peerDependencies.devtools is "workspace:^"'])
})

test('the command writes the manifests, and a second run changes nothing', () => {
  withRepository([pkg('client').manifest, pkg('core', { dependencies: { client: 'workspace:^' } }).manifest], (root) => {
    const run = () => spawnSync(process.execPath, [script('pin-siblings')], { cwd: root, encoding: 'utf8' })
    const file = path.join(root, 'packages/core/package.json')
    const first = run()
    assert.equal(first.status, 0, first.stderr)
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).dependencies, { client: SNAPSHOT })
    assert.match(run().stdout, /no sibling ranges to pin/)
  })
})

test('the command fails, and writes nothing, when a range has no version to pin', () => {
  withRepository([pkg('client').manifest, pkg('core', { dependencies: { client: 'workspace:^', gone: 'workspace:^' } }).manifest], (root) => {
    const file = path.join(root, 'packages/core/package.json')
    const before = fs.readFileSync(file, 'utf8')
    const result = spawnSync(process.execPath, [script('pin-siblings')], { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /core: dependencies\.gone/)
    assert.equal(fs.readFileSync(file, 'utf8'), before)
  })
})

test('the pack refuses a manifest that still holds a workspace range', () => {
  withRepository([pkg('client').manifest, pkg('core', { devDependencies: { client: 'workspace:^' } }).manifest], (root) => {
    const result = spawnSync(process.execPath, [script('pack'), 'out'], { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /core: devDependencies\.client is "workspace:\^".*pin-siblings/)
    assert.equal(fs.existsSync(path.join(root, 'out')), false)
  })
})
