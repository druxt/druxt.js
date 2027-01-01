import { readFileSync } from 'node:fs'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildNuxt, logger } from 'nuxt/kit'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import core, { buildRead, readBuildDecoupledSettings } from '../../packages/core/src/module'
import type { DruxtOptions } from '../../packages/core/src/module'
import { BASE_URL, drupal, index, json } from './fake-drupal'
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
    expect(imports).toEqual(expect.arrayContaining(['useDruxtLanguages', 'useDruxtPageLangcode', 'useDruxtFileUrl', 'useDruxtSiteLink', 'useDruxtPageTitle', 'useDruxtDevtools']))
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

  // The sign-out route ends the Drupal session the site's server opened, so it is there whoever holds the tokens.
  it('registers the sign-out route for auth.passwordSession, though the browser keeps the tokens', async () => {
    expect((await load({ clientId: 'site', password: true })).routes).not.toContain('/api/_druxt/auth/logout')
    const { routes } = await load({ clientId: 'site', password: true, passwordSession: true })
    expect(routes).toEqual(expect.arrayContaining(['/api/_druxt/auth/token', '/api/_druxt/auth/logout']))
  }, 120_000)

  it('registers the password reset route for auth.passwordReset alone', async () => {
    expect((await load({ clientId: 'site' })).routes).not.toContain('/api/_druxt/auth/password')
    expect((await load({ clientId: 'site', passwordReset: true })).routes).toContain('/api/_druxt/auth/password')
  }, 120_000)

  // The sign-in with a username and password through the authorization code grant.
  it('registers the session and sign-out routes for auth.credentials, and proxies Drupal\'s authorize step with proxy.api', async () => {
    const proxiedFor = async (druxt: Record<string, unknown>) => {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown> })
      loaded.push(nuxt)
      return { routes: nuxt.options.serverHandlers.map((handler) => handler.route), proxied: (nuxt.options as unknown as { _druxtProxy?: string[] })._druxtProxy || [] }
    }
    const off = await proxiedFor({ proxy: { api: true }, auth: { clientId: 'site', scope: 'editor' } })
    expect(off.routes).not.toContain('/api/_druxt/auth/session')
    expect(off.proxied).toEqual(expect.arrayContaining(['/oauth/token', '/oauth/userinfo']))
    expect(off.proxied).not.toContain('/oauth/authorize')

    const on = await proxiedFor({ proxy: { api: true }, auth: { clientId: 'site', scope: 'editor', credentials: true } })
    expect(on.routes).toEqual(expect.arrayContaining(['/api/_druxt/auth/session', '/api/_druxt/auth/logout', '/oauth/authorize']))
    expect(on.proxied).toContain('/oauth/authorize')

    // Without the proxy, the site sends the path to Drupal itself. The routes are there, and the browser keeps its tokens.
    const own = await proxiedFor({ auth: { clientId: 'site', scope: 'editor', credentials: true } })
    expect(own.routes).toEqual(expect.arrayContaining(['/api/_druxt/auth/session', '/api/_druxt/auth/logout']))
    expect(own.proxied).toEqual([])
  }, 120_000)

  // druxt-auth 0.x proxied these whenever the proxy was on, and a 1.x site's own code calls them.
  it('proxies Drupal\'s session paths with auth.sessionProxy, the JSON routes for POST alone, and none of them without it or without the proxy', async () => {
    const handlersFor = async (druxt: Record<string, unknown>) => {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown> })
      loaded.push(nuxt)
      const paths = ['/user/login', '/user/logout', '/user/password', '/oauth/authorize', '/session/token', '/oauth/token', '/oauth/userinfo']
      return Object.fromEntries(nuxt.options.serverHandlers.filter((handler) => paths.includes(String(handler.route))).map((handler) => [handler.route, handler.method || 'any']))
    }
    const auth = { clientId: 'site', scope: 'editor' }
    expect(await handlersFor({ proxy: { api: true }, auth: { ...auth, sessionProxy: true } })).toEqual({
      // A GET goes on to whatever page the site has there: the login page Druxt adds, or the site's own.
      '/user/login': 'post',
      '/user/logout': 'post',
      '/user/password': 'post',
      // A browser redirect, so it takes a GET.
      '/oauth/authorize': 'any',
      '/session/token': 'any',
      '/oauth/token': 'any',
      '/oauth/userinfo': 'any',
    })
    expect(await handlersFor({ proxy: { api: true }, auth })).toEqual({ '/oauth/token': 'any', '/oauth/userinfo': 'any' })
    // With the proxy off, the browser asks Drupal itself, and the site answers none of Drupal's paths.
    expect(await handlersFor({ auth: { ...auth, sessionProxy: true } })).toEqual({})
    expect(await handlersFor({ auth })).toEqual({})
  }, 120_000)

  it('stops the build for druxt.auth with no clientId, and says which option is missing', async () => {
    await expect(load({})).rejects.toThrow('[druxt] `druxt.auth` requires a clientId.')
    await expect(load({ scope: 'editor', password: true })).rejects.toThrow('`druxt.auth` requires a clientId')
  }, 120_000)

  // A site drops its own DruxtAuthLogin into components/, as with 0.x, and the login page then renders it.
  it('stops the build for a druxt.auth.drupalLogout that is no path on Drupal', async () => {
    const message = '[druxt] `druxt.auth.drupalLogout` is "user/logout?_format=json", which is not a path on Drupal.'
    await expect(load({ clientId: 'site', passwordSession: true, drupalLogout: 'user/logout?_format=json' })).rejects.toThrow(message)
  }, 120_000)

  it('leaves a site\'s own DruxtAuthLogin component in place of Druxt\'s, registered for the login page to find by name', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', scope: 'editor' } } } as Record<string, unknown> })
    loaded.push(nuxt)
    const named = <T extends { pascalName: string }>(components: T[]): T[] => components.filter((component) => component.pascalName === 'DruxtAuthLogin')
    // Druxt's own, where the site has none.
    const alone: Array<{ pascalName: string, filePath: string, global?: unknown }> = []
    await nuxt.callHook('components:extend', alone as never)
    expect(named(alone).map((component) => [component.filePath.includes('packages/core/'), component.global])).toEqual([[true, true]])
    // The site's, as Nuxt scans it from its components directory: priority 1, and not global.
    const site = { pascalName: 'DruxtAuthLogin', kebabName: 'druxt-auth-login', filePath: '/site/app/components/DruxtAuthLogin.vue', shortPath: 'components/DruxtAuthLogin.vue', export: 'default', chunkName: 'components/druxt-auth-login', mode: 'all', priority: 1, global: false, prefetch: false, preload: false }
    const scanned = [{ ...site }]
    await nuxt.callHook('components:extend', scanned as never)
    expect(named(scanned).map((component) => [component.filePath, component.global])).toEqual([['/site/app/components/DruxtAuthLogin.vue', true]])
  }, 120_000)

  it('derives the password grant from a build secret or a Consumer of its own when unset', async () => {
    expect((await load({ clientId: 'site' })).routes).not.toContain('/api/_druxt/auth/token')
    expect((await load({ clientId: 'site', passwordClientId: 'site-password' })).routes).toContain('/api/_druxt/auth/token')
  }, 120_000)
})

