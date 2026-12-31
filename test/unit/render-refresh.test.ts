import { fileURLToPath } from 'node:url'
import { createApp, createRouter, defineEventHandler, deleteCookie, getRequestHeader, setCookie, toWebHandler } from 'h3'
import type { EventHandler, H3Event } from 'h3'
import { build } from 'vite'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE_URL, json, userSessions } from './fake-drupal'

const config = {
  app: { baseURL: '/' },
  druxt: { auth: { clientSecret: '' } },
  public: { druxt: { baseUrl: BASE_URL, endpoint: '/jsonapi', proxy: { api: true }, auth: { clientId: 'site', session: true } as Record<string, unknown> } },
}
vi.mock('#imports', () => ({ useRuntimeConfig: () => config }))

type Plugin = { setup: (nuxtApp: unknown) => Promise<unknown> }
interface CookieOptions { decode: (value: string) => unknown, path: string, httpOnly: boolean }

/** Nuxt's composables for the render that calls the plugin now. */
const app = globalThis as unknown as { renderRefreshApp?: Record<string, unknown> }
let plugin: Plugin

// The app's server code and the site's server routes are two bundles, so each has its own copy of what both import. The
// plugin is bundled here as the first, and the routes are imported as they are.
beforeAll(async () => {
  const names = ['useCookie', 'useRequestEvent', 'useRouter', 'useRuntimeConfig', 'useState']
  const stubs: Record<string, string> = {
    '#app': ['export const defineNuxtPlugin = (plugin) => plugin', ...names.map((name) => `export const ${name} = (...args) => globalThis.renderRefreshApp.${name}(...args)`)].join('\n'),
    '#druxt/languages': 'export const languages = []',
  }
  const output = await build({
    configFile: false,
    logLevel: 'silent',
    define: { 'import.meta.prerender': 'false', 'import.meta.server': 'true', 'import.meta.client': 'false', 'import.meta.dev': 'false' },
    plugins: [{
      name: 'app-stubs',
      enforce: 'pre',
      resolveId: (id) => (id in stubs ? `\0${id}` : undefined),
      load: (id) => stubs[id.slice(1)],
    }],
    ssr: { noExternal: true },
    build: { ssr: fileURLToPath(new URL('../../packages/core/src/runtime/plugins/druxt.ts', import.meta.url)), write: false, minify: false, rollupOptions: { output: { codeSplitting: false } } },
  })
  const { output: [chunk] } = output as unknown as { output: [{ code: string }] }
  plugin = ((await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`)) as { default: Plugin }).default
}, 60_000)

/** A server render, as Nuxt makes one: the plugin runs, then the page renders, and the cookies that changed are written. */
const render = (ends: 'app:rendered' | 'app:error') => defineEventHandler(async (event: H3Event) => {
  // Nuxt calls a hook's functions in the order they were added.
  const hooks: Record<string, Array<() => void>> = {}
  const hook = (name: string, run: () => void) => { (hooks[name] ||= []).push(run) }
  // The browser's cookies as they were sent, which each cookie's own options decode.
  const sent = Object.fromEntries((getRequestHeader(event, 'cookie') || '').split('; ').map((cookie) => cookie.split('='))) as Record<string, string | undefined>
  app.renderRefreshApp = {
    // As Nuxt's own: a cookie is written once the page has rendered or failed, and only when its value changed.
    useCookie: (name: string, options: CookieOptions) => {
      const before = sent[name] === undefined ? undefined : options.decode(sent[name])
      const cookie = { value: before }
      const write = () => {
        if (cookie.value === before) return
        if (cookie.value == null) deleteCookie(event, name, { path: options.path })
        else setCookie(event, name, String(cookie.value), { path: options.path, httpOnly: options.httpOnly })
      }
      hook('app:rendered', write)
      hook('app:error', write)
      return cookie
    },
    useRequestEvent: () => event,
    useRuntimeConfig: () => config,
    useState: () => ({ value: null }),
  }
  await plugin.setup({ hook })
  for (const run of hooks[ends] || []) run()
  return 'page'
})

/** The site, with its page and its session routes. */
const site = async () => {
  const route = async (file: 'token' | 'logout' | 'session') => (await import(`../../packages/core/src/runtime/server/routes/${file}.ts`)).default as EventHandler
  return toWebHandler(createApp({ onError: () => {} }).use(createRouter()
    .get('/', render('app:rendered'))
    .get('/broken', render('app:error'))
    .post('/api/_druxt/auth/token', await route('token'))
    .post('/api/_druxt/auth/session', await route('session'))
    .post('/api/_druxt/auth/logout', await route('logout'))))
}

let browsers = 0

/** A signed-in browser on the site: it keeps the cookies each answer sets, and sends them with the next request. */
const browser = (handle: Awaited<ReturnType<typeof site>>) => {
  // Each browser has a session of its own, as a refresh is shared for a while after it ends.
  const user = `user${browsers += 1}`
  const jar = new Map(Object.entries({
    access_token: `${user}-access-1`, refresh_token: `${user}-refresh-1`, client_id: 'site', expires_at: '1000', session: '1000',
  }).map(([name, value]) => [`druxt.auth.${name}`, value]))
  const ask = async (path: string, body?: Record<string, string>) => {
    const response = await handle(new Request(`http://site.test${path}`, {
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      headers: { 'content-type': 'application/json', 'host': 'site.test', 'cookie': [...jar].map(([name, value]) => `${name}=${value}`).join('; ') },
    }))
    const set = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]!)
    for (const cookie of set) {
      const [name, value] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)]
      if (value) jar.set(name, value)
      else jar.delete(name)
    }
    return { status: response.status, set }
  }
  return {
    user,
    jar,
    render: (path = '/') => ask(path),
    signOut: () => ask('/api/_druxt/auth/logout', {}),
    refresh: () => ask('/api/_druxt/auth/token', { grant_type: 'refresh_token' }),
    signIn: (username: string) => ask('/api/_druxt/auth/token', { grant_type: 'password', username, password: 'sesame' }),
    openSession: (username: string) => ask('/api/_druxt/auth/session', { username, password: 'sesame' }),
  }
}

