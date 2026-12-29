import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { catchAllPages, catchAllPrefix, dropSitePages, routerPages } from '../../packages/router/src/utils/pages'
import { druxtDefaults, druxtPrefixPaths, druxtProxyRoutes } from '../../packages/core/src/kit'
import { index, json } from './fake-drupal'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

describe('catchAllPrefix', () => {
  it('gives the path a catch-all page owns, empty at the root, and nothing for another page', () => {
    expect(catchAllPrefix('/:slug(.*)*')).toBe('')
    expect(catchAllPrefix('/:pathMatch(.*)*')).toBe('')
    expect(catchAllPrefix('/writing/:slug(.*)*')).toBe('/writing')
    expect(catchAllPrefix('/docs/guides/:path(.*)')).toBe('/docs/guides')
    expect(catchAllPrefix('/about')).toBeUndefined()
    expect(catchAllPrefix('/blog/:slug')).toBeUndefined()
    expect(catchAllPrefix('/:lang/:slug(.*)*')).toBeUndefined()
  })
})

describe('catchAllPages', () => {
  it('finds catch-all pages at the top and among the children of others, by their full paths', () => {
    const pages: NuxtPage[] = [
      { path: '/about', file: 'about.vue', children: [{ path: '', file: 'about/index.vue' }, { path: 'team', file: 'about/team.vue' }] },
      { path: '/writing', file: 'writing.vue', children: [{ path: ':slug(.*)*', file: 'writing/[...slug].vue' }] },
      { path: '/docs', children: [{ path: 'guides', children: [{ path: ':path(.*)', file: 'guides.vue' }] }, { path: '/notes/:note(.*)*', file: 'notes.vue' }] },
      { path: '/', file: 'index.vue', children: [{ path: ':any(.*)*', file: 'any.vue' }] },
      // A page that is a catch-all itself is named once, whatever its children.
      { path: '/shop/:item(.*)*', file: 'shop.vue', children: [{ path: '', file: 'shop/index.vue' }] },
    ]
    expect(catchAllPages(pages).map(({ page, owned }) => [page.file, owned])).toEqual([
      ['writing/[...slug].vue', '/writing'],
      ['guides.vue', '/docs/guides'],
      ['notes.vue', '/notes'],
      ['any.vue', ''],
      ['shop.vue', '/shop'],
    ])
  })
})

describe('the catch-all page warning', () => {
  it('warns once for a catch-all page, at the top or nested in another page', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => (new URL(input).pathname === '/jsonapi' ? json({ links: { self: { href: 'https://nested.test/jsonapi' } } }, 200, { 'content-language': 'en' }) : json({}, 404))))
    const warned: string[] = []
    const { consola } = await import('consola')
    consola.mockTypes((type) => (type === 'warn' ? (...args: unknown[]) => { warned.push(args.join(' ')) } : () => {}) as never)
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/prebundle/router'), ready: true, overrides: { druxt: { baseUrl: 'https://nested.test', router: { wildcard: true } } } as Record<string, unknown> })
    try {
      const top: NuxtPage[] = [{ path: '/writing/:slug(.*)*', file: '/s/pages/writing/[...slug].vue' }]
      const nested: NuxtPage[] = [{ path: '/writing', file: '/s/pages/writing.vue', children: [{ path: ':slug(.*)*', file: '/s/pages/writing/[...slug].vue' }] }]
      await nuxt.callHook('pages:extend', top)
      expect(warned.filter((line) => line.includes('takes every path under /writing'))).toHaveLength(1)
      await nuxt.callHook('pages:extend', nested)
      expect(warned.filter((line) => line.includes('takes every path under /writing'))).toHaveLength(2)
    } finally {
      await nuxt.close()
      consola.mockTypes()
    }
  }, 120_000)
})