describe('the core module\'s sign-in pages', () => {
  it('adds its callback and login routes, unless the site has a page at the path, nested or not', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', scope: 'editor', login: '/user/login', callback: '/user/callback' } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    /** The names of the module's own routes among the pages, after it extended them. */
    const added = async (pages: NuxtPage[]) => {
      await nuxt.callHook('pages:extend', pages)
      return pages.map((page) => page.name).filter((name) => name?.startsWith('druxt-auth'))
    }
    expect(await added([])).toEqual(['druxt-auth-login', 'druxt-auth-callback'])
    expect(await added([{ path: '/User/Login', file: 'login.vue' }, { path: '/user', file: 'user.vue' }])).toEqual(['druxt-auth-callback'])
    // pages/user.vue with pages/user/login.vue beside it: the login page is a child, at a path under its parent's.
    expect(await added([{ path: '/user', file: 'user.vue', children: [{ path: '', file: 'user/index.vue' }, { path: 'Login', file: 'user/login.vue' }] }])).toEqual(['druxt-auth-callback'])
    // A child deeper down, and one a module's own callback added at a whole path.
    expect(await added([{ path: '/', file: 'app.vue', children: [{ path: 'user/', file: 'user.vue', children: [{ path: 'callback', file: 'callback.vue' }] }, { path: '/user/login', file: 'login.vue' }] }])).toEqual([])
    // A child of another parent is another page.
    expect(await added([{ path: '/account', file: 'account.vue', children: [{ path: 'login', file: 'login.vue' }, { path: 'user/callback', file: 'callback.vue' }] }])).toEqual(['druxt-auth-login', 'druxt-auth-callback'])
  }, 120_000)
})

