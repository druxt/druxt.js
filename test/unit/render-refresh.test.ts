import { fileURLToPath } from 'node:url'
import { createApp, createRouter, defineEventHandler, deleteCookie, getRequestHeader, setCookie, toWebHandler } from 'h3'
import type { EventHandler, H3Event } from 'h3'
import { build } from 'vite'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE_URL, SESSION_COOKIE, drupal as fakeDrupal, json, requested, userSessions } from './fake-drupal'
import type { Call } from './fake-drupal'

const config = {
  app: { baseURL: '/' },
  druxt: { auth: { clientSecret: '' } },
  public: { druxt: { baseUrl: BASE_URL, endpoint: '/jsonapi', proxy: { api: true }, auth: { clientId: 'site', session: true } as Record<string, unknown> } },
}
vi.mock('#imports', () => ({ useRuntimeConfig: () => config }))
vi.mock('nitropack/runtime', () => ({ defineNitroPlugin: (plugin: unknown) => plugin }))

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
  const hooks: Record<string, Array<() => void | Promise<void>>> = {}
  const hook = (name: string, run: () => void | Promise<void>) => { (hooks[name] ||= []).push(run) }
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
  for (const run of hooks[ends] || []) await run()
  return 'page'
})

/**
 * The site, with its page and its session routes.
 *
 * @param joined - Whether the server's own plugin runs for each request, as it does on a site. Without it, the page and
 *   the routes refresh apart, as they do in two server processes.
 */