describe('dropSitePages', () => {
  it('drops the pages of the site\'s pages directories, and keeps those a module registered', () => {
    const pages = [
      { path: '/callback', file: '/app/node_modules/@druxt/core/dist/runtime/pages/DruxtAuthCallback.vue' },
      { path: '/', file: '/app/pages/index.vue' },
      { path: '/about', file: '/app/pages/about.vue', children: [{ path: 'team', file: '/app/pages/about/team.vue' }] },
      { path: '/layer', file: '/layer/pages/layer.vue' },
      { path: '/pages-of-a-module', file: '/app/pages-module/page.vue' },
      { path: '/no-file' },
    ]
    dropSitePages(pages, ['/app/pages', '/layer/pages/'])
    expect(pages.map((page) => page.path)).toEqual(['/callback', '/pages-of-a-module', '/no-file'])
  })

  // A module can nest a page of the site in a page of its own, as one that adds a shell around them does.
  it('drops the site\'s pages nested in a page that stays, at any depth, and keeps that page\'s others', () => {
    const pages: NuxtPage[] = [
      { path: '/', file: '/module/Shell.vue', children: [
        { path: 'about', file: '/app/pages/about.vue' },
        { path: 'help', file: '/module/Help.vue' },
        { path: 'account', children: [{ path: 'orders', file: '/layer/pages/orders.vue' }, { path: 'login', file: '/module/Login.vue' }] },
      ] },
    ]
    dropSitePages(pages, ['/app/pages', '/layer/pages/'])
    expect(pages).toEqual([
      { path: '/', file: '/module/Shell.vue', children: [
        { path: 'help', file: '/module/Help.vue' },
        { path: 'account', children: [{ path: 'login', file: '/module/Login.vue' }] },
      ] },
    ])
  })
})