/** A Drupal that answers a refresh, or the read of the signed-in user, when the test says so. */
const backend = (holds: 'refresh' | 'user' = 'refresh') => {
  const waiting: Array<(answer?: Response) => void> = []
  const held = (answer: Response) => new Promise<Response>((resolve) => waiting.push((other) => resolve(other || answer)))
  const tokens = (user: string, n: number) => json({ token_type: 'Bearer', access_token: `${user}-access-${n}`, refresh_token: `${user}-refresh-${n}`, expires_in: 300 })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url.endsWith('/oauth/userinfo')) return holds === 'user' ? held(json({ sub: '1' })) : json({ sub: '1' })
    const form = new URLSearchParams(String(init.body))
    if (form.get('grant_type') === 'password') return tokens(form.get('username')!, 1)
    const answer = tokens(form.get('refresh_token')!.split('-')[0]!, 2)
    return holds === 'refresh' ? held(answer) : answer
  }))
  return {
    /** Takes the answers held so far, to give them later than the next ones. */
    take: () => waiting.splice(0),
    asked: () => vi.waitFor(() => expect(waiting.length).toBeGreaterThan(0)),
    answer: (other?: Response) => { for (const resolve of waiting.splice(0)) resolve(other) },
  }
}

// A server render refreshes the session itself, and its page brings the new cookies. The visitor can sign out, or in as
// someone else, in another tab before that page arrives.
describe('a server render that refreshes the session', () => {
  let handle: Awaited<ReturnType<typeof site>>
  beforeEach(async () => { handle = await site() })
  afterEach(() => {
    vi.unstubAllGlobals()
    delete app.renderRefreshApp
  })

  it.each(['/', '/broken'])('sets the new session\'s cookies with the page at %s', async (path) => {
    const drupal = backend()
    const { user, jar, render } = browser(handle)
    const page = render(path)
    await drupal.asked()
    drupal.answer()
    expect((await page).set).toHaveLength(4)
    expect(Object.fromEntries(jar)).toMatchObject({ 'druxt.auth.access_token': `${user}-access-2`, 'druxt.auth.refresh_token': `${user}-refresh-2`, 'druxt.auth.client_id': 'site' })
    expect(Number(jar.get('druxt.auth.session'))).toBeGreaterThan(Date.now())
  })

  it('clears the session\'s cookies when Drupal refuses the refresh', async () => {
    const drupal = backend()
    const { jar, render } = browser(handle)
    const page = render()
    await drupal.asked()
    drupal.answer(json({ error: 'invalid_grant' }, 400))
    await page
    expect([...jar.keys()]).toEqual([])
  })

  it.each(['/', '/broken'])('sets no cookie with the page at %s once the visitor has signed out while Drupal was asked', async (path) => {
    const drupal = backend()
    const { jar, render, signOut } = browser(handle)
    const page = render(path)
    await drupal.asked()
    expect((await signOut()).status).toBe(204)
    drupal.answer()
    expect((await page).set).toEqual([])
    expect([...jar.keys()]).toEqual([])
  })

  it('sets no cookie once the visitor has signed out after Drupal\'s answer, while the page still renders', async () => {
    const drupal = backend('user')
    const { jar, render, signOut } = browser(handle)
    const page = render()
    await drupal.asked()
    await signOut()
    drupal.answer()
    expect((await page).set).toEqual([])
    expect([...jar.keys()]).toEqual([])
  })

  it.each([
    ['answers', undefined],
    ['refuses', () => json({ error: 'invalid_grant' }, 400)],
  ])('leaves the cookies of a newer sign-in alone when Drupal %s the refresh late', async (_name, answer) => {
    const drupal = backend()
    const { jar, render, signIn } = browser(handle)
    const page = render()
    await drupal.asked()
    expect((await signIn('other')).status).toBe(200)
    const newer = Object.fromEntries(jar)
    expect(newer).toMatchObject({ 'druxt.auth.access_token': 'other-access-1', 'druxt.auth.refresh_token': 'other-refresh-1' })
    drupal.answer(answer?.())
    expect((await page).set).toEqual([])
    expect(Object.fromEntries(jar)).toEqual(newer)
  })

  // Drupal takes a refresh token once. The browser's own refresh is then refused, and the page brings the session back.
  it('sets the new session\'s cookies when Drupal refuses the browser\'s own refresh of the same session meanwhile', async () => {
    const drupal = backend()
    const { user, jar, render, refresh } = browser(handle)
    const page = render()
    await drupal.asked()
    const [answer] = drupal.take()
    const refused = refresh()
    await drupal.asked()
    drupal.answer(json({ error: 'invalid_grant' }, 400))
    expect((await refused).status).toBe(400)
    expect([...jar.keys()]).toEqual([])
    answer!()
    await page
    expect(jar.get('druxt.auth.access_token')).toBe(`${user}-access-2`)
  })

  it('keeps the refreshed session when another browser signs out', async () => {
    const drupal = backend()
    const [mine, theirs] = [browser(handle), browser(handle)]
    const page = mine.render()
    await drupal.asked()
    await theirs.signOut()
    drupal.answer()
    await page
    expect(mine.jar.get('druxt.auth.access_token')).toBe(`${mine.user}-access-2`)
  })
})