describe('the core module\'s login page, beside a site\'s own', () => {
  /** The names of the module's own routes among the pages, after it extended them, for these options. */
  const added = async (pages: NuxtPage[], auth: Record<string, unknown> = {}, config: Record<string, unknown> = {}) => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, ...config, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', scope: 'editor', ...auth } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    await nuxt.callHook('pages:extend', pages)
    return Object.fromEntries(pages.filter((page) => page.name?.startsWith('druxt-auth')).map((page) => [page.name, page.path]))
  }
  const both = { 'druxt-auth-login': '/user/login', 'druxt-auth-callback': '/callback' }

  // pages/[[langcode]]/user/login.vue: beside it, Druxt's own page would answer `/user/login` in the site's place.
  it('leaves a language prefixed login page alone, whatever its case or its last slash, nested or not', async () => {
    for (const pages of [
      [{ path: '/:langcode?/user/login', file: 'login.vue' }],
      [{ path: '/:langcode?/User/Login/', file: 'login.vue' }],
      [{ path: '/:langcode?', file: 'langcode.vue', children: [{ path: 'user/login', file: 'login.vue' }] }],
    ]) expect(await added(pages), JSON.stringify(pages)).toEqual({ 'druxt-auth-callback': '/callback' })
  }, 120_000)

  // pages/[langcode]/user/login.vue answers no `/user/login`, where the middleware sends a signed-out visitor.
  it('adds its page beside a login page under a required language prefix', async () => {
    expect(await added([{ path: '/:langcode()/user/login', file: 'login.vue' }])).toEqual(both)
  }, 120_000)

  it('adds its page beside one that only ends in the same segments, and looks for no prefix before the callback', async () => {
    expect(await added([{ path: '/account/user/login', file: 'login.vue' }, { path: '/:langcode?/callback', file: 'callback.vue' }])).toEqual(both)
  }, 120_000)

  // On such a router `/User/Login` is another path, and `/user/login` is where the middleware sends a visitor.
  it('honours a case sensitive router, and adds its page beside a site\'s page in another case', async () => {
    const sensitive = { router: { options: { sensitive: true } } }
    expect(await added([{ path: '/User/Login', file: 'login.vue' }], {}, sensitive)).toEqual(both)
    expect(await added([{ path: '/user/login', file: 'login.vue' }], {}, sensitive)).toEqual({ 'druxt-auth-callback': '/callback' })
    expect(await added([{ path: '/User/Login', file: 'login.vue' }])).toEqual({ 'druxt-auth-callback': '/callback' })
  }, 120_000)

  // 0.x typed the option as a string or a boolean.
  it('adds the page at /user/login for auth.login: true, and gives the middleware that path', async () => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', scope: 'editor', login: true } } } as Record<string, unknown> })
    loaded.push(nuxt)
    const pages: NuxtPage[] = []
    await nuxt.callHook('pages:extend', pages)
    expect(pages.find((page) => page.name === 'druxt-auth-login')?.path).toBe('/user/login')
    expect((nuxt.options.runtimeConfig.public.druxt as unknown as { auth: { login: unknown } }).auth.login).toBe('/user/login')
  }, 120_000)

  it('moves the page to the path auth.login names, and adds none for false', async () => {
    expect(await added([], { login: '/sign-in' })).toEqual({ 'druxt-auth-login': '/sign-in', 'druxt-auth-callback': '/callback' })
    expect(await added([], { login: false })).toEqual({ 'druxt-auth-callback': '/callback' })
  }, 120_000)
})

