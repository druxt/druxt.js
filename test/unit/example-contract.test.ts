import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  it.each(['link:../druxt', 'portal:../druxt', 'file:../druxt.tgz', 'workspace:^', '../druxt', './vendor/druxt', '/opt/druxt', '~/druxt', 'C:\\\\druxt', '..'])('refuses a dependency on %s, which needs a file outside the repository', (spec) => {
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'resolutions', 'overrides']) {
      const [failure, ...rest] = checkExample(example({ 'package.json': JSON.stringify({ ...pkg, [field]: { druxt: spec } }) }))
      expect(rest).toEqual([])
      expect(failure?.rule).toBe('standalone')
      expect(failure?.message).toContain(`${field}.druxt`)
    }
  })

  it('refuses one in a nested override', () => {
    const overrides = { parent: { '.': '^1.0.0', 'child': { druxt: 'file:../druxt' } }, other: { '.': '../other' } }
    const [failure, ...rest] = checkExample(example({ 'package.json': JSON.stringify({ ...pkg, overrides }) }))
    expect(rest).toEqual([])
    expect(failure?.rule).toBe('standalone')
    expect(failure?.message).toContain('overrides.parent.child.druxt (file:../druxt), overrides.other.. (../other)')
    expect(rules(example({ 'package.json': JSON.stringify({ ...pkg, overrides: { parent: { druxt: '^1.0.0' } } }) }))).toEqual([])
  })

  it.each(['yarn', 'yarn@', 'yarn@latest', 'not-a-package-manager@1.0.0', 'yarn@4', true])('refuses %s as the package manager, which names no version to install with', (packageManager) => {
    expect(rules(example({ 'package.json': JSON.stringify({ ...pkg, packageManager }) }))).toEqual(['package-manager'])
  })

  it.each(['npm@11.0.0', 'pnpm@10.0.0-rc.1', 'yarn@4.18.1+sha512.abc123', 'bun@1.3.0'])('takes %s as the package manager', (packageManager) => {
    expect(rules(example({ 'package.json': JSON.stringify({ ...pkg, packageManager }) }))).toEqual([])
  })

  it('needs each script to be a command', () => {
    for (const script of [true, 42, '', ' ']) expect(rules(example({ 'package.json': JSON.stringify({ ...pkg, scripts: { dev: script, test: 'playwright test' } }) }))).toEqual(['scripts'])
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

describe('the druxt-site example\'s config', () => {
  it('signs in with the example backend\'s consumer, and reads menu links that have an entity', async () => {
    vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
    // By a path in a variable, as the example's types are its own and not the tests'.
    const file = fileURLToPath(new URL('../../examples/druxt-site/nuxt.config.ts', import.meta.url))
    const { default: config } = await import(file) as { default: unknown }
    vi.unstubAllGlobals()
    const signIn = JSON.parse(readFileSync(new URL('../../examples/drupal/modules/druxt_examples/druxt_examples.sign-in.json', import.meta.url), 'utf8')) as { clientId: string, scope: string }
    expect(config).toMatchObject({ druxt: { auth: { clientId: signIn.clientId, scope: signIn.scope }, menu: { source: 'jsonapi_menu_items' } } })
  })
})

describe('the script', () => {
  const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/examples/check-example.mjs')
  /** Runs the script in one example, on the arguments given. */
  const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' })

  it('checks the directory it is given, with and without a branch, and the current one by default', () => {
    const good = example()
    const bad = example({ 'example.json': null })
    for (const args of [[bad], [bad, '--branch', '2.x'], ['--branch', '2.x', bad]]) {
      const { status, stderr } = run(good, ...args)
      expect([status, stderr.split(':')[0]], args.join(' ')).toEqual([1, 'manifest'])
    }
    expect(run(good).status).toBe(0)
    expect(run(good, '--branch', '0.x').stderr).toContain('manifest-branch')
  })
})
