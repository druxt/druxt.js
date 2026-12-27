import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

const load = async (app: string): Promise<Nuxt> => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures', app), ready: true, overrides: { _prepare: true } })
  loaded.push(nuxt)
  return nuxt
}

/** The pages the module adds to Nuxt's list. */
const pagesOf = async (nuxt: Nuxt): Promise<NuxtPage[]> => {
  const pages: NuxtPage[] = []
  await nuxt.callHook('pages:extend', pages)
  return pages.filter((page) => page.name?.startsWith('druxt-view-'))
}

let withPages: Nuxt
let alone: Nuxt
let inline: Nuxt
let inlineAndRoot: Nuxt
beforeAll(async () => {
  withPages = await load('views-module')
  alone = await load('views-alone')
  inline = await load('views-inline')
  inlineAndRoot = await load('views-inline-root')
}, 120_000)
afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('@druxt/views module', () => {
  it('routes each pattern of druxt.views.pages to the view page, with the page in the route meta', async () => {
    const pages = await pagesOf(withPages)
    expect(pages.map((page) => page.path)).toEqual(['/recipes/:tag?', '/articles'])
    expect(pages[0]!.file).toMatch(/packages\/views\/(src|dist)\/runtime\/pages\/DruxtViewPage/)
    expect(pages[0]!.meta).toEqual({ druxtView: { viewId: 'recipes', displayId: 'page_1', arguments: ['tag'] } })
    expect(pages[1]!.meta).toEqual({ druxtView: { viewId: 'articles', query: false } })
    expect(withPages.options.pages).toBeTruthy()
  })

  // druxt 0.26.0 built with the languages `druxt.prefixes` names when Drupal could not be read, as the client does.
  it('routes the pages under each prefix druxt.prefixes sets when Drupal cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    try {
      const given = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/views-module'), ready: true, overrides: { _prepare: false, dev: true, druxt: { prefixes: { en: '', es: 'spanish' } } } as Record<string, unknown> })
      loaded.push(given)
      expect((await pagesOf(given)).map((page) => [page.name, page.path])).toEqual([
        ['druxt-view-0__es', '/spanish/recipes/:tag?'],
        ['druxt-view-0', '/recipes/:tag?'],
        ['druxt-view-1__es', '/spanish/articles'],
        ['druxt-view-1', '/articles'],
      ])
    } finally {
      vi.unstubAllGlobals()
    }
  }, 120_000)

  it('adds no route with no pages', async () => {
    expect(await pagesOf(alone)).toEqual([])
  })

  // As 1.x registered them: a view on a page is the component itself, not an async wrapper that loads it.
  it('registers DruxtView and DruxtRouterView globally and sync, and the default controls by name', async () => {
    const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync', priority?: number }> = []
    await alone.callHook('components:extend', components as never)
    const mine = components.filter((component) => /packages\/views\//.test(component.filePath || ''))
    expect(mine.map((component) => [component.pascalName, component.global || false]).sort()).toEqual([
      ['DruxtRouterView', 'sync'],
      ['DruxtView', 'sync'],
      ['DruxtViewFilters', false],
      ['DruxtViewPager', false],
      ['DruxtViewSorts', false],
    ])
    // A site's own DruxtRouterView component replaces the module's.
    expect(mine.find((component) => component.pascalName === 'DruxtRouterView')?.priority).toBe(-1)
  })

  // 1.x took its options where the module is listed too: `modules: [['druxt-views', { route: false }]]`.
  describe('options given where the module is listed', () => {
    const views = (nuxt: Nuxt) => (nuxt.options.runtimeConfig.public.druxt as { views?: Record<string, unknown> }).views
    const baseUrl = (nuxt: Nuxt) => (nuxt.options as unknown as { druxt: { baseUrl?: string } }).druxt.baseUrl

    it('are the site\'s druxt.views options, and their baseUrl the site\'s when it sets none', () => {
      expect(views(inline)).toEqual({ route: false, query: { include: ['field_tags'] } })
      expect(baseUrl(inline)).toBe('https://inline.test')
    })

    it('take precedence over druxt.views, key by key, and leave a baseUrl the site sets', async () => {
      // As 1.x merged them: a key given with the module replaces the one of `druxt.views`, whole.
      expect(views(inlineAndRoot)).toEqual({ route: false, query: { include: ['field_tags'] }, pages: { '/articles': { viewId: 'articles' } } })
      expect(baseUrl(inlineAndRoot)).toBe('https://drupal.test')
      expect((await pagesOf(inlineAndRoot)).map((page) => page.path)).toEqual(['/articles'])
    })
  })
})
