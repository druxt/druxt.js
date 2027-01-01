import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The standalone sign-in tests skip themselves without a Drupal they can set up, and Drush says whether there is one.
describe('hasDrush, which the standalone tests skip on', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'druxt-drush-'))
    vi.resetModules()
    vi.stubEnv('CI', '')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    rmSync(dir, { recursive: true, force: true })
  })

  /** A Drush that runs a script and records how it was called. */
  const drush = (script: string) => {
    const file = join(dir, 'drush')
    writeFileSync(file, `#!/bin/sh\necho "$*" >> "${dir}/calls"\n${script}\n`)
    chmodSync(file, 0o755)
    vi.stubEnv('DRUXT_DRUSH', file)
  }
  const load = () => import('../standalone/drush')

  it('is true for a Drush that reaches a bootstrapped site, asked once', async () => {
    drush('echo Successful')
    expect((await load()).hasDrush).toBe(true)
    expect((await load()).hasDrush).toBe(true)
    expect(readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n')).toEqual(['status --field=bootstrap'])
  })

  it.each([
    ['reaches no site', 'exit 0'],
    ['fails', 'echo "The database is gone." >&2; exit 1'],
  ])('is false for a Drush that %s', async (_name, script) => {
    drush(script)
    expect((await load()).hasDrush).toBe(false)
  })

  // A backend that was stopped keeps its database, so Drush still reaches it.
  it('is false for a site that Drush reaches and no server answers for, and throws in CI', async () => {
    drush('echo Successful')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    expect((await load()).hasDrush).toBe(false)
    vi.resetModules()
    vi.stubEnv('CI', 'true')
    await expect(load()).rejects.toThrow('does not answer')
  })

  it('is false when Drush is not installed', async () => {
    vi.stubEnv('DRUXT_DRUSH', join(dir, 'missing'))
    expect((await load()).hasDrush).toBe(false)
  })

  // A skipped file passes, so a pipeline whose Drupal did not come up has to fail here.
  it('throws in CI for a Drush that is installed and reaches no site', async () => {
    drush('exit 0')
    vi.stubEnv('CI', 'true')
    await expect(load()).rejects.toThrow('Drush reaches no Drupal site')
  })
})
