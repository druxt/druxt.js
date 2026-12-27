import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { druxtDefaults, druxtProxyRoutes } from '../../packages/core/src/kit'
import { index, json } from './fake-drupal'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

/** Loads a fixture app. `_prepare` skips the build's reads of Drupal, so the languages are read only without it. */
const load = async (app: string, prepare = true, dev = false): Promise<Nuxt> => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures', app), ready: true, overrides: { _prepare: prepare, ...(dev ? { dev } : {}) } })
  loaded.push(nuxt)
  return nuxt
}

const languages = 'configurable_language--configurable_language'

/** A Drupal with English unprefixed and Spanish under `/es`, as core's language read finds them. */
const stubLanguages = () => vi.stubGlobal('fetch', vi.fn(async (input: string) => {
  const path = new URL(input).pathname
  if (path === '/jsonapi') return json(index('', [languages]), 200, { 'content-language': 'en' })
  if (path === '/jsonapi/configurable_language/configurable_language') {
    return json({ data: ['en', 'es'].map((id) => ({ type: languages, id, attributes: { drupal_internal__id: id } })), links: {} })
  }
  if (path === '/es/jsonapi') return json({ links: { self: { href: 'https://drupal.test/es/jsonapi' } } }, 200, { 'content-language': 'es' })
  return json({}, 404)
}))

let withOptions: Nuxt
let alone: Nuxt
let prefixed: Nuxt
let unreachable: Nuxt
beforeAll(async () => {
  withOptions = await load('menu-module')
  alone = await load('menu-alone')
  stubLanguages()
  try {
    prefixed = await load('menu-module', false)
  } finally {
    vi.unstubAllGlobals()
  }
  // A Drupal that cannot be reached, in development: core stops a production build there, and lets development go on.
  vi.stubGlobal('fetch', vi.fn(async () => {
    throw new TypeError('fetch failed')
  }))
  try {
    unreachable = await load('menu-module', false, true)
  } finally {
    vi.unstubAllGlobals()
  }
}, 120_000)
afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('the menu module', () => {
  it('installs core', () => {
    const names = alone.options._installedModules.map((module) => module.meta?.name)
    expect(names).toEqual(expect.arrayContaining(['@druxt/core', '@druxt/menu']))
  })

  it('registers its defaults, the source auto and the query empty, below Drupal and the site', () => {
    for (const nuxt of [withOptions, alone]) {
      expect(druxtDefaults(nuxt).menu).toEqual({ source: 'auto', query: {}, toggleLabel: 'Show %title submenu' })
    }
  })

  it('copies only the site\'s own druxt.menu into the public runtime config', () => {
    expect((withOptions.options.runtimeConfig.public.druxt as Record<string, unknown>).menu).toEqual({ source: 'linkset' })
    expect(alone.options.runtimeConfig.public.druxt as Record<string, unknown>).not.toHaveProperty('menu')
  })

  it('proxies the linkset endpoint when druxt.proxy.api is set, and not otherwise', () => {
    expect(druxtProxyRoutes(withOptions)).toContain('/system/menu/**')
    expect(druxtProxyRoutes(alone).filter((route) => route.includes('/system/menu'))).toEqual([])
  })

  it('proxies the linkset endpoint under each language prefix Drupal serves', () => {
    expect(druxtProxyRoutes(prefixed).filter((route) => route.includes('/system/menu'))).toEqual(['/system/menu/**', '/es/system/menu/**'])
  })

  it('still loads when Drupal cannot be reached, with the unprefixed proxy route alone', () => {
    expect(druxtProxyRoutes(unreachable).filter((route) => route.includes('/system/menu'))).toEqual(['/system/menu/**'])
  })

  // druxt 0.26.0 built with the languages `druxt.prefixes` names when Drupal could not be read, as the client does.
  it('proxies the linkset endpoint under each prefix druxt.prefixes sets when Drupal cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    try {
      const given = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/menu-module'), ready: true, overrides: { _prepare: false, dev: true, druxt: { prefixes: { en: '', es: 'spanish' } } } as Record<string, unknown> })
      loaded.push(given)
      expect(druxtProxyRoutes(given).filter((route) => route.includes('/system/menu'))).toEqual(['/system/menu/**', '/spanish/system/menu/**'])
    } finally {
      vi.unstubAllGlobals()
    }
  }, 120_000)

  it('adds its plugin, and imports useDruxtMenuStore', async () => {
    // addImports() extends the list the hook is called with.
    const imports: Array<{ name: string, from: string }> = []
    await alone.callHook('imports:extend', imports as never)
    expect(imports.find((entry) => entry.name === 'useDruxtMenuStore')?.from).toMatch(/packages\/menu\/(src|dist)\/runtime\/store/)
    expect(alone.options.plugins.map((plugin) => (typeof plugin === 'string' ? plugin : plugin.src)))
      .toContainEqual(expect.stringMatching(/packages\/menu\/(src|dist)\/runtime\/plugins\/menu/))
  })

  it('registers DruxtMenu and DruxtMenuItem globally and sync', async () => {
    const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync' }> = []
    await alone.callHook('components:extend', components as never)
    const mine = components.filter((component) => /packages\/menu\//.test(component.filePath || ''))
    expect(mine.map((component) => [component.pascalName, component.global]).sort()).toEqual([['DruxtMenu', 'sync'], ['DruxtMenuItem', 'sync']])
  })

  it('imports druxtMenuProps and useDruxtMenu', async () => {
    const imports: Array<{ name: string, from: string }> = []
    await alone.callHook('imports:extend', imports as never)
    expect(imports.find((entry) => entry.name === 'druxtMenuProps')?.from).toMatch(/packages\/menu\/(src|dist)\/runtime\/props/)
    expect(imports.find((entry) => entry.name === 'useDruxtMenu')?.from).toMatch(/packages\/menu\/(src|dist)\/runtime\/composables/)
  })
})