describe('routerPages', () => {
  const meta = { middleware: ['druxt-router'] }
  // The route Vue Router picks for a path, as `[name, langcode]`.
  const matcher = (languages: { langcode: string, prefix: string }[]) => {
    const pages = routerPages(languages, '/page.vue', meta)
    const router = createRouter({ history: createMemoryHistory(), routes: pages.map(({ name, path, alias, meta }) => ({ name, path, ...(alias ? { alias } : {}), meta, component: {} })) })
    return { pages, routeFor: (path: string) => { const route = router.resolve(path); return [route.name, route.meta.langcode] } }
  }

  it('builds a route for each language under a prefix, then the wildcard', () => {
    const { pages } = matcher([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }])
    expect(pages).toEqual([
      { name: 'druxt-router__es', path: '/spanish/:pathMatch(.*)*', file: '/page.vue', meta: { ...meta, langcode: 'es' } },
      { name: 'druxt-router', path: '/:pathMatch(.*)*', file: '/page.vue', meta },
    ])
  })

  // A language's route takes its front page and every path below it. The prefix is a whole segment.
  it('gives a path under a language\'s prefix that language\'s route', () => {
    const { routeFor } = matcher([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }])
    expect(routeFor('/spanish')).toEqual(['druxt-router__es', 'es'])
    expect(routeFor('/spanish/')).toEqual(['druxt-router__es', 'es'])
    expect(routeFor('/spanish/recetas/borscht')).toEqual(['druxt-router__es', 'es'])
    expect(routeFor('/spanish-food')).toEqual(['druxt-router', undefined])
    expect(routeFor('/')).toEqual(['druxt-router', undefined])
    expect(routeFor('/recipes/borscht')).toEqual(['druxt-router', undefined])
  })

  // Vue Router builds a path again from a route's name and params, as a change to the query alone does. A parameter
  // that does not repeat would write each slash of the path as `%2F`.
  it('keeps the slashes of a path built again from its route\'s name and params', () => {
    const pages = routerPages([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }], '/page.vue', meta)
    const router = createRouter({ history: createMemoryHistory(), routes: pages.map(({ name, path, meta }) => ({ name, path, meta, component: {} })) })
    for (const path of ['/spanish', '/spanish/article', '/spanish/recipes/a-recipe', '/recipes/a-recipe']) {
      const { name, params } = router.resolve(path)
      expect(router.resolve({ name: name!, params, query: { page: '2' } }).fullPath).toBe(`${path}?page=2`)
    }
  })

  // 1.x's wildcard gave the path as one string. Vue Router gives a parameter that repeats as an array.
  it('gives the path below a route as an array of its segments, in params.pathMatch', () => {
    const pages = routerPages([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }], '/page.vue', meta)
    const router = createRouter({ history: createMemoryHistory(), routes: pages.map(({ name, path, meta }) => ({ name, path, meta, component: {} })) })
    expect(router.resolve('/recipes/a-recipe').params.pathMatch).toEqual(['recipes', 'a-recipe'])
    expect(router.resolve('/spanish/recetas/una-receta').params.pathMatch).toEqual(['recetas', 'una-receta'])
    expect(router.resolve('/recipes/a-recipe').path).toBe('/recipes/a-recipe')
  })

  // A browser percent-encodes a prefix outside ASCII, and Vue Router matches a path as it is written. 0.x gave such
  // a prefix its other spellings as aliases (#1054).
  it('matches a prefix outside ASCII as written and as the browser sends it', () => {
    const { routeFor } = matcher([{ langcode: 'en', prefix: '' }, { langcode: 'fr', prefix: 'français' }])
    expect(routeFor('/français')).toEqual(['druxt-router__fr', 'fr'])
    expect(routeFor('/fran%C3%A7ais')).toEqual(['druxt-router__fr', 'fr'])
    expect(routeFor('/français/article')).toEqual(['druxt-router__fr', 'fr'])
    expect(routeFor('/fran%C3%A7ais/article')).toEqual(['druxt-router__fr', 'fr'])
    expect(routeFor('/fran%C3%A7ais-food')).toEqual(['druxt-router', undefined])
  })

  it('matches a prefix Drupal wrote partly percent-encoded, in each spelling', () => {
    const { routeFor } = matcher([{ langcode: 'fr', prefix: 'français-%C3%A9' }])
    for (const path of ['/français-%C3%A9', '/français-é', '/fran%C3%A7ais-%C3%A9', '/fran%C3%A7ais-%C3%A9/article']) {
      expect(routeFor(path)).toEqual(['druxt-router__fr', 'fr'])
    }
  })

  // The client writes a prefix as one path segment, so `a#b` is `a%23b` in a URL, and `fr:ca` is `fr%3Aca`.
  it('matches a prefix with a character a URL reserves as the path segment a URL writes', () => {
    const { routeFor } = matcher([{ langcode: 'en', prefix: '' }, { langcode: 'de', prefix: 'a#b' }, { langcode: 'fr', prefix: 'fr:ca' }])
    for (const path of ['/a%23b', '/a%23b/article']) expect(routeFor(path), path).toEqual(['druxt-router__de', 'de'])
    for (const path of ['/fr:ca/article', '/fr%3Aca/article']) expect(routeFor(path), path).toEqual(['druxt-router__fr', 'fr'])
  })

  // A module can ask for the path of the language Drupal serves with no prefix.
  it('leaves a path as it is for a language with no prefix', () => {
    expect(druxtPrefixPaths('', '/recipes')).toEqual({ path: '/recipes' })
  })

  // Vue Router builds the path again from the route's name and params for a navigation that gives either, as a
  // change to the query can be: a view writes its page and filters to the URL that way. The path has to survive it,
  // or the page leaves its language.
  it('keeps a path under a language\'s prefix when the query changes', async () => {
    const pages = routerPages([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }], '/page.vue', meta)
    const router = createRouter({ history: createMemoryHistory(), routes: pages.map(({ name, path, alias, meta }) => ({ name, path, ...(alias ? { alias } : {}), meta, component: {} })) })
    for (const path of ['/spanish', '/spanish/article', '/spanish/recipes/a-recipe', '/recipes/a-recipe']) {
      await router.push(path)
      const current = router.currentRoute.value
      expect(router.resolve({ query: { page: '2' } }).fullPath, path).toBe(`${path}?page=2`)
      expect(router.resolve({ params: {}, query: { page: '2' } }).fullPath, path).toBe(`${path}?page=2`)
      expect(router.resolve({ name: current.name, params: current.params, query: { page: '2' } }).fullPath, path).toBe(`${path}?page=2`)
    }
  })

  // A prefix outside ASCII has a route in each of its spellings. A change to the query keeps the page on its
  // language's route, whichever spelling the browser's URL has.
  it('keeps a path under a prefix outside ASCII on its language\'s route when the query changes', async () => {
    const pages = routerPages([{ langcode: 'en', prefix: '' }, { langcode: 'fr', prefix: 'français' }], '/page.vue', meta)
    const router = createRouter({ history: createMemoryHistory(), routes: pages.map(({ name, path, alias, meta }) => ({ name, path, ...(alias ? { alias } : {}), meta, component: {} })) })
    for (const path of ['/fran%C3%A7ais', '/fran%C3%A7ais/articles/un-article', '/français/articles/un-article']) {
      await router.push(path)
      const current = router.currentRoute.value
      for (const next of [router.resolve({ query: { page: '2' } }), router.resolve({ name: current.name, params: current.params, query: { page: '2' } })]) {
        expect([next.name, next.meta.langcode, next.query], path).toEqual(['druxt-router__fr', 'fr', { page: '2' }])
        // The path is the same page, in one spelling or the other.
        expect(decodeURI(next.path), path).toBe(decodeURI(path))
      }
    }
  })

  // A prefix is matched as the text it is, so a character Vue Router reads as syntax is escaped.
  it('reads a prefix as text, never as route syntax', () => {
    const { routeFor } = matcher([{ langcode: 'fr', prefix: 'fr:ca' }, { langcode: 'de', prefix: 'de(x)' }])
    expect(routeFor('/fr:ca/article')).toEqual(['druxt-router__fr', 'fr'])
    expect(routeFor('/frank/article')).toEqual(['druxt-router', undefined])
    expect(routeFor('/de(x)/article')).toEqual(['druxt-router__de', 'de'])
    expect(routeFor('/dex/article')).toEqual(['druxt-router', undefined])
  })

  it('reads a prefix with a percent-encoded colon, or brackets and a plus, as text too', () => {
    const { routeFor } = matcher([{ langcode: 'en', prefix: '' }, { langcode: 'fr', prefix: 'fr%3Aca' }, { langcode: 'de', prefix: 'd(e)+' }])
    for (const path of ['/fr:ca', '/fr:ca/article', '/fr%3Aca/article']) expect(routeFor(path), path).toEqual(['druxt-router__fr', 'fr'])
    for (const path of ['/d(e)+', '/d(e)+/article']) expect(routeFor(path), path).toEqual(['druxt-router__de', 'de'])
    for (const path of ['/frank', '/frank/article', '/de/article', '/dee/article']) expect(routeFor(path), path).toEqual(['druxt-router', undefined])
  })
})