// The tokens change with the page, not with an answer of the token route. A sign-in that waits on Drupal still follows
// them: the browser's next sign-in is sent with the new ones, and is the same browser's.
describe('a server render that refreshes the session while a sign-in waits on Drupal\'s login', () => {
  const { auth } = config.public.druxt
  let handle: Awaited<ReturnType<typeof site>>
  let release: (() => void) | undefined
  beforeEach(async () => { handle = await site() })
  afterEach(() => {
    config.public.druxt.auth = auth
    vi.unstubAllGlobals()
    delete app.renderRefreshApp
  })

  /**
   * A Drupal whose first login waits until it is released, and then fails. It answers every other request.
   *
   * @param refuses - Whether it refuses the browser's tokens.
   */
  const drupal = (refuses = false) => {
    const { routes } = userSessions({ other: { pass: 'sesame' } })
    const held = new Promise<void>((resolve) => { release = resolve })
    const login = vi.fn(async (call: { url: string, method: string, headers: Record<string, string>, body: unknown }) => {
      if (login.mock.calls.length > 1) return (routes['POST /user/login'] as (from: typeof call) => Response)(call)
      await held
      return json({}, 503)
    })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (url.includes('/user/login')) return login({ url, method: 'POST', headers: { ...init.headers as Record<string, string> }, body: init.body })
      if (url.endsWith('/oauth/userinfo')) return refuses ? json({}, 401) : json({ sub: '1' })
      const form = new URLSearchParams(String(init.body))
      if (refuses && form.get('grant_type') === 'refresh_token') return json({ error: 'invalid_grant' }, 400)
      const [user, n] = form.get('grant_type') === 'password' ? ['other', 1] : [form.get('refresh_token')!.split('-')[0]!, Number(form.get('refresh_token')!.split('-')[2]) + 1]
      return json({ token_type: 'Bearer', access_token: `${user}-access-${n}`, refresh_token: `${user}-refresh-${n}`, expires_in: 0 })
    })
    return { login }
  }

  describe.each<[string, Record<string, unknown>, 'signIn' | 'openSession']>([
    ['auth.passwordSession', { passwordSession: true }, 'signIn'],
    ['auth.credentials', { credentials: true }, 'openSession'],
  ])('with %s', (_name, options, next) => {
    beforeEach(() => { config.public.druxt.auth = { ...auth, ...options } })

    it.each([1, 2])('leaves the cookies of the browser\'s own newer sign-in alone after %i renders', async (renders) => {
      const { login } = drupal()
      const visitor = browser(handle)
      const late = visitor[next]('other')
      await vi.waitFor(() => expect(login).toHaveBeenCalledTimes(1))
      for (let n = 1; n <= renders; n += 1) await visitor.render()
      expect(visitor.jar.get('druxt.auth.refresh_token')).toBe(`${visitor.user}-refresh-${renders + 1}`)
      expect((await visitor[next]('other')).status).toBeLessThan(300)
      const kept = Object.fromEntries(visitor.jar)
      expect(kept['druxt.auth.logout_token']).toBe('logout-1')
      release!()
      expect(await late).toEqual({ status: 503, set: [] })
      expect(Object.fromEntries(visitor.jar)).toEqual(kept)
    })

    it.each(['refresh_token', 'access_token'])('leaves the cookies of the browser\'s own newer sign-in alone after a render whose %s Drupal refused', async (held) => {
      const { login } = drupal(true)
      const visitor = browser(handle)
      if (held === 'access_token') visitor.jar.delete('druxt.auth.refresh_token')
      const late = visitor[next]('other')
      await vi.waitFor(() => expect(login).toHaveBeenCalledTimes(1))
      await visitor.render()
      expect([...visitor.jar.keys()]).toEqual([])
      expect((await visitor[next]('other')).status).toBeLessThan(300)
      const kept = Object.fromEntries(visitor.jar)
      release!()
      expect(await late).toEqual({ status: 503, set: [] })
      expect(Object.fromEntries(visitor.jar)).toEqual(kept)
    })

    it('clears the browser\'s session when only a render refreshed it', async () => {
      const { login } = drupal()
      const [visitor, other] = [browser(handle), browser(handle)]
      const late = visitor[next]('other')
      await vi.waitFor(() => expect(login).toHaveBeenCalledTimes(1))
      await visitor.render()
      // Another browser's render and sign-in are not this browser's.
      await other.render()
      expect((await other[next]('other')).status).toBeLessThan(300)
      release!()
      expect((await late).status).toBe(503)
      expect([...visitor.jar.keys()]).toEqual([])
    })
  })
})
