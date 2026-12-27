import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterEach, describe, expect, it } from 'vitest'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []
afterEach(async () => {
  await Promise.all(loaded.splice(0).map((nuxt) => nuxt.close()))
})

// Core's options, given with its entry in `modules`, as a site can give them.
const core = ['@druxt/core', { baseUrl: 'https://drupal.test', prefixes: { en: '', es: 'spanish' } }]

const load = async (modules: unknown[]) => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/module-order'), ready: true, overrides: { _prepare: true, modules } as Record<string, unknown> })
  loaded.push(nuxt)
  const options = nuxt.options as unknown as { druxt: Record<string, unknown> }
  const cores = nuxt.options._installedModules.filter((module) => module.meta?.name === '@druxt/core').length
  return { druxt: options.druxt, public: nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>, cores }
}

// 1.x's modules each added `druxt` themselves. A site lists them in any order, with core or without it.
describe.each(['@druxt/router', '@druxt/schema', '@druxt/entity', '@druxt/views', '@druxt/menu', '@druxt/breadcrumb', '@druxt/blocks', '@druxt/site'])('%s and core, in either order', (name) => {
  it('builds the same, with the options core was given, whichever is listed first', async () => {
    const after = await load([core, name])
    const before = await load([name, core])
    expect(before.druxt).toMatchObject({ baseUrl: 'https://drupal.test', prefixes: { en: '', es: 'spanish' } })
    expect(before.public).toEqual(after.public)
    expect(before.druxt).toEqual(after.druxt)
    expect([before.cores, after.cores]).toEqual([1, 1])
  }, 120_000)

  it('installs core itself when the site does not list it', async () => {
    const alone = await load([[name, { baseUrl: 'https://drupal.test' }]])
    expect(alone.public).toMatchObject({ baseUrl: 'https://drupal.test' })
  }, 120_000)
})