describe('the core module\'s scope', () => {
  // 0.x typed `scope` as a list, and nuxt/auth joined it with a space. A comma is one scope Drupal does not have.
  it('gives the app a scope list joined with a space, and warns of no missing scope for it', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', scope: ['editor', 'author'] } } } as Record<string, unknown> })
      loaded.push(nuxt)
      expect((nuxt.options.runtimeConfig.public.druxt as unknown as { auth: { scope: unknown } }).auth.scope).toBe('editor author')
      expect(written.join('')).not.toContain('DRUXT_E01004')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

// druxt-auth 0.x passed the top-level `auth` key of nuxt.config on to nuxt/auth: its redirects and its strategies.
describe('the core module, for a site with nuxt/auth\'s options under the top-level auth key', () => {
  const legacy = {
    redirect: { callback: '/auth/callback', login: '/sign-in', logout: '/goodbye', home: '/account' },
    strategies: {
      'drupal-authorization_code': { endpoints: { sessionLogout: '/your/route', sessionLogoutMethod: 'post', csrfToken: '/session/token' } },
      'drupal-password': { session: true, token: { maxAge: 60 } },
      'own': { scheme: 'local' },
    },
    cookie: { prefix: 'auth.' },
  }
  const loadWith = async (auth: Record<string, unknown>, top: unknown = legacy) => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, auth: top, druxt: { baseUrl: 'https://drupal.test', auth } } as Record<string, unknown> })
    loaded.push(nuxt)
    const pages: NuxtPage[] = []
    await nuxt.callHook('pages:extend', pages)
    return { auth: (nuxt.options.runtimeConfig.public.druxt as unknown as { auth: Record<string, unknown> }).auth, pages: Object.fromEntries(pages.map((page) => [page.name, page.path])), routes: nuxt.options.serverHandlers.map((handler) => handler.route) }
  }

  it('reads the redirects and the built-in strategies\' endpoints as druxt.auth options, and adds its pages at their paths', async () => {
    const { auth, pages, routes } = await loadWith({ clientId: 'site', scope: 'editor', password: true })
    expect(auth).toMatchObject({ callback: '/auth/callback', login: '/sign-in', logout: '/goodbye', home: '/account', sessionLogout: '/your/route', sessionLogoutMethod: 'post', csrfToken: '/session/token', passwordSession: true })
    expect(pages).toEqual({ 'druxt-auth-login': '/sign-in', 'druxt-auth-callback': '/auth/callback' })
    // The strategy's `session` turned the Drupal session on, and its sign-out route with it.
    expect(routes).toContain('/api/_druxt/auth/logout')
  }, 120_000)

  it('takes the druxt.auth option where both name one', async () => {
    const { auth, pages } = await loadWith({ clientId: 'site', scope: 'editor', login: '/user/login', home: '/dashboard', sessionLogout: '/site/end-session', passwordSession: false })
    expect(auth).toMatchObject({ login: '/user/login', home: '/dashboard', sessionLogout: '/site/end-session', passwordSession: false, callback: '/auth/callback', logout: '/goodbye' })
    expect(pages['druxt-auth-login']).toBe('/user/login')
  }, 120_000)

  it('warns at build of each key nothing reads, once, by its name, and of none on a site without the key', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const unread = () => written.filter((line) => line.includes('is not read')).map((line) => /`(auth\.[^`]+)`/.exec(line)?.[1])
    try {
      await loadWith({ clientId: 'site', scope: 'editor' })
      expect(unread()).toEqual(['auth.strategies.drupal-password.token', 'auth.strategies.own', 'auth.cookie'])
      written.length = 0
      // Another module's `auth` key, with none of nuxt/auth's options, is not Druxt's to warn of.
      await loadWith({ clientId: 'site', scope: 'editor' }, { provider: { type: 'local' } })
      expect(unread()).toEqual([])
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

// nuxt/auth guarded every page of a site with `router: { middleware: ['auth'] }`.
describe('the core module\'s guard on every page', () => {
  const loadWith = async (config: Record<string, unknown>) => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, ...config, druxt: { baseUrl: 'https://drupal.test', ...config.druxt as object } } as Record<string, unknown> })
      loaded.push(nuxt)
      const app = { middleware: [] as Array<{ name: string, path: string, global?: boolean }> }
      await nuxt.callHook('app:resolve', app as never)
      return {
        middleware: Object.fromEntries(app.middleware.filter(({ name }) => name.startsWith('druxt')).map(({ name, global }) => [name, !!global])),
        warnings: written.filter((line) => line.includes('router.middleware')),
      }
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }
  const auth = { clientId: 'site', scope: 'editor' }

  it('runs the druxt-auth middleware on every page with auth.guard, and leaves the name for a page to use', async () => {
    expect((await loadWith({ druxt: { auth } })).middleware).toEqual({ 'druxt-auth': false })
    expect((await loadWith({ druxt: { auth: { ...auth, guard: true } } })).middleware).toEqual({ 'druxt-auth': false, 'druxt-auth-guard': true })
  }, 120_000)

  it('warns at build of a router.middleware that has auth, naming auth.guard, until the site sets it', async () => {
    for (const middleware of [['auth'], ['i18n', 'auth'], 'auth']) {
      const { warnings } = await loadWith({ router: { middleware }, druxt: { auth } })
      expect(warnings, JSON.stringify(middleware)).toHaveLength(1)
      expect(warnings[0]).toContain('druxt.auth.guard: true')
    }
    // A site whose sign-in is not set up yet reads it too.
    expect((await loadWith({ router: { middleware: ['auth'] } })).warnings).toHaveLength(1)
    expect((await loadWith({ router: { middleware: ['auth'] }, druxt: { auth: { ...auth, guard: true } } })).warnings).toEqual([])
    expect((await loadWith({ router: { middleware: ['i18n'] }, druxt: { auth } })).warnings).toEqual([])
  }, 120_000)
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

// Node and browsers refuse to request such a URL, and the public config, which every page contains, holds the base URL.
describe('the core module, with a user name and password in druxt.baseUrl', () => {
  const build = async (baseUrl: string, dev = false) => {
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), dev, ready: true, overrides: { _prepare: true, druxt: { baseUrl } } as Record<string, unknown> })
    loaded.push(nuxt)
    return (nuxt.options.runtimeConfig.public.druxt as { baseUrl: string }).baseUrl
  }

  it.each([
    ['https://name:secret@drupal.test', false],
    ['https://name:secret@drupal.test/', true],
    // The slash ends the host, so this is no URL.
    ['https://name:sec/ret@drupal.test', false],
  ])('stops the build for %s, in development too, with a message that names neither', async (baseUrl, dev) => {
    const error = await build(baseUrl, dev).then(() => undefined, (error: Error) => error)
    expect(error?.message).toMatch(/DRUXT_E01012: druxt\.baseUrl /)
    for (const part of ['name:', 'secret', 'sec/ret']) expect(error?.message).not.toContain(part)
  }, 120_000)

  it('builds for a base URL with an @ in its path', async () => {
    expect(await build('https://drupal.test/@cms')).toBe('https://drupal.test/@cms')
  }, 120_000)
})

describe('the core module\'s forwarded headers', () => {
  const forwarded = async (forwardHeaders?: unknown, more: Record<string, unknown> = {}) => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...(forwardHeaders === undefined ? {} : { forwardHeaders }), ...more } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    return { server: (nuxt.options.runtimeConfig.druxt as { forwardHeaders?: string[] }).forwardHeaders, public: nuxt.options.runtimeConfig.public.druxt as Record<string, unknown> }
  }

  // Only the server forwards a visitor's headers, so the list stays out of the public config.
  it('gives the server no header by default, the site\'s list in lower case, or none for false', async () => {
    const unset = await forwarded()
    expect(unset.server).toEqual([])
    expect(unset.public).not.toHaveProperty('forwardHeaders')
    expect((await forwarded(['X-Site-Region'])).server).toEqual(['x-site-region'])
    expect((await forwarded(false)).server).toEqual([])
  }, 120_000)

  // 0.26.0 forwarded every request header on a server render, so a header in `cache.vary` reached Drupal.
  it('forwards each header cache.vary names too, with the site\'s list, in production and in development', async () => {
    expect((await forwarded(undefined, { cache: { content: true, vary: ['Accept-Language'] } })).server).toEqual(['accept-language'])
    expect((await forwarded(['X-Site-Region'], { cache: { vary: ['Accept-Language', 'x-site-region'] } })).server).toEqual(['x-site-region', 'accept-language'])
    expect((await forwarded(undefined, { cache: false })).server).toEqual([])
    // Development turns the server cache off, and the header still reaches Drupal.
    const dev = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), dev: true, ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', cache: { vary: ['Accept-Language'] } } } as Record<string, unknown> })
    loaded.push(dev)
    expect((dev.options.runtimeConfig.druxt as { forwardHeaders?: string[] }).forwardHeaders).toEqual(['accept-language'])
  }, 120_000)

  // A 0.26.0 site could vary its cache by the cookie. A visitor's cookies are never forwarded, so it still builds.
  it('forwards no header cache.vary names that is never forwarded, such as Cookie, and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      expect((await forwarded(undefined, { cache: { vary: ['Cookie', 'Accept-Language'] } })).server).toEqual(['accept-language'])
      expect([...written, ...warn.mock.calls.map((args) => args.join(' '))].join('')).toMatch(/cache\.vary lists `Cookie`/)
    } finally {
      warn.mockRestore()
      stderr.mockRestore()
    }
  }, 120_000)

  it('stops the build with DRUXT_E01010 when druxt.forwardHeaders lists Cookie', async () => {
    await expect(forwarded(['accept-language', 'Cookie'])).rejects.toThrow(/DRUXT_E01010: druxt\.forwardHeaders lists `Cookie`, which is not forwarded/)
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

  it('says at build where the tokens are kept when sign-in is on without proxy.api, once, and only then', async () => {
    const written: string[] = []
    const capture = (chunk: string | Uint8Array) => { written.push(String(chunk)); return true }
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(capture)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(capture)
    const build = async (druxt: Record<string, unknown>) => {
      written.length = 0
      loaded.push(await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown> }))
      return written.join('')
    }
    // consola prints warnings alone while tests run, and a notice is at the info level.
    const level = logger.level
    logger.level = 3
    const auth = { clientId: 'site', scope: 'editor' }
    const notice = /cookies that the page's scripts can read/g
    try {
      for (const druxt of [{ auth }, { auth: { ...auth, exposeToken: false }, proxy: { files: true } }]) {
        const output = await build(druxt)
        expect(output.match(notice), JSON.stringify(druxt)).toHaveLength(1)
        expect(output).toMatch(/druxt\.proxy\.api/)
        expect(output).toMatch(/druxt\.auth\.exposeToken/)
      }
      // The site's server keeps the tokens, the site chose the browser, or no one signs in.
      for (const druxt of [{ auth, proxy: { api: true } }, { auth: { ...auth, exposeToken: true } }, {}]) {
        expect(await build(druxt), JSON.stringify(druxt)).not.toMatch(notice)
      }
    } finally {
      logger.level = level
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)
})

describe('the core module on a static build', () => {
  const loadStatic = async (druxt: Record<string, unknown>, generate: boolean) => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, _generate: generate, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    return nuxt.options.runtimeConfig.public.druxt as { staticBuild?: boolean, staticFiles?: boolean }
  }

  it('marks the build static, so file URLs are absolute, and warns once that proxy.files needs a server', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      expect((await loadStatic({ proxy: { files: true } }, true)).staticBuild).toBe(true)
      expect(written.filter((line) => line.includes('DRUXT_E01002'))).toHaveLength(1)
      expect(written.join('')).toContain('druxt.proxy.files applies only to a server deployment')
      written.length = 0
      // A static build without the files proxy has nothing to warn about, and a server build is not static.
      expect((await loadStatic({}, true)).staticBuild).toBe(true)
      expect((await loadStatic({ proxy: { files: true } }, false)).staticBuild).toBeUndefined()
      expect(written.join('')).not.toContain('DRUXT_E01002')
      // With static.files the build copies the files, so the proxy's absence is no warning, and the browser is told.
      const files = await loadStatic({ proxy: { files: true }, static: { files: true } }, true)
      expect(files).toMatchObject({ staticBuild: true, staticFiles: true })
      expect(written.join('')).not.toContain('DRUXT_E01002')
      expect((await loadStatic({}, true)).staticFiles).toBeUndefined()
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
  }, 120_000)

  it('fails the build when it cannot list a type\'s published pages, rather than leave them out', async () => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, _generate: true, druxt: { baseUrl: BASE_URL } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    // The prerender's routes are read for a build, never for `nuxt prepare`.
    nuxt.options._prepare = false
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--page', 'node--recipe']),
      'GET /jsonapi/node/page': () => json({ data: [{ type: 'node--page', id: 'p1', attributes: { langcode: 'en', path: { alias: '/about' }, drupal_internal__nid: 1 } }] }),
      'GET /jsonapi/node/recipe': () => json({ errors: [{ status: '502', title: 'Bad Gateway' }] }, 502),
    }).fetch)
    try {
      // What Nuxt's own nitro:config hooks write to, beside the prerender's routes.
      const nitroConfig: { prerender?: { routes?: string[] }, virtual: Record<string, unknown> } = { virtual: {} }
      await expect(nuxt.callHook('nitro:config', nitroConfig as never)).rejects.toThrow('node--recipe, unprefixed')
      expect(nitroConfig.prerender?.routes).toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
    }
  }, 120_000)
  it('lists only the pages of the types druxt.static.routes names', async () => {
    const baseUrl = 'https://static-types.test'
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, _generate: true, druxt: { baseUrl, static: { routes: ['node--page'] } } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    nuxt.options._prepare = false
    const page = (type: string, alias: string) => () => json({ data: [{ type, id: alias, attributes: { langcode: 'en', path: { alias }, drupal_internal__nid: 1 } }] })
    const { fetch, calls } = drupal({
      [`GET ${baseUrl}/jsonapi`]: { data: [], links: { self: { href: `${baseUrl}/jsonapi` }, 'node--page': { href: `${baseUrl}/jsonapi/node/page` }, 'node--recipe': { href: `${baseUrl}/jsonapi/node/recipe` } } },
      [`GET ${baseUrl}/jsonapi/node/page`]: page('node--page', '/about'),
      [`GET ${baseUrl}/jsonapi/node/recipe`]: page('node--recipe', '/recipes/soup'),
    })
    vi.stubGlobal('fetch', fetch)
    try {
      const nitroConfig: { prerender?: { routes?: string[] }, virtual: Record<string, unknown> } = { virtual: {} }
      await nuxt.callHook('nitro:config', nitroConfig as never)
      expect(nitroConfig.prerender?.routes).toEqual(['/', '/about'])
      expect(calls.some((call) => call.url.includes('/jsonapi/node/recipe'))).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  }, 120_000)
})

describe('the core module\'s language read on a static build', () => {
  // Its own Drupal, as one process reads a Drupal's languages once.
  const loadStatic = async (baseUrl: string, languages: () => Response) => {
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { _prepare: true, _generate: true, druxt: { baseUrl } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    nuxt.options._prepare = false
    const types = ['configurable_language--configurable_language', 'node--page']
    vi.stubGlobal('fetch', drupal({
      [`GET ${baseUrl}/jsonapi`]: { data: [], links: { self: { href: `${baseUrl}/jsonapi` }, ...Object.fromEntries(types.map((type) => [type, { href: `${baseUrl}/jsonapi/${type.replace('--', '/')}` }])) } },
      [`GET ${baseUrl}/jsonapi/configurable_language/configurable_language`]: languages,
      [`GET ${baseUrl}/jsonapi/node/page`]: () => json({ data: [{ type: 'node--page', id: 'p1', attributes: { langcode: 'en', path: { alias: '/about' }, drupal_internal__nid: 1 } }] }),
    }).fetch)
    return nuxt
  }

  it('lists the pages with no language prefix, with a warning, when the languages fail to read with no refusal', async () => {
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await loadStatic('https://languages-down.test', () => json({ errors: [{ status: '502', title: 'Bad Gateway' }] }, 502))
      const nitroConfig: { prerender?: { routes?: string[] }, virtual: Record<string, unknown> } = { virtual: {} }
      await nuxt.callHook('nitro:config', nitroConfig as never)
      expect(nitroConfig.prerender?.routes).toEqual(['/', '/about'])
      expect(written.join('')).toContain('The site\'s languages could not be read')
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
      vi.unstubAllGlobals()
    }
  }, 120_000)

  it('stops with DRUXT_E01008 when Drupal refuses the languages', async () => {
    try {
      const nuxt = await loadStatic('https://languages-refused.test', () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403))
      const nitroConfig: { prerender?: { routes?: string[] }, virtual: Record<string, unknown> } = { virtual: {} }
      await expect(nuxt.callHook('nitro:config', nitroConfig as never)).rejects.toThrow('DRUXT_E01008')
      expect(nitroConfig.prerender?.routes).toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
    }
  }, 120_000)
})

// Nuxt applies an environment variable only to a key the config has. So both keys are always there, for
// NUXT_PUBLIC_DRUXT_PREFIXES and NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE to set.
describe('the core module\'s language options', () => {
  it('puts prefixes and defaultLangcode in the public config, empty unless the site sets them', async () => {
    const config = async (druxt: Record<string, unknown>) => {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { _prepare: true, druxt: { baseUrl: 'https://drupal.test', ...druxt } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      return nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
    }
    expect(await config({})).toMatchObject({ prefixes: {}, defaultLangcode: '' })
    expect(await config({ prefixes: { es: 'spanish' }, defaultLangcode: 'es' })).toMatchObject({ prefixes: { es: 'spanish' }, defaultLangcode: 'es' })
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
    plugins = nuxt.options.nitro.plugins || []
    return nuxt.options.serverHandlers.map((handler) => handler.route)
  }
  /** The server plugins of the last site loaded. */
  let plugins: Array<string | undefined> = []

  // The decoupled_settings Drupal module is optional, and the read is on unless the site turns it off.
  it('serves the settings\' logo and favicon unless druxt.decoupledSettings, or its assets, is false', async () => {
    expect(await loadWith({})).toContain('/api/_druxt/settings/assets/:name')
    expect(await loadWith({ decoupledSettings: { consumerId: 'frontend' } })).toContain('/api/_druxt/settings/assets/:name')
    expect(await loadWith({ decoupledSettings: false })).not.toContain('/api/_druxt/settings/assets/:name')
    // With no route, a URL that an earlier run left in a shared storage can't be read through the site.
    expect(await loadWith({ decoupledSettings: { assets: false } })).not.toContain('/api/_druxt/settings/assets/:name')
  }, 120_000)

  it('reads Drupal\'s settings as the server starts, or drops what an earlier build stored with the read off', async () => {
    const reads = () => plugins.map((path) => /decoupledSettings\w*/.exec(path || '')?.[0]).filter(Boolean)
    await loadWith({})
    expect(reads()).toEqual(['decoupledSettings'])
    await loadWith({ decoupledSettings: false })
    expect(reads()).toEqual(['decoupledSettingsOff'])
  }, 120_000)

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
const languagesTemplate = async (nuxt: Nuxt): Promise<string> => {
  const template = nuxt.options.build.templates.find((entry) => entry.filename === 'druxt/languages.mjs')!
  return (template.getContents as (data: unknown) => Promise<string>)({ nuxt, app: {}, options: {} })
}

// 0.26.0 gave the app the site's default language, read from Drupal. On a site with every language under a prefix,
// no language is served with none, so the list has to say which one is the default.
describe('the languages the core module gives the app', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('marks the default language, which has a prefix when every language has one', async () => {
    stubLanguages('https://prefixed.test', { en: 'en', es: 'es' })
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/core-module'),
      ready: true,
      overrides: { druxt: { baseUrl: 'https://prefixed.test' } } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    expect(await languagesTemplate(nuxt)).toBe('export const languages = [{"langcode":"en","prefix":"en","default":true},{"langcode":"es","prefix":"es"}]\n')
  }, 120_000)
})

// Core's read of the languages asks for the decoupled settings first, and @druxt/site asks for them after it.
describe('a build whose Drupal leaves the decoupled settings unanswered', () => {
  const timeout = buildRead.timeout
  afterEach(() => {
    buildRead.timeout = timeout
    vi.unstubAllGlobals()
  })

  it('waits for them once while its modules are set up, and asks again after that', async () => {
    const baseUrl = 'https://settings-held.test'
    stubLanguages(baseUrl, { en: '', es: 'es' })
    const answering = globalThis.fetch
    let asked = 0
    vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
      if (new URL(input).pathname !== '/jsonapi/decoupled/settings') return answering(input, init)
      asked++
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
      })
    }))
    buildRead.timeout = 200
    const options = { baseUrl, endpoint: '/jsonapi' } as DruxtOptions
    const reads: Array<{ status: string, asked: number }> = []
    const read = async () => {
      const { status } = await readBuildDecoupledSettings(options)
      reads.push({ status, asked })
    }
    const nuxt = await loadNuxt({
      cwd: join(root, 'test/unit/fixtures/anchors'),
      ready: true,
      // The second module reads the settings in its setup, as @druxt/site does, and again once every module is set up.
      overrides: { modules: [core, async (_options: unknown, nuxt: Nuxt) => {
        await read()
        nuxt.hook('ready', read)
      }], druxt: options } as Record<string, unknown>,
    })
    loaded.push(nuxt)
    expect(reads).toEqual([{ status: 'unreachable', asked: 1 }, { status: 'unreachable', asked: 2 }])
  }, 120_000)
})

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

  it('proxies a prefix outside ASCII as written and as a request writes it', async () => {
    expect(await proxied('https://outside-ascii.test', { en: '', fr: 'français' })).toEqual(['/jsonapi/**', '/français/jsonapi/**', '/fran%C3%A7ais/jsonapi/**'])
  }, 120_000)

  it('proxies a prefix written partly percent-encoded, or with a stray percent sign, in both spellings', async () => {
    expect(await proxied('https://partly-encoded.test', { en: '', fr: 'français-%C3%A9', de: '50%' })).toEqual([
      '/jsonapi/**',
      '/français-%C3%A9/jsonapi/**',
      '/fran%C3%A7ais-%C3%A9/jsonapi/**',
      '/50%/jsonapi/**',
      '/50%25/jsonapi/**',
    ])
  }, 120_000)

  it('proxies a prefix with a character a URL reserves once, as the one path segment it is', async () => {
    expect(await proxied('https://reserved.test', { en: '', fr: 'a%23b' })).toEqual(['/jsonapi/**', '/a%23b/jsonapi/**'])
  }, 120_000)
})

// 0.26.0 built with the `prefixes` option alone when Drupal did not answer. The client has the option's map either
// way, so a build with no routes or proxied paths for it would ask Drupal under prefixes the site does not serve.
describe('the core module, when Drupal cannot be read and druxt.prefixes names the languages', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('proxies and lists the languages the option names, with one warning and no refusal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const written: string[] = []
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
    try {
      const nuxt = await loadNuxt({
        cwd: join(root, 'test/unit/fixtures/core-module'),
        ready: true,
        overrides: { druxt: { baseUrl: 'https://drupal-away.test', prefixes: { en: '', es: 'espanol' }, proxy: { api: true } } } as Record<string, unknown>,
      })
      loaded.push(nuxt)
      const proxied = (nuxt.options as unknown as { _druxtProxy?: string[] })._druxtProxy || []
      expect(proxied.filter((path) => path.endsWith('/jsonapi/**'))).toEqual(['/jsonapi/**', '/espanol/jsonapi/**'])
      // The app's languages, from the same read.
      const template = nuxt.options.build.templates.find((entry) => entry.filename === 'druxt/languages.mjs')!
      const contents = await (template.getContents as (data: unknown) => Promise<string>)({ nuxt, app: {}, options: {} })
      const languages = JSON.parse(/^export const languages = (.*)$/m.exec(contents)![1]!) as unknown[]
      expect(languages).toMatchObject([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'espanol' }])
      expect(languages).toHaveLength(2)
      const warnings = written.filter((line) => line.includes('languages could not be read'))
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('druxt.prefixes')
      expect(written.some((line) => line.includes('DRUXT_E01008'))).toBe(false)
    } finally {
      stderr.mockRestore()
      stdout.mockRestore()
    }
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

describe('the core module\'s options', () => {
  // 1.x merged the options given with the module's entry under the root block: `{ ...moduleOptions, ...druxt }`.
  it('takes an option given with the module\'s entry in modules, and the root druxt block\'s where both set one', async () => {
    // The fixture gives `endpoint`, `proxy.files`, a header and `static.routes` in both places, and the rest inline.
    const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/core-inline'), ready: true, overrides: { _prepare: true } as Record<string, unknown> })
    loaded.push(nuxt)
    const config = nuxt.options.runtimeConfig.public.druxt as { endpoint?: string, proxy?: Record<string, unknown>, headers?: Record<string, string>, static?: { routes?: string[] } }
    // The root block wins where both set a key, at any depth, and a list is the root block's whole.
    expect(config.endpoint).toBe('/root')
    expect(config.proxy).toMatchObject({ api: true, files: 'root.test' })
    expect(config.headers).toEqual({ 'X-Inline': 'yes', 'X-Both': 'root' })
    expect(config.static?.routes).toEqual(['node--root'])
    // The routes follow: the JSON:API under the root block's endpoint, and the files of the site it names.
    const routes = nuxt.options.serverHandlers.map((handler) => handler.route)
    expect(routes).toEqual(expect.arrayContaining(['/root/**', '/sites/root.test/files/**']))
    expect(routes.filter((route) => route?.startsWith('/inline') || route?.includes('inline.test'))).toEqual([])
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
