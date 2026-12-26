import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadNuxt } from 'nuxt/kit'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { catchAllPrefix, dropSitePages, routerPages } from '../../packages/router/src/utils/pages'
import { druxtProxyRoutes } from '../../packages/core/src/kit'
import { index, json } from './fake-drupal'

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

  // A prefix is matched as the text it is, so a character Vue Router reads as syntax is escaped.
  it('reads a prefix as text, never as route syntax', () => {
    const { routeFor } = matcher([{ langcode: 'fr', prefix: 'fr:ca' }, { langcode: 'de', prefix: 'de(x)' }])
    expect(routeFor('/fr:ca/article')).toEqual(['druxt-router__fr', 'fr'])
    expect(routeFor('/frank/article')).toEqual(['druxt-router', undefined])
    expect(routeFor('/de(x)/article')).toEqual(['druxt-router__de', 'de'])
    expect(routeFor('/dex/article')).toEqual(['druxt-router', undefined])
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
