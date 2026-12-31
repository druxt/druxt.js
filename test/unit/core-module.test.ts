import { readFileSync } from 'node:fs'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildNuxt } from 'nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

/** Loads @druxt/core with these `druxt.auth` options, and returns the app and the auto-imports it registered. */
const load = async (auth?: Record<string, unknown>) => {
  const nuxt = await loadNuxt({
    cwd: join(root, 'test/unit/fixtures/core-module'),
    ready: true,
    overrides: { _prepare: true, ...(auth ? { druxt: { baseUrl: 'https://drupal.test', auth } } : {}) } as Record<string, unknown>,
  })
  loaded.push(nuxt)
  const imports: Array<{ name: string }> = []
  await nuxt.callHook('imports:extend', imports as never)
  const routes = nuxt.options.serverHandlers.map((handler) => handler.route)
  const publicAuth = (nuxt.options.runtimeConfig.public.druxt as { auth?: { password?: boolean } }).auth
  return { routes, imports: imports.map((entry) => entry.name), password: publicAuth?.password }
}

afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('the core module\'s client headers', () => {
  // `druxt.headers` is a client option. Both sides' clients are built from the public config, so every page holds it.
  it('warns at build with DRUXT_E01009 when druxt.headers names a credential, and still gives the client its headers', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const headersOf = async (headers?: Record<string, string>) => {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...(headers ? { headers } : {}) } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      return (nuxt.options.runtimeConfig.public.druxt as { headers?: Record<string, string> }).headers
    }
    try {
      const set = { authorization: 'Basic 0123456789', Cookie: 'gate=open', 'X-Site': 'docs' }
      expect(await headersOf(set)).toEqual(set)
      const text = written.join('')
      expect(written.filter((line) => line.includes('DRUXT_E01009'))).toHaveLength(1)
      expect(text).toContain('druxt.headers.authorization')
      expect(text).toContain('druxt.headers.Cookie')
      expect(text).not.toContain('X-Site')
      // The warning names the headers, never their values.
      expect(text).not.toContain('0123456789')
      expect(text).not.toContain('gate=open')
      written.length = 0
      expect(await headersOf({ 'X-Site': 'docs' })).toEqual({ 'X-Site': 'docs' })
      await headersOf()
      expect(written.join('')).not.toContain('DRUXT_E01009')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

describe('the core module', () => {
  it('auto-imports the store, as it does every other Druxt composable', async () => {
    const { imports } = await load()
    expect(imports).toEqual(expect.arrayContaining(['useDruxtStore', 'useDruxtClient', 'useDruxtSettings', 'useDruxtModule']))
  }, 120_000)

  // A site's plugin calls defineDruxtClasses() as its README shows, and a module reads useDruxtAnchors().
  it('auto-imports the class hook and the anchors state', async () => {
    const { imports } = await load()
    expect(imports).toEqual(expect.arrayContaining(['defineDruxtClasses', 'useDruxtClasses', 'useDruxtAnchors']))
  }, 120_000)

  it('auto-imports the languages, as it does the other runtime composables', async () => {
    const { imports } = await load()
    expect(imports).toEqual(expect.arrayContaining(['useDruxtLanguages', 'useDruxtFileUrl', 'useDruxtSiteLink', 'useDruxtPageTitle', 'useDruxtDevtools']))
  }, 120_000)

  it('registers the password route for password: true with no secret at build', async () => {
    const { routes, password } = await load({ clientId: 'site', password: true })
    expect(password).toBe(true)
    expect(routes).toContain('/api/_druxt/auth/token')
  }, 120_000)

  it('registers nothing for password: false, even with a build secret', async () => {
    const { routes, password } = await load({ clientId: 'site', clientSecret: 'secret', password: false })
    expect(password).toBe(false)
    expect(routes).not.toContain('/api/_druxt/auth/token')
  }, 120_000)

  it('registers the token and logout routes for a session the server holds, whatever password says', async () => {
    for (const password of [true, false, undefined]) {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', proxy: { api: true }, auth: { clientId: 'site', scope: 'editor', ...(password === undefined ? {} : { password }) } } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      const routes = nuxt.options.serverHandlers.map((handler) => handler.route)
      expect(routes, String(password)).toEqual(expect.arrayContaining(['/api/_druxt/auth/token', '/api/_druxt/auth/logout']))
      const auth = (nuxt.options.runtimeConfig.public.druxt as { auth?: { password?: boolean, session?: boolean } }).auth
      expect(auth, String(password)).toMatchObject({ session: true, password: password ?? false })
    }
  }, 120_000)

  it('stops the build for druxt.auth with no clientId, and says which option is missing', async () => {
    await expect(load({})).rejects.toThrow('[druxt] `druxt.auth` requires a clientId.')
    await expect(load({ scope: 'editor', password: true })).rejects.toThrow('`druxt.auth` requires a clientId')
  }, 120_000)

  it('derives the password grant from a build secret or a Consumer of its own when unset', async () => {
    expect((await load({ clientId: 'site' })).routes).not.toContain('/api/_druxt/auth/token')
    expect((await load({ clientId: 'site', passwordClientId: 'site-password' })).routes).toContain('/api/_druxt/auth/token')
  }, 120_000)
})

describe('the core module\'s browser sign-in', () => {
  // On Simple OAuth 6, a token holds the roles its scopes name and no others: with none, a signed-in editor reads less
  // than an anonymous visitor.
  it('warns at build with DRUXT_E01004 when browser sign-in names no scope, and not when it names one', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      await load({ clientId: 'site' })
      expect(written.filter((line) => line.includes('DRUXT_E01004'))).toHaveLength(1)
      expect(written.join('')).toContain('druxt.auth.scope')
      written.length = 0
      await load({ clientId: 'site', scope: 'editor' })
      await load()
      expect(written.join('')).not.toContain('DRUXT_E01004')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

describe('the core module\'s cache options', () => {
  it('puts content and maxSize in the public config, and keeps the secret private', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', cache: { content: true, maxSize: 1024, ttl: 60, secret: 'shared' } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as { cache?: unknown }).cache).toEqual({ content: true, maxSize: 1024, ttl: 60 })
    expect((nuxt.options.runtimeConfig.druxt as { cache?: { secret?: string } }).cache?.secret).toBe('shared')
  }, 120_000)

  it('turns the server cache on in production when the site sets none, and leaves it off when the site sets false', async () => {
    const cacheOf = async (druxt: Record<string, unknown>) => {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      return (nuxt.options.runtimeConfig.public.druxt as { cache?: unknown }).cache
    }
    expect(await cacheOf({})).toEqual({})
    expect(await cacheOf({ cache: false })).toBe(false)
  }, 120_000)

  it('gives the proxy the session cookie pattern in development, where the cache is off', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      dev: true,
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', cache: { sessionCookie: 'site_session' } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    expect((nuxt.options.runtimeConfig.public.druxt as { cache?: unknown }).cache).toBe(false)
    expect((nuxt.options.runtimeConfig.druxt as { proxy?: { sessionCookie?: string } }).proxy?.sessionCookie).toBe('site_session')
  }, 120_000)
})

describe('the core module\'s own routes', () => {
  const loadWith = async (druxt: Record<string, unknown>) => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    return nuxt.options.serverHandlers.map((handler) => handler.route)
  }

  it('registers them under /api/_druxt, beside a proxy for a JSON:API Drupal serves at /api', async () => {
    const routes = await loadWith({ endpoint: '/api', proxy: { api: true }, cache: { secret: 'shared' }, auth: { clientId: 'site', scope: 'editor' } })
    expect(routes).toEqual(expect.arrayContaining(['/api/_druxt/cache/clear', '/api/_druxt/auth/token', '/api/_druxt/auth/logout', '/api', '/api/**']))
    expect(routes.filter((route) => route?.startsWith('/_druxt'))).toEqual([])
  }, 120_000)

  it('proxies one path for an endpoint however it is written, and gives the app that spelling', async () => {
    for (const [endpoint, served] of [['/jsonapi/', '/jsonapi'], ['jsonapi', '/jsonapi'], ['api', '/api'], [undefined, '/jsonapi']] as const) {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', proxy: { api: true }, ...(endpoint ? { endpoint } : {}) } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      const routes = nuxt.options.serverHandlers.map((handler) => handler.route)
      expect(routes, String(endpoint)).toEqual(expect.arrayContaining([served, `${served}/**`]))
      expect(routes.filter((route) => route?.includes('//')), String(endpoint)).toEqual([])
      expect((nuxt.options.runtimeConfig.public.druxt as { endpoint?: string }).endpoint, String(endpoint)).toBe(served)
    }
  }, 120_000)

  it('proxies nothing until druxt.proxy turns it on, and then the JSON:API and the files directory it names', async () => {
    const proxied = (routes: Array<string | undefined>) => routes.filter((route) => route?.startsWith('/jsonapi') || route?.startsWith('/sites/'))
    expect(proxied(await loadWith({}))).toEqual([])
    expect(proxied(await loadWith({ proxy: { api: false, files: false } }))).toEqual([])
    expect(proxied(await loadWith({ proxy: { api: true, files: true } }))).toEqual(['/jsonapi', '/jsonapi/**', '/sites/default/files', '/sites/default/files/**'])
    expect(proxied(await loadWith({ proxy: { files: 'example.com' } }))).toEqual(['/sites/example.com/files', '/sites/example.com/files/**'])
  }, 120_000)

  // The template tool writes a wrapper file into the site, so its route is the development server's alone.
  it('registers the template route on the development server, and on no production server', async () => {
    const routesOf = async (dev: boolean) => {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), dev, ready: true, overrides: { _prepare: true } as Record<string, unknown> })
      loaded.push(nuxt)
      return { dev: nuxt.options.devServerHandlers.map((handler) => handler.route), server: nuxt.options.serverHandlers.map((handler) => handler.route) }
    }
    const development = await routesOf(true)
    expect(development.dev).toContain('/api/_druxt/template')
    expect(development.server).not.toContain('/api/_druxt/template')
    const production = await routesOf(false)
    expect(production.dev).not.toContain('/api/_druxt/template')
    expect(production.server).not.toContain('/api/_druxt/template')
  }, 120_000)

  it('fails the build with DRUXT_E01006 for a JSON:API endpoint at or under /api/_druxt', async () => {
    for (const endpoint of ['/api/_druxt', 'api/_druxt/', '/api/_druxt/jsonapi']) {
      await expect(loadWith({ endpoint, proxy: { api: true } }), endpoint).rejects.toThrow(/DRUXT_E01006: Drupal's JSON:API is at \/api\/_druxt/)
    }
  }, 120_000)
})

describe('the core module\'s proxy, when the site\'s languages cannot be read', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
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

  it('warns once in development, naming the prefixed paths it loses, and proxies only the unprefixed endpoint', async () => {
    refusing()
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        dev: true,
        overrides: { druxt: { baseUrl: 'https://drupal.test', proxy: { api: true } } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      const proxied = (nuxt.options as unknown as { _druxtProxy?: string[] })._druxtProxy || []
      expect(proxied.filter((path) => path.endsWith('/jsonapi/**'))).toEqual(['/jsonapi/**'])
      // The app's languages, from the same read: none, with no second warning.
      const template = nuxt.options.build.templates.find((entry) => entry.filename === 'druxt/languages.mjs')!
      const contents = await (template.getContents as (data: unknown) => Promise<string>)({ nuxt, app: {}, options: {} })
      expect(contents).toBe('export const languages = []\n')
      const warnings = written.filter((line) => line.includes('languages could not be read'))
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('language-prefixed')
      expect(warnings[0]).toContain('/jsonapi')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  it('stops a production build Drupal refused, naming what the site would lose and what to check', async () => {
    refusing()
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const load = loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { druxt: { baseUrl: 'https://drupal.test', proxy: { api: true } } } as Record<string, unknown>,
      })
      load.then((nuxt) => loaded.push(nuxt), () => {})
      await expect(load).rejects.toThrow(/DRUXT_E01008: Drupal at https:\/\/drupal\.test refused the read of the site's languages, so the build stops/)
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  // A build with no way to Drupal, as in a container, is not a mistake in the site: it builds, and says what it lacks.
  it('builds in production with a warning when Drupal gives no answer', async () => {
    // With build credentials, so the build signs in before it reads, and that request is the one with no answer.
    vi.stubEnv('DRUXT_BUILD_CLIENT_ID', 'build')
    vi.stubEnv('DRUXT_BUILD_CLIENT_SECRET', 'secret')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { druxt: { baseUrl: 'https://drupal.test', proxy: { api: true } } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      const proxied = (nuxt.options as unknown as { _druxtProxy?: string[] })._druxtProxy || []
      expect(proxied.filter((path) => path.endsWith('/jsonapi/**'))).toEqual(['/jsonapi/**'])
      expect(written.filter((line) => line.includes('languages could not be read'))).toHaveLength(1)
      expect(written.some((line) => line.includes('DRUXT_E01008'))).toBe(false)
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

/**
 * Stubs a Drupal whose languages are served under these URL prefixes, the first one the default language. It
 * publishes the prefixes to a visitor, through decoupled settings.
 */
const stubLanguages = (baseUrl: string, prefixes: Record<string, string>) => {
  const type = 'configurable_language--configurable_language'
  const langcodes = Object.keys(prefixes)
  const reply = (body: unknown, langcode?: string, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/vnd.api+json', ...(langcode ? { 'content-language': langcode } : {}) } })
  const indexAt = (prefix: string) => {
    const at = `${baseUrl}${prefix ? `/${prefix}` : ''}/jsonapi`
    return { links: { self: { href: at }, [type]: { href: `${at}/configurable_language/configurable_language` } } }
  }
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const path = decodeURI(new URL(input instanceof Request ? input.url : String(input)).pathname)
    // Drupal answers an unprefixed request in the default language, and its index names that language's prefix.
    if (path === '/jsonapi') return reply(indexAt(prefixes[langcodes[0]!]!), langcodes[0])
    if (path === '/jsonapi/decoupled/settings') return reply({ data: { attributes: { settings: { 'language.negotiation': { url: { source: 'path_prefix', prefixes } } } } } })
    for (const langcode of langcodes) {
      const at = prefixes[langcode] ? `/${prefixes[langcode]}` : ''
      if (path === `${at}/jsonapi`) return reply(indexAt(prefixes[langcode]!), langcode)
      if (path === `${at}/jsonapi/configurable_language/configurable_language`) {
        return reply({ data: langcodes.map((id) => ({ type, id, attributes: { drupal_internal__id: id } })), links: {} }, langcode)
      }
    }
    return reply({}, undefined, 404)
  }))
}

/** Reads the languages template a build wrote for the app. */
// 0.26.0 proxied each language's prefix as the site writes it and as a request writes it. A browser percent-encodes a
// prefix such as `français`, and so does the client. A prefix written partly percent-encoded is not encoded twice.
describe('the core module\'s proxy, for a language prefix a URL percent-encodes', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** The JSON:API paths a build proxies for a Drupal that serves these prefixes. */
  const proxied = async (baseUrl: string, prefixes: Record<string, string>) => {
    stubLanguages(baseUrl, prefixes)
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { druxt: { baseUrl, proxy: { api: true } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    return ((nuxt.options as unknown as { _druxtProxy?: string[] })._druxtProxy || []).filter((path) => path.endsWith('/jsonapi/**'))
  }

  it('proxies a prefix with a character a URL reserves once, as the one path segment it is', async () => {
    expect(await proxied('https://reserved.test', { en: '', fr: 'a%23b' })).toEqual(['/jsonapi/**', '/a%23b/jsonapi/**'])
  }, 120_000)
})

// A site's `nuxt.config.ts` loads the types of the module's entry file, and never the kit's. A hook declared in the
// kit alone is unknown there, so `hooks: { 'druxt:prerender'(routes) {} }` failed a site's type check.
describe('the core module\'s components', () => {
  // A module finds its wrappers by name among the components registered on the app. Nuxt 2 registered every one.
  it('registers a site\'s Druxt components globally, and leaves any other as the site registered it', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true } as Record<string, unknown> })
    loaded.push(nuxt)
    const names = ['DruxtEntityNodePage', 'DruxtRecipesDefault', 'MyCustomModuleDefault', 'PageHeader']
    const components = names.map((pascalName) => ({ pascalName, global: false as boolean | 'sync' }))
    await nuxt.callHook('components:extend', components as never)
    expect(Object.fromEntries(components.filter((component) => names.includes(component.pascalName)).map(({ pascalName, global }) => [pascalName, global]))).toEqual({
      DruxtEntityNodePage: true,
      DruxtRecipesDefault: true,
      // The wrapper of a module not named `Druxt…`: its module lists it in its own `components`.
      MyCustomModuleDefault: false,
      PageHeader: false,
    })
  }, 120_000)
})

describe('the core module\'s plugin', () => {
  // 1.x sorted its plugin to the front of the list. Nuxt 4 orders a plugin by what it declares.
  it('runs before the site\'s plugins and those of a module installed after core, so each finds $druxt', async () => {
    const site = await realpath(await mkdtemp(join(tmpdir(), 'druxt-plugin-order-')))
    try {
      const plugin = async (name: string) => {
        const file = join(site, `${name}.ts`)
        await writeFile(file, 'export default defineNuxtPlugin(() => { void useNuxtApp().$druxt })\n')
        return file
      }
      const [ofSite, ofModule] = [await plugin('of-site'), await plugin('of-module')]
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: false,
        overrides: { _prepare: true, buildDir: join(site, '.nuxt'), plugins: [ofSite] } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      // A module installed after core puts its plugin ahead of core's in the list, as `addPlugin()` does.
      nuxt.hook('modules:done', () => { nuxt.options.plugins.unshift({ src: ofModule }) })
      await nuxt.ready()
      await buildNuxt(nuxt)
      for (const side of ['client', 'server']) {
        const order = [...nuxt.vfs[join(nuxt.options.buildDir, `plugins.${side}.mjs`)]!.matchAll(/^import \w+ from "([^"]+)"/gm)].map(([, src]) => src!)
        const at = (match: (src: string) => boolean) => order.findIndex(match)
        const druxt = at((src) => /runtime\/plugins\/druxt(?:\.\w+)?$/.test(src))
        expect(druxt, side).toBeGreaterThanOrEqual(0)
        expect(at((src) => src === ofModule), side).toBeGreaterThan(druxt)
        expect(at((src) => src === ofSite), side).toBeGreaterThan(druxt)
      }
    } finally {
      await rm(site, { recursive: true, force: true })
    }
  }, 120_000)
})

describe('the hooks a site can use', () => {
  it('are declared in the module\'s entry file', () => {
    const entry = readFileSync(join(root, 'packages/core/src/module.ts'), 'utf8')
    const declared = /declare module '@nuxt\/schema' \{\s*interface NuxtHooks \{([\s\S]*?)\n {2}\}\n\}/.exec(entry)?.[1] || ''
    expect(declared).toContain('\'druxt:prerender\': (routes: Set<string>) => void | Promise<void>')
    expect(declared).toContain('\'druxt:anchors\':')
  })
})