// 1.x merged a module's inline options over `druxt.menu`, as `modules: [['druxt-menu', { query }]]`, and took an
// inline `baseUrl` when `druxt` named none.
describe('the menu module\'s inline options', () => {
  it('takes options given inline in the modules list, over those in druxt.menu', async () => {
    const inline = await load('menu-inline')
    // An option given inline alone is read, and the inline source wins over the one `druxt.menu` sets. An option
    // only `druxt.menu` sets is kept.
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).menu).toEqual({ source: 'linkset', toggleLabel: 'Open %title', query: { requiredOnly: true } })
    // The inline `baseUrl` is the site's, as `druxt` names none.
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://drupal.test')
  }, 120_000)

  it('uses an inline baseUrl only when druxt names none', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/menu-inline'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://root.test' } } as Record<string, unknown> })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://root.test')
  }, 120_000)
})

// 1.x chose between its two sources with `druxt.menu.jsonApiMenuItems`: JSON:API Menu Items, or with `false` core's
// menu link content, which has only the links an editor added.
describe('the 1.x option druxt.menu.jsonApiMenuItems', () => {
  it('names the source it chose in 1.x, with a build warning, and leaves a source the site set', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const menuOf = async (menu: Record<string, unknown>) => {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/menu-alone'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', menu } } as Record<string, unknown> })
      loaded.push(nuxt)
      return (nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).menu
    }
    try {
      expect(await menuOf({ jsonApiMenuItems: false })).toEqual({ source: 'menu_link_content' })
      expect(written.filter((line) => line.includes('druxt.menu.jsonApiMenuItems'))).toHaveLength(1)
      expect(written.join('')).toContain('druxt.menu.source: \'menu_link_content\'')
      expect(await menuOf({ jsonApiMenuItems: true, query: { requiredOnly: true } })).toEqual({ source: 'jsonapi_menu_items', query: { requiredOnly: true } })
      expect(written.join('')).toContain('druxt.menu.source: \'jsonapi_menu_items\'')
      // The source a site names stands, and the 1.x option goes with a warning all the same.
      written.length = 0
      expect(await menuOf({ jsonApiMenuItems: false, source: 'linkset' })).toEqual({ source: 'linkset' })
      expect(written.filter((line) => line.includes('druxt.menu.jsonApiMenuItems'))).toHaveLength(1)
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})