const site = async (joined = true) => {
  const requests: Array<(event: H3Event) => void> = []
  if (joined) {
    const { default: server } = await import('../../packages/core/src/runtime/server/plugins/session')
    server({ hooks: { hook: (_name: string, run: (event: H3Event) => void) => { requests.push(run) } } } as never)
  }
  const route = async (file: 'token' | 'logout' | 'session') => (await import(`../../packages/core/src/runtime/server/routes/${file}.ts`)).default as EventHandler
  return toWebHandler(createApp({ onError: () => {}, onRequest: (event) => { for (const run of requests) run(event) } }).use(createRouter()
    .get('/', render('app:rendered'))
    .get('/broken', render('app:error'))
    // A page that sets a cookie of its own.
    .get('/seen', defineEventHandler((event) => {
      setCookie(event, 'seen', 'yes')
      return render('app:rendered')(event)
    }))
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

  // Drupal takes a refresh token once. In two server processes the browser's own refresh is then refused, and the page
  // brings the session back.
  it('sets the new session\'s cookies when Drupal refuses the browser\'s own refresh of the same session meanwhile', async () => {
    handle = await site(false)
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

/**
 * A Drupal that takes each refresh token once, as Simple OAuth does, with its JSON login and logout.
 *
 * It signs `editor` in, and answers each refresh after a moment. A refresh token in `revoked` is refused.
 */
const spending = () => {
  // Each test has tokens of its own, as a refresh is shared for a while after it ends.
  const user = `user${browsers += 1}`
  const sessions = userSessions({ editor: { pass: 'sesame' } })
  const valid = new Map<string, string>()
  const revoked = new Set<string>()
  const live = new Set<string>()
  const gate: { down?: boolean, logout?: () => Promise<void> } = {}
  let issued = 0
  const issue = () => {
    const [access, refresh] = [`${user}-access-${++issued}`, `${user}-refresh-${issued}`]
    live.add(access)
    valid.set(refresh, access)
    return json({ token_type: 'Bearer', access_token: access, refresh_token: refresh, expires_in: 300 })
  }
  const fake = fakeDrupal({
    ...sessions.routes,
    'POST /user/logout': async (call: Call) => {
      await gate.logout?.()
      return (sessions.routes['POST /user/logout'] as (call: Call) => Response)(call)
    },
    'GET /oauth/userinfo': ({ headers }: Call) => (live.has(String(headers.Authorization).slice(7)) ? json({ sub: '1' }) : json({}, 401)),
    'POST /oauth/token': async ({ body }: Call) => {
      const form = new URLSearchParams(String(body))
      if (form.get('grant_type') === 'password') return issue()
      const token = String(form.get('refresh_token'))
      if (gate.down) return json({}, 503)
      const taken = valid.delete(token) && !revoked.has(token)
      await new Promise((resolve) => setTimeout(resolve, 5))
      return taken ? issue() : json({ error: 'invalid_grant', error_description: 'The refresh token is invalid.' }, 400)
    },
  }, { follows: true })
  vi.stubGlobal('fetch', fake.fetch)
  const count = (path: string) => requested(fake.calls).filter((call) => call.startsWith(`POST ${path}`)).length
  return { ...sessions, user, revoked, live, gate, refreshes: () => count('/oauth/token') - 1, logouts: () => count('/user/logout') }
}

const LOGOUT_TOKEN = 'druxt.auth.logout_token'

// Tabs of one browser can refresh its session in two ways at once: a page load does in its server render, and a save
// does through the token route. Drupal takes the refresh token once, whichever asks first.
describe.each<[string, Record<string, unknown>]>([
  ['the server', { session: true }],
  ['the browser', { session: false, password: true }],
])('a server render and the token route that refresh one session, with the tokens held by %s', (_holder, options) => {
  const { auth } = config.public.druxt
  let handle: Awaited<ReturnType<typeof site>>
  beforeEach(async () => {
    vi.resetModules()
    config.public.druxt.auth = { ...auth, ...options, passwordSession: true }
    handle = await site()
  })
  afterEach(() => {
    config.public.druxt.auth = auth
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete app.renderRefreshApp
  })

  /** A browser signed in beside a Drupal session, whose access token has expired. `tab` sends with the cookies of now. */
  const signedIn = async () => {
    const jar = new Map<string, string>()
    const send = async (path: string, body?: Record<string, string>, cookies = new Map(jar)) => {
      const response = await handle(new Request(`http://site.test${path}`, {
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        headers: { 'content-type': 'application/json', 'host': 'site.test', 'cookie': [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') },
      }))
      const answer = response.headers.get('content-type')?.includes('json') ? await response.json() as Record<string, string> : {}
      const set = response.headers.getSetCookie()
      for (const cookie of set) {
        const [pair = '', ...attributes] = cookie.split(';')
        const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]
        if (value && !attributes.some((attribute) => /max-age=0/i.test(attribute))) jar.set(name, value)
        else jar.delete(name)
      }
      return { status: response.status, answer, set }
    }
    /** Keeps the tokens the browser was answered, as the client does when it has them. */
    const store = ({ access_token: access, refresh_token: refresh }: Record<string, string>) => {
      if (access) jar.set('druxt.auth.access_token', access)
      if (refresh) jar.set('druxt.auth.refresh_token', refresh)
    }
    const signIn = async () => {
      const { status, answer } = await send('/api/_druxt/auth/token', { grant_type: 'password', username: 'editor', password: 'sesame' })
      expect(status).toBe(200)
      store(answer)
      jar.set('druxt.auth.expires_at', '1000')
    }
    await signIn()
    // One browser's tabs send the cookies it has as each request starts, so a tab can hold on to older ones.
    const tab = (cookies = new Map(jar)) => ({
      reload: (path = '/') => send(path, undefined, cookies),
      refresh: async () => {
        const result = await send('/api/_druxt/auth/token', { grant_type: 'refresh_token', refresh_token: cookies.get('druxt.auth.refresh_token')! }, cookies)
        store(result.answer)
        // Once Drupal refuses them, the client forgets the tokens it still holds.
        if (!options.session && result.status === 400 && jar.get('druxt.auth.refresh_token') === cookies.get('druxt.auth.refresh_token')) {
          for (const name of ['access_token', 'refresh_token', 'expires_at']) jar.delete(`druxt.auth.${name}`)
        }
        return result
      },
    })
    return { jar, tab, signIn, signOut: () => send('/api/_druxt/auth/logout', {}) }
  }

  /** Asserts that the browser has the tokens Drupal issued last, and its Drupal session. */
  const expectSignedIn = (jar: Map<string, string>, number: number, { open, user }: ReturnType<typeof spending>) => {
    expect(Object.fromEntries(jar)).toMatchObject({ 'druxt.auth.access_token': `${user}-access-${number}`, 'druxt.auth.refresh_token': `${user}-refresh-${number}` })
    expect([...open.keys()]).toEqual([jar.get(SESSION_COOKIE)])
    expect(jar.has(LOGOUT_TOKEN)).toBe(true)
  }

  it.each<[string, Array<'reload' | 'refresh'>]>([
    ['a reload, then a save', ['reload', 'refresh']],
    ['a save, then a reload', ['refresh', 'reload']],
    ['a reload, a save and a reload', ['reload', 'refresh', 'reload']],
  ])('ask Drupal once for %s, and both stay signed in', async (_name, kinds) => {
    const drupal = spending()
    const { refreshes, logouts } = drupal
    const { jar, tab } = await signedIn()
    const tabs = kinds.map((kind) => ({ kind, ...tab() }))
    const results = await Promise.all(tabs.map(async ({ kind, ...sent }, index) => {
      // The requests overlap, and start in this order.
      await new Promise((resolve) => setTimeout(resolve, index))
      return sent[kind]()
    }))
    expect(results.map(({ status }) => status)).toEqual(kinds.map(() => 200))
    expect([refreshes(), logouts()]).toEqual([1, 0])
    expectSignedIn(jar, 2, drupal)
  })

  // A browser loads one address in several tabs one after another. Each load has the cookies from when it was asked for.
  it('give the new session to page loads of one address that reach the site one after another', async () => {
    const drupal = spending()
    const { refreshes } = drupal
    const { jar, tab } = await signedIn()
    const tabs = Array.from({ length: 5 }, () => tab())
    const clock = vi.spyOn(Date, 'now')
    const now = 1_000_000_000_000
    for (const [index, { reload }] of tabs.entries()) {
      clock.mockReturnValue(now + index * 7_000)
      const { set } = await reload()
      expect(set.some((cookie) => cookie.startsWith(`druxt.auth.access_token=${drupal.user}-access-2`))).toBe(true)
    }
    expect(refreshes()).toBe(1)
    expectSignedIn(jar, 2, drupal)
  })

  it('give a late page load the newest session, when it was refreshed twice since', async () => {
    const drupal = spending()
    const { refreshes } = drupal
    const { jar, tab } = await signedIn()
    const late = tab()
    await tab().refresh()
    jar.set('druxt.auth.expires_at', '1000')
    await tab().reload()
    await late.reload()
    expect(refreshes()).toBe(2)
    expectSignedIn(jar, 3, drupal)
  })

  it.each([['a page load', 'reload'], ['a save', 'refresh']] as const)('leave the newer session in the browser when Drupal refuses %s that comes too late for the kept answer', async (_name, kind) => {
    const drupal = spending()
    const { logouts } = drupal
    const { jar, tab } = await signedIn()
    const late = tab()
    await tab().reload()
    const kept = [...jar]
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 45_000)
    const { status, set } = await late[kind]()
    if (kind === 'refresh') expect(status).toBe(options.session ? 409 : 400)
    expect(set).toEqual([])
    expect([...jar]).toEqual(kept)
    expect(logouts()).toBe(0)
    expectSignedIn(jar, 2, drupal)
  })

  it('give a page load none of the new tokens once the visitor has signed out', async () => {
    const { open } = spending()
    const { jar, tab, signOut } = await signedIn()
    const late = tab()
    await tab().reload()
    expect((await signOut()).status).toBe(204)
    for (const name of [...jar.keys()]) jar.delete(name)
    expect((await late.reload()).set).toEqual([])
    expect([[...jar.keys()], open.size]).toEqual([[], 0])
  })

  // Left open, the Drupal session would go on signing the visitor in to Drupal's own pages on the site.
  describe('when Drupal refuses the page load its refresh', () => {
    /** A browser whose tokens Drupal has revoked. */
    const revokedIn = async () => {
      const drupal = spending()
      const visitor = await signedIn()
      drupal.revoked.add(`${drupal.user}-refresh-1`)
      drupal.live.clear()
      return { ...drupal, ...visitor }
    }

    it.each(['/', '/broken'])('end the Drupal session with the page at %s, and clear its cookies', async (path) => {
      const { jar, tab, open, logouts } = await revokedIn()
      expect((await tab().reload(path)).status).toBe(200)
      expect([logouts(), open.size]).toEqual([1, 0])
      expect([...jar.keys()]).toEqual([])
    })

    it('end the Drupal session of a sign-in with no refresh token too', async () => {
      const { jar, tab, open } = await revokedIn()
      jar.delete('druxt.auth.refresh_token')
      await tab().reload()
      expect(open.size).toBe(0)
      expect([...jar.keys()]).toEqual([])
    })

    it('clear the cookies of the Drupal session when Drupal does not end it', async () => {
      const { jar, tab, gate, logouts } = await revokedIn()
      gate.logout = () => Promise.reject(new TypeError('fetch failed'))
      await tab().reload()
      expect(logouts()).toBe(1)
      expect([...jar.keys()]).toEqual([])
    })

    it.each<[string, Array<'reload' | 'refresh'>]>([
      ['two page loads', ['reload', 'reload']],
      ['a page load and a save', ['reload', 'refresh']],
      ['a save and a page load', ['refresh', 'reload']],
    ])('leave nobody signed in after %s together, and ask Drupal for the tokens once', async (_name, kinds) => {
      const { jar, tab, open, refreshes } = await revokedIn()
      const tabs = kinds.map((kind) => ({ kind, ...tab() }))
      await Promise.all(tabs.map(({ kind, ...sent }) => sent[kind]()))
      expect([refreshes(), open.size]).toEqual([1, 0])
      // The browser's script forgets the tokens it holds itself. The server clears every other cookie.
      expect([...jar.keys()]).toEqual([])
    })

    it('leave a newer sign-in\'s cookies alone when it comes while Drupal ends the session, and set the page\'s own', async () => {
      const { jar, tab, signIn, gate, logouts } = await revokedIn()
      let release = () => {}
      gate.logout = () => new Promise((resolve) => { release = resolve })
      const page = tab().reload('/seen')
      await vi.waitFor(() => expect(logouts()).toBe(1))
      // Drupal has dropped the first session by then, so the sign-in does not wait for it.
      jar.delete(SESSION_COOKIE)
      gate.logout = undefined
      await signIn()
      const newer = Object.fromEntries(jar)
      release()
      expect((await page).set.map((cookie) => cookie.split(';')[0])).toEqual(['seen=yes'])
      expect(Object.fromEntries(jar)).toEqual({ ...newer, seen: 'yes' })
    })

    it('leave the session alone when Drupal fails to answer', async () => {
      const { jar, tab, gate, open, logouts } = await revokedIn()
      gate.down = true
      const kept = [...jar]
      expect((await tab().reload()).set).toEqual([])
      expect([logouts(), open.size]).toEqual([0, 1])
      expect([...jar]).toEqual(kept)
    })
  })
})

// Nothing but its tokens tells this browser from another, so a page load must have both to be given the new ones.
describe('a server render that refreshes tokens the browser holds, with no Drupal session beside them', () => {
  const { auth } = config.public.druxt
  let handle: Awaited<ReturnType<typeof site>>
  beforeEach(async () => {
    vi.resetModules()
    config.public.druxt.auth = { ...auth, session: false }
    handle = await site()
  })
  afterEach(() => {
    config.public.druxt.auth = auth
    vi.unstubAllGlobals()
    delete app.renderRefreshApp
  })

  it.each([
    ['gives a later page load with both tokens the new ones', undefined, 1],
    ['asks Drupal for a page load with another access token', 'another', 2],
  ])('%s', async (_name, access, asked) => {
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(new URL(url).pathname)
      return url.endsWith('/oauth/token') ? json({ token_type: 'Bearer', access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 300 }) : json({ sub: '1' })
    })
    const visitor = browser(handle)
    const sent = new Map(visitor.jar)
    await visitor.render()
    for (const [name, value] of sent) visitor.jar.set(name, value)
    if (access) visitor.jar.set('druxt.auth.access_token', access)
    await visitor.render()
    expect(fetched.filter((path) => path === '/oauth/token')).toHaveLength(asked)
    expect(visitor.jar.get('druxt.auth.refresh_token')).toBe('new-refresh')
  })
})