describe('the router module, when the site\'s languages cannot be read', () => {
  const loaded: Nuxt[] = []
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  afterAll(async () => {
    for (const nuxt of loaded) await nuxt.close()
  })

  // Drupal lists its languages to a visitor, and refuses the build's credentials, so the build cannot read them.
  const refusing = () => {
    vi.stubEnv('DRUXT_BUILD_CLIENT_ID', 'build')
    vi.stubEnv('DRUXT_BUILD_CLIENT_SECRET', 'wrong-secret')
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/vnd.api+json', 'content-language': 'en' } })
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname
      if (path === '/oauth/token') return reply({ error: 'invalid_client', message: 'Client authentication failed' }, 401)
      if (path === '/jsonapi') {
        return reply({ links: { 'self': { href: 'https://drupal.test/jsonapi' }, 'configurable_language--configurable_language': { href: 'https://drupal.test/jsonapi/configurable_language/configurable_language' } } })
      }
      return reply({}, 404)
    }))
  }
  // The router alone, with its wildcard routes on, which read the languages.
  const load = (dev: boolean) => loadNuxt({
    cwd: join(root, 'test/unit/fixtures/prebundle/router'),
    ready: true,
    dev,
    overrides: { druxt: { baseUrl: 'https://drupal.test', router: { wildcard: true } } } as Record<string, unknown>,
  })

  it('warns once in development and builds the wildcard route alone, so the site starts while Drupal is away', async () => {
    refusing()
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await load(true)
      loaded.push(nuxt)
      const pages: NuxtPage[] = []
      await nuxt.callHook('pages:extend', pages)
      // The module's own routes: the wildcard, and none under a language's prefix.
      expect(pages.map((page) => page.name).filter((name) => name?.startsWith('druxt-router'))).toEqual(['druxt-router'])
      const warnings = written.filter((line) => line.includes('no language-prefixed routes'))
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('https://drupal.test')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  it('stops a production build Drupal refused, with core\'s own error', async () => {
    refusing()
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const build = load(false)
      build.then((nuxt) => loaded.push(nuxt), () => {})
      await expect(build).rejects.toThrow(/DRUXT_E01008/)
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  // A build with no way to Drupal is no mistake in the site: core warns and goes on, and so does the router.
  it('builds in production with the wildcard route alone when Drupal gives no answer', async () => {
    vi.stubEnv('DRUXT_BUILD_CLIENT_ID', 'build')
    vi.stubEnv('DRUXT_BUILD_CLIENT_SECRET', 'secret')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const nuxt = await load(false)
      loaded.push(nuxt)
      const pages: NuxtPage[] = []
      await nuxt.callHook('pages:extend', pages)
      expect(pages.map((page) => page.name).filter((name) => name?.startsWith('druxt-router'))).toEqual(['druxt-router'])
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

describe('the router module\'s proxy routes', () => {
  const loaded: Nuxt[] = []
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  afterAll(async () => {
    for (const nuxt of loaded) await nuxt.close()
  })

  const languages = 'configurable_language--configurable_language'
  const load = async (api: boolean, wildcard = true) => {
    // A Drupal with English unprefixed and Spanish under `/es`, as core's language read finds them.
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(input).pathname
      if (path === '/jsonapi') return json(index('', [languages]), 200, { 'content-language': 'en' })
      if (path === '/jsonapi/configurable_language/configurable_language') {
        return json({ data: ['en', 'es'].map((id) => ({ type: languages, id, attributes: { drupal_internal__id: id } })), links: {} })
      }
      if (path === '/es/jsonapi') return json({ links: { self: { href: 'https://drupal.test/es/jsonapi' } } }, 200, { 'content-language': 'es' })
      return json({}, 404)
    }))
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/prebundle/router'),
      ready: true,
      overrides: { druxt: { baseUrl: 'https://drupal.test', proxy: { api }, router: { wildcard } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    return nuxt
  }
  const lookups = (nuxt: Nuxt) => druxtProxyRoutes(nuxt).filter((route) => route.includes('translate-path'))

  // The browser asks for a path under a language's prefix at that prefix, so the proxy has to answer there too.
  it('proxies translate-path unprefixed and under each language prefix Drupal serves', async () => {
    expect(lookups(await load(true))).toEqual(['/router/translate-path', '/es/router/translate-path'])
  }, 120_000)

  it('proxies nothing when druxt.proxy.api is off', async () => {
    expect(lookups(await load(false))).toEqual([])
  }, 120_000)

  // A site that renders its own pages still asks for a path under a prefix, and still needs its front page's home path.
  it('reads the languages without the wildcard route, for the proxy and the home path, and adds no page', async () => {
    const nuxt = await load(true, false)
    expect(lookups(nuxt)).toEqual(['/router/translate-path', '/es/router/translate-path'])
    const template = nuxt.options.build.templates.find(({ filename }) => filename === 'druxt/router-prefixes.mjs')
    expect(await template!.getContents!({ nuxt, app: {} as never, options: {} })).toBe('export default {"en":"","es":"es"}\n')
    const pages: NuxtPage[] = []
    await nuxt.callHook('pages:extend', pages)
    expect(pages.map((page) => page.name).filter((name) => name?.startsWith('druxt-router'))).toEqual([])
  }, 120_000)
})

// 0.26.0's router read the same languages as the core module: Drupal's, with the `prefixes` option over them, and the
// option's alone when Drupal did not answer. The client has that map, so the routes and the lookup's proxy need it.
describe('the router module, with druxt.prefixes', () => {
  const loaded: Nuxt[] = []
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  afterAll(async () => {
    for (const nuxt of loaded) await nuxt.close()
  })

  const type = 'configurable_language--configurable_language'
  /** A Drupal that serves these languages under their prefixes, the first one the default. `publish` has it publish them. */
  const stubDrupal = (baseUrl: string, served: Record<string, string>, publish = false) => {
    const langcodes = Object.keys(served)
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = decodeURI(new URL(input).pathname)
      if (path === '/jsonapi') return json({ links: { self: { href: `${baseUrl}/jsonapi` }, [type]: { href: `${baseUrl}/jsonapi/configurable_language/configurable_language` } } }, 200, { 'content-language': langcodes[0]! })
      if (path === '/jsonapi/configurable_language/configurable_language') return json({ data: langcodes.map((id) => ({ type, id, attributes: { drupal_internal__id: id } })), links: {} })
      if (publish && path === '/jsonapi/decoupled/settings') return json({ data: { attributes: { settings: { 'language.negotiation': { url: { prefixes: served } } } } } })
      const langcode = langcodes.find((id) => served[id] && path === `/${served[id]}/jsonapi`)
      return langcode ? json({ links: { self: { href: `${baseUrl}${path}` } } }, 200, { 'content-language': langcode }) : json({}, 404)
    }))
  }
  const load = async (druxt: Record<string, unknown>) => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/prebundle/router'),
      ready: true,
      overrides: { druxt: { router: { wildcard: true }, ...druxt } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    return nuxt
  }
  const routes = async (nuxt: Nuxt) => {
    const pages: NuxtPage[] = []
    await nuxt.callHook('pages:extend', pages)
    return pages.filter((page) => page.name?.startsWith('druxt-router')).map((page) => [page.name, page.path])
  }
  const prefixes = async (nuxt: Nuxt) => {
    const template = nuxt.options.build.templates.find(({ filename }) => filename === 'druxt/router-prefixes.mjs')
    return template!.getContents!({ nuxt, app: {} as never, options: {} })
  }
  const lookups = (nuxt: Nuxt) => druxtProxyRoutes(nuxt).filter((route) => route.includes('translate-path'))

  it('builds a language\'s route under the prefix the option gives, and the others under the prefixes read from Drupal', async () => {
    stubDrupal('https://partly-given.test', { en: '', es: 'es', fr: 'fr' })
    const nuxt = await load({ baseUrl: 'https://partly-given.test', prefixes: { es: 'spanish' } })
    expect(await routes(nuxt)).toEqual([
      ['druxt-router__es', '/spanish/:pathMatch(.*)*'],
      ['druxt-router__fr', '/fr/:pathMatch(.*)*'],
      ['druxt-router', '/:pathMatch(.*)*'],
    ])
  }, 120_000)

  it('builds the routes, the lookup\'s proxy and the home paths from the option alone when Drupal does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const nuxt = await load({ baseUrl: 'https://away-given.test', prefixes: { en: '', es: 'spanish' }, proxy: { api: true } })
      expect(await routes(nuxt)).toEqual([['druxt-router__es', '/spanish/:pathMatch(.*)*'], ['druxt-router', '/:pathMatch(.*)*']])
      expect(lookups(nuxt)).toEqual(['/router/translate-path', '/spanish/router/translate-path'])
      expect(await prefixes(nuxt)).toBe('export default {"en":"","es":"spanish"}\n')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  // With no map, a route's langcode stands for its prefix. An empty map would say the site has one language.
  it('leaves the home paths to the langcodes when Drupal does not answer and the option names no language', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const nuxt = await load({ baseUrl: 'https://away-bare.test' })
      expect(await prefixes(nuxt)).toBe('export default undefined\n')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  it('proxies the lookup under a prefix outside ASCII as written and as a request writes it', async () => {
    stubDrupal('https://outside-ascii-router.test', { en: '', fr: 'français' }, true)
    const nuxt = await load({ baseUrl: 'https://outside-ascii-router.test', proxy: { api: true } })
    expect(lookups(nuxt)).toEqual(['/router/translate-path', '/français/router/translate-path', '/fran%C3%A7ais/router/translate-path'])
  }, 120_000)
})

describe('the router module, without the site\'s own pages', () => {
  // Core leaves its callback out for a site's page at that path, and `router.pages: false` then drops that page.
  it('keeps a callback page for sign-in when the page it drops was at that path', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/prebundle/router'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', scope: 'editor' }, router: { wildcard: true, pages: false } } } as Record<string, unknown>,
    })
    try {
      const pages: NuxtPage[] = ['callback', 'about'].map((name) => ({ name, path: `/${name}`, file: join(nuxt.options.srcDir, 'pages', `${name}.vue`) }))
      await nuxt.callHook('pages:extend', pages)
      expect(pages.map((page) => page.name)).toEqual(['druxt-auth-login', 'druxt-auth-callback', 'druxt-router'])
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})

describe('the router module, with its wildcard off', () => {
  // 1.x read `router.pages` only when it added its wildcard route.
  it('keeps the site\'s pages with `pages` off too, as 1.x did', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/prebundle/router'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', router: { wildcard: false, pages: false } } } as Record<string, unknown>,
    })
    try {
      const pages: NuxtPage[] = [{ name: 'about', path: '/about', file: join(nuxt.options.srcDir, 'pages', 'about.vue') }]
      await nuxt.callHook('pages:extend', pages)
      expect(pages.map((page) => page.name)).toEqual(['about'])
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})

