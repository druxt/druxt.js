import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { druxtDefaults } from '../../packages/core/src/kit'
import { decoupledSettingsPath, defaultTheme, DRUXT_SITE_MODULES } from '../../packages/site/src/module'
import { json } from './fake-drupal'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

/** Loads a fixture app. `_prepare` skips the build's reads of Drupal. */
const load = async (app: string): Promise<Nuxt> => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures', app), ready: true, overrides: { _prepare: true } })
  loaded.push(nuxt)
  return nuxt
}

const LAYOUT = 'druxt-site/layouts/default.ts'

let withOptions: Nuxt
let alone: Nuxt
let late: Nuxt
beforeAll(async () => {
  withOptions = await load('site-module')
  alone = await load('site-alone')
  late = await load('site-late')
}, 120_000)
afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('the site module', () => {
  it('installs every Druxt module, core first', () => {
    const names = alone.options._installedModules.map((module) => module.meta?.name)
    expect(names).toEqual(expect.arrayContaining([...DRUXT_SITE_MODULES, '@druxt/site']))
    expect(names.indexOf('@druxt/core')).toBeLessThan(names.indexOf('@druxt/blocks'))
  })

  // Core reads its options when the first module installs it. The site module's default arrives after that, when another
  // module comes first in `modules`.
  it.each([['alone', () => alone], ['after a module that installed core', () => late]])('proxies Drupal\'s files, %s', (_name, nuxt) => {
    const options = nuxt().options as unknown as { _druxtProxy?: string[], runtimeConfig: { public: { druxt: { proxy?: { files?: boolean } } } } }
    expect(options.runtimeConfig.public.druxt.proxy?.files).toBe(true)
    expect(options._druxtProxy).toContain('/sites/default/files/**')
  })

  it('turns the file proxy on, unless the site says otherwise', () => {
    expect((alone.options as unknown as { druxt: { proxy: { files?: boolean } } }).druxt.proxy.files).toBe(true)
    expect((withOptions.options as unknown as { druxt: { proxy: { files?: boolean } } }).druxt.proxy.files).toBe(false)
  })

  it('registers an empty site default, and reads nothing from Drupal in prepare', () => {
    for (const nuxt of [withOptions, alone]) expect(druxtDefaults(nuxt).site).toEqual({})
  })

  it('copies only the site\'s own settings into the public runtime config, never the layout option', () => {
    expect((withOptions.options.runtimeConfig.public.druxt as Record<string, unknown>).site).toEqual({ theme: 'umami', regions: ['header', 'content', 'footer'], regionsHidden: ['footer'] })
    expect(alone.options.runtimeConfig.public.druxt as Record<string, unknown>).not.toHaveProperty('site')
  })

  it('adds the default layout when the site has no layouts directory, and not with layout false', () => {
    expect(alone.options.build.templates.some((template) => template.filename === LAYOUT)).toBe(true)
    expect(withOptions.options.build.templates.some((template) => template.filename === LAYOUT)).toBe(false)
  })

  it('registers DruxtSite globally and sync', async () => {
    const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync' }> = []
    await alone.callHook('components:extend', components as never)
    const mine = components.filter((component) => /packages\/site\//.test(component.filePath || ''))
    expect(mine.map((component) => [component.pascalName, component.global])).toEqual([['DruxtSite', 'sync']])
  })

  it('imports druxtSiteProps and useDruxtSite', async () => {
    const imports: Array<{ name: string, from: string }> = []
    await alone.callHook('imports:extend', imports as never)
    expect(imports.find((entry) => entry.name === 'druxtSiteProps')?.from).toMatch(/packages\/site\/(src|dist)\/runtime\/props/)
    expect(imports.find((entry) => entry.name === 'useDruxtSite')?.from).toMatch(/packages\/site\/(src|dist)\/runtime\/composables/)
  })
})

describe('the decoupled settings resource', () => {
  it('is under the site\'s JSON:API endpoint', () => {
    expect(decoupledSettingsPath()).toBe('/jsonapi/decoupled/settings')
    expect(decoupledSettingsPath('/api/')).toBe('/api/decoupled/settings')
  })
})

describe('the default theme', () => {
  it('is the first of druxt.blocks.themes with placements, else the first theme with placements', () => {
    expect(defaultTheme(['olivero', 'umami'])).toBe('olivero')
    expect(defaultTheme(['olivero', 'umami'], ['umami', 'olivero'])).toBe('umami')
    expect(defaultTheme(['olivero', 'umami'], ['stark'])).toBe('olivero')
    expect(defaultTheme([])).toBeUndefined()
  })
})

describe('the default theme, read at build', () => {
  /**
   * Builds the site module alone against a Drupal that places a block in each theme given.
   *
   * Each build has its own address, because the build's client is shared for an address.
   */
  const build = async (name: string, themes: string[]): Promise<{ theme?: string }> => {
    const baseUrl = `https://${name}.test`
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(input).pathname
      if (path === '/jsonapi') return json({ data: [], links: { self: { href: `${baseUrl}/jsonapi` }, 'block--block': { href: `${baseUrl}/jsonapi/block/block` } } }, 200, { 'content-language': 'en' })
      if (path === '/jsonapi/block/block') {
        return json({ data: themes.map((theme) => ({ type: 'block--block', id: `${theme}-content`, attributes: { drupal_internal__id: `${theme}_content`, theme } })), links: {} })
      }
      return json({}, 404)
    }))

    // The build's log is kept off the test's output.
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/site-alone'), ready: true, overrides: { _prepare: false, druxt: { baseUrl } } as Record<string, unknown> })
      loaded.push(nuxt)
      return druxtDefaults(nuxt).site as { theme?: string }
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
      vi.unstubAllGlobals()
    }
  }

  // A new install of Drupal places blocks in core's admin themes, and `default_admin` sorts before most site themes.
  it('is the site\'s own theme on a Drupal that places blocks in core\'s admin themes too', async () => {
    expect((await build('core-admin-themes', ['claro', 'default_admin', 'umami'])).theme).toBe('umami')
  }, 120_000)
})

// 1.x merged a module's inline options over `druxt.site`, as `modules: [['druxt-site', { layout: false }]]`, and took
// an inline `baseUrl` when `druxt` named none.
describe('the site module\'s inline options', () => {
  it('takes options given inline in the modules list, over those in druxt.site', async () => {
    const inline = await load('site-inline')
    // The inline theme wins over the one `druxt.site` sets, `regionsHidden` given inline alone is read, and the
    // regions only `druxt.site` sets are kept.
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).site).toEqual({ theme: 'olivero', regions: ['header', 'content', 'footer'], regionsHidden: ['footer'] })
    // `layout: false`, given inline alone, adds no layout.
    expect(inline.options.build.templates.some((template) => template.filename === LAYOUT)).toBe(false)
    // The inline `baseUrl` is the site's, as `druxt` names none.
    expect((inline.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://drupal.test')
  }, 120_000)

  it('uses an inline baseUrl only when druxt names none', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/site-inline'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://root.test' } } as Record<string, unknown> })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).baseUrl).toBe('https://root.test')
    expect(((nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>).site as { theme?: string }).theme).toBe('olivero')
  }, 120_000)
})
