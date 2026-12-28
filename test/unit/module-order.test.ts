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

const load = async (modules: unknown[], druxt?: Record<string, unknown>) => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/module-order'), ready: true, overrides: { _prepare: true, modules, ...(druxt ? { druxt } : {}) } as Record<string, unknown> })
  loaded.push(nuxt)
  const options = nuxt.options as unknown as { druxt: Record<string, unknown> }
  const cores = nuxt.options._installedModules.filter((module) => module.meta?.name === '@druxt/core').length
  return { nuxt, druxt: options.druxt, public: nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>, cores }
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

// A site can give every Druxt option with core's entry, a module's own settings among them.
describe('a module\'s settings, given with core\'s entry', () => {
  const both = async (name: string, inline: Record<string, unknown>, given?: Record<string, unknown>, druxt?: Record<string, unknown>) => {
    const entry = ['@druxt/core', { baseUrl: 'https://drupal.test', ...inline }]
    const module = given ? [name, given] : name
    return { after: await load([entry, module], druxt), before: await load([module, entry], druxt) }
  }

  it.each([
    ['router', { wildcard: false }],
    ['schema', { filter: ['node'] }],
    ['entity', { label: false }],
    ['views', { route: false }],
    ['menu', { source: 'linkset' }],
    ['breadcrumb', { home: false }],
    ['blocks', { query: { fields: ['label'] } }],
    ['site', { theme: 'umami' }],
  ])('are kept for %s, whichever is listed first', async (key, settings) => {
    const { after, before } = await both(`@druxt/${key}`, { [key]: settings })
    expect(after.public[key]).toEqual(settings)
    expect(before.public).toEqual(after.public)
    expect(before.druxt).toEqual(after.druxt)
  }, 120_000)

  it('go under the druxt block\'s, and those of the module\'s own entry go over both', async () => {
    const { after, before } = await both('@druxt/menu', { menu: { source: 'linkset', toggleLabel: 'core', query: { minDepth: 1 } } }, { query: { requiredOnly: true } }, { menu: { toggleLabel: 'root' } })
    expect(after.public.menu).toEqual({ source: 'linkset', toggleLabel: 'root', query: { requiredOnly: true } })
    expect(before.public).toEqual(after.public)
  }, 120_000)

  // The server reads the list from its private config, and a render sends Drupal the headers it names.
  it('give a server render the headers to forward, from forwardHeaders and cache.vary, whichever is listed first', async () => {
    const { after, before } = await both('@druxt/router', { forwardHeaders: ['Accept-Language'], cache: { vary: ['X-Site-Region'] } })
    for (const { nuxt, public: published } of [after, before]) {
      expect(nuxt.options.runtimeConfig.druxt).toMatchObject({ forwardHeaders: ['accept-language', 'x-site-region'] })
      expect(published).not.toHaveProperty('forwardHeaders')
    }
  }, 120_000)

  it('leave a baseUrl of the module\'s own entry unused when core\'s has one', async () => {
    const { after, before } = await both('@druxt/menu', {}, { baseUrl: 'https://other.test' })
    expect([after.public.baseUrl, before.public.baseUrl]).toEqual(['https://drupal.test', 'https://drupal.test'])
  }, 120_000)

  it('name the menu\'s source from the 1.x option jsonApiMenuItems', async () => {
    const { after, before } = await both('@druxt/menu', { menu: { jsonApiMenuItems: false } })
    for (const { druxt, public: published } of [after, before]) {
      expect(published.menu).toEqual({ source: 'menu_link_content' })
      expect(druxt.menu).toEqual({ source: 'menu_link_content' })
    }
  }, 120_000)

  it('are used in the build: the view pages, the router\'s wildcard, the schema route and the site\'s file proxy', async () => {
    const paths = async (nuxt: Nuxt) => {
      const pages: Array<{ path: string }> = []
      await nuxt.callHook('pages:extend', pages as never)
      return pages.map((page) => page.path)
    }
    const views = await both('@druxt/views', { views: { pages: { '/articles': { viewId: 'articles' } } } })
    const router = await both('@druxt/router', { router: { wildcard: false } })
    const schema = await both('@druxt/schema', { schema: { refresh: false } })
    const site = await both('@druxt/site', { proxy: { files: false } })
    for (const order of ['after', 'before'] as const) {
      expect(await paths(views[order].nuxt)).toContain('/articles')
      expect((await paths(router[order].nuxt)).filter((path) => path.includes('pathMatch'))).toEqual([])
      expect(schema[order].nuxt.options.serverHandlers.filter((handler) => handler.route?.includes('/schema/'))).toEqual([])
      expect(site[order].public.proxy).toMatchObject({ files: false })
    }
  }, 240_000)
})
