import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// The checker is a plain script, so an example can copy it and run it with Node alone.
import { checkExample } from '../../scripts/examples/check-example.mjs'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const manifest = { name: 'druxt-site', title: 'Druxt site', description: 'A whole Drupal site on Druxt.', druxt: '2.x', renderer: 'nuxt', backend: 'drupal', needsDrupal: false }
const pkg = { name: 'example-druxt-site', packageManager: 'yarn@4.18.1', scripts: { dev: 'nuxt dev', test: 'playwright test' }, dependencies: { '@druxt/site': '^2.0.0' } }
const readme = '# Druxt site\n\n[Open on StackBlitz](https://stackblitz.com/github/druxt/example-druxt-site/tree/2.x)\n\nSet `DRUXT_BASE_URL` to read a real Drupal.\n'

/** An example that keeps the contract, with these files in place of its own. `null` removes a file. */
const example = (files: Record<string, string | null> = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), 'druxt-example-'))
  made.push(dir)
  const all: Record<string, string | null> = {
    'example.json': JSON.stringify(manifest),
    'package.json': JSON.stringify(pkg),
    'README.md': readme,
    'test/smoke.spec.mjs': '// the smoke spec\n',
    ...files,
  }
  for (const [path, contents] of Object.entries(all)) {
    if (contents === null) continue
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), contents)
  }
  return dir
}

const rules = (dir: string, options?: { branch?: string }): string[] => checkExample(dir, options).map((failure: { rule: string }) => failure.rule)

describe('checkExample()', () => {
  it('passes an example that keeps the contract', () => {
    expect(checkExample(example())).toEqual([])
  })

  it('needs a manifest that names the example, what it runs on and its Druxt line', () => {
    expect(rules(example({ 'example.json': null }))).toEqual(['manifest'])
    expect(rules(example({ 'example.json': '{' }))).toEqual(['manifest'])
    const { renderer: _renderer, ...partial } = manifest
    const [failure] = checkExample(example({ 'example.json': JSON.stringify({ ...partial, needsDrupal: 'no' }) }))
    expect(failure?.rule).toBe('manifest')
    expect(failure?.message).toContain('renderer')
    expect(failure?.message).toContain('needsDrupal')
    expect(rules(example({ 'example.json': JSON.stringify({ ...manifest, druxt: 'latest' }) }))).toEqual(['manifest'])
  })

  // A branch is named for its Druxt line, so a tool reading the manifest on a branch learns which line it is on.
  it('holds the manifest\'s Druxt line to the branch it is on', () => {
    expect(rules(example(), { branch: '2.x' })).toEqual([])
    expect(rules(example(), { branch: '0.x' })).toEqual(['manifest-branch'])
    expect(rules(example({ 'example.json': JSON.stringify({ ...manifest, druxt: '2.x-compat' }) }), { branch: '2.x-compat' })).toEqual([])
    // A feature branch is no line's branch, so nothing is held to it.
    expect(rules(example(), { branch: 'feature/standalone' })).toEqual([])
  })

  it.each(['link:../druxt', 'portal:../druxt', 'file:../druxt.tgz', 'workspace:^'])('refuses a dependency on %s, which needs a file outside the repository', (spec) => {
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'resolutions', 'overrides']) {
      const [failure, ...rest] = checkExample(example({ 'package.json': JSON.stringify({ ...pkg, [field]: { druxt: spec } }) }))
      expect(rest).toEqual([])
      expect(failure?.rule).toBe('standalone')
      expect(failure?.message).toContain(`${field}.druxt`)
    }
  })

  it('needs a package manager, and the dev and test scripts', () => {
    const { packageManager: _manager, ...unpinned } = pkg
    expect(rules(example({ 'package.json': JSON.stringify(unpinned) }))).toEqual(['package-manager'])
    expect(rules(example({ 'package.json': JSON.stringify({ ...pkg, scripts: { dev: 'nuxt dev' } }) }))).toEqual(['scripts'])
    expect(rules(example({ 'package.json': null }))).toEqual(['package'])
  })

  it('needs the smoke spec, in any of the extensions Playwright runs', () => {
    expect(rules(example({ 'test/smoke.spec.mjs': null }))).toEqual(['smoke-spec'])
    expect(rules(example({ 'test/smoke.spec.mjs': null, 'test/smoke.spec.ts': '// the smoke spec\n' }))).toEqual([])
  })

  it('needs a README with the StackBlitz link and the variable that names a real Drupal', () => {
    expect(rules(example({ 'README.md': '# Druxt site\n' }))).toEqual(['stackblitz', 'backend'])
    expect(rules(example({ 'README.md': readme.replace('DRUXT_BASE_URL', 'BASE_URL') }))).toEqual([])
    expect(rules(example({ 'README.md': null }))).toEqual(['readme'])
  })

  it('names every rule a branch breaks, each with what to do', () => {
    const failures = checkExample(example({ 'example.json': null, 'test/smoke.spec.mjs': null, 'README.md': '# Druxt site\n' }))
    expect(failures.map((failure: { rule: string }) => failure.rule)).toEqual(['manifest', 'smoke-spec', 'stackblitz', 'backend'])
    for (const failure of failures) expect(failure.message.length).toBeGreaterThan(20)
  })
})