describe('the router module\'s pages default', () => {
  // Each app sets no `router.pages` of its own, and has the wildcard route on.
  const load = (app: string, config: Record<string, unknown> = {}) => loadNuxt({
    cwd: join(root, 'test/unit/fixtures', app),
    ready: true,
    overrides: { ...config, _prepare: true, druxt: { baseUrl: 'https://drupal.test', router: { wildcard: true } } } as Record<string, unknown>,
  })
  // The routes left of a page of the site's own, once the module has extended the pages.
  const routes = async (nuxt: Nuxt) => {
    const pages: NuxtPage[] = [{ name: 'about-us', path: '/about-us', file: join(nuxt.options.srcDir, nuxt.options.dir.pages, 'about-us.vue') }]
    await nuxt.callHook('pages:extend', pages)
    return pages.map((page) => page.name)
  }

  // 1.x set `router.pages` from whether the site had a pages directory, and so does a site that sets nothing.
  it('keeps the site\'s pages when it has a pages directory, and drops them when it has none', async () => {
    const withPages = await load('router-pages')
    const without = await load('prebundle/router')
    try {
      expect(druxtDefaults(withPages).router).toEqual({ pages: true, wildcard: true })
      expect(await routes(withPages)).toEqual(['about-us', 'druxt-router'])
      expect(druxtDefaults(without).router).toEqual({ pages: false, wildcard: true })
      expect(await routes(without)).toEqual(['druxt-router'])
    } finally {
      await withPages.close()
      await without.close()
    }
  }, 120_000)

  // Nuxt registers the pages of each layer the site extends.
  it('keeps the pages of a layer when the site itself has no pages directory', async () => {
    const layer = join(root, 'test/unit/fixtures/router-pages')
    const nuxt = await load('prebundle/router', { extends: [layer] })
    try {
      expect(existsSync(join(nuxt.options.srcDir, nuxt.options.dir.pages))).toBe(false)
      expect(druxtDefaults(nuxt).router).toEqual({ pages: true, wildcard: true })
      const pages: NuxtPage[] = [{ name: 'of-the-layer', path: '/of-the-layer', file: join(layer, 'pages', 'of-the-layer.vue') }]
      await nuxt.callHook('pages:extend', pages)
      expect(pages.map((page) => page.name)).toEqual(['of-the-layer', 'druxt-router'])
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})

// A module that rewrites the pages it receives, such as an i18n module that adds a language prefix to each, works on
// Druxt's routes or not by its place in the site's `modules`.
describe('the router module\'s routes, beside a module that rewrites the pages', () => {
  it('are added after a module listed before it has its pages, and are given to one listed after it', async () => {
    const received: Record<string, (string | undefined)[]> = {}
    const other = (name: string) => (_options: unknown, nuxt: Nuxt) => {
      nuxt.hook('pages:extend', (pages) => { received[name] = pages.map((page) => page.name) })
    }
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/module-order'),
      ready: true,
      overrides: { _prepare: true, modules: [other('before'), '@druxt/router', other('after')], druxt: { baseUrl: 'https://drupal.test', router: { wildcard: true, pages: true } } } as Record<string, unknown>,
    })
    try {
      await nuxt.callHook('pages:extend', [{ name: 'about', path: '/about', file: '/s/pages/about.vue' }])
      expect(received.before).toContain('about')
      expect(received.before).not.toContain('druxt-router')
      expect(received.after).toEqual(expect.arrayContaining(['about', 'druxt-router']))
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})

describe('the router module\'s component', () => {
  // DruxtRouter renders on every routed page, so it is registered sync, as core registers its own components.
  it('registers DruxtRouter globally and sync', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/prebundle/router'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test' } } as Record<string, unknown>,
    })
    try {
      const components: Array<{ pascalName: string, filePath?: string, global?: boolean | 'sync' }> = []
      await nuxt.callHook('components:extend', components as never)
      const mine = components.filter((component) => /packages\/router\//.test(component.filePath || ''))
      expect(mine.map((component) => [component.pascalName, component.global])).toEqual([['DruxtRouter', 'sync']])
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})

// 1.x's core module wrote its options back to the root block, which every other module reads.
describe('the router module, after core with options in its modules entry', () => {
  it('reads the base URL and the prefixes given to core', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-inline-router'), ready: true, overrides: { _prepare: true } as Record<string, unknown> })
    try {
      expect((nuxt.options as unknown as { druxt: Record<string, unknown> }).druxt).toMatchObject({ baseUrl: 'https://inline.test', prefixes: { en: '', es: 'spanish' } })
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})

describe('the router module, with options in its modules entry', () => {
  // The fixture's entry is `['@druxt/router', { baseUrl: 'https://entry.test', wildcard: false, middleware: false }]`.
  const load = (druxt?: Record<string, unknown>) => loadNuxt({
    cwd: join(root, 'test/unit/fixtures/router-inline'),
    ready: true,
    overrides: { _prepare: true, ...(druxt ? { druxt } : {}) } as Record<string, unknown>,
  })
  const routes = async (nuxt: Nuxt) => {
    const pages: NuxtPage[] = []
    await nuxt.callHook('pages:extend', pages)
    return pages.map((page) => page.name).filter((name) => name?.startsWith('druxt-router'))
  }
  const druxt = (nuxt: Nuxt) => (nuxt.options as unknown as { druxt: { baseUrl?: string } }).druxt
  const runtime = (nuxt: Nuxt) => (nuxt.options.runtimeConfig.public.druxt as { router?: unknown }).router

  // 1.x read the options a site gave the module in its `modules` entry.
  it('reads an option set there alone, for the build and the runtime', async () => {
    const nuxt = await load()
    try {
      // `wildcard: false` there, and no `druxt.router`: the module adds no route.
      expect(await routes(nuxt)).toEqual([])
      // The runtime reads the site's own options from the public config, where `middleware: false` turns the
      // middleware off.
      expect(runtime(nuxt)).toEqual({ wildcard: false, middleware: false })
      // The entry's `baseUrl` is Drupal's, since `druxt.baseUrl` is not set. It is no option of the router's.
      expect(druxt(nuxt).baseUrl).toBe('https://entry.test')
    } finally {
      await nuxt.close()
    }
  }, 120_000)

  it('uses the entry\'s option where druxt.router sets one too, and druxt.baseUrl over the entry\'s', async () => {
    const nuxt = await load({ baseUrl: 'https://drupal.test', router: { wildcard: true, canonical: false } })
    try {
      expect(await routes(nuxt)).toEqual([])
      expect(runtime(nuxt)).toEqual({ wildcard: false, canonical: false, middleware: false })
      expect(druxt(nuxt).baseUrl).toBe('https://drupal.test')
    } finally {
      await nuxt.close()
    }
  }, 120_000)
})
