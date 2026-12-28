import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_COOKIE, drupal, json, requested, userSessions } from './fake-drupal'
import type { Call } from './fake-drupal'

const state = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  // What the routes logged, at any level.
  logged: [] as string[],
}))

vi.mock('#imports', () => ({ useRuntimeConfig: () => state.config }))
vi.mock('consola', () => {
  const log = (...parts: unknown[]) => { state.logged.push(parts.map(String).join(' ')) }
  const logger = { error: log, warn: log, info: log, log }
  return { consola: { withTag: () => logger } }
})

const SITE = 'http://site.test'
const LOGOUT_TOKEN = 'druxt.auth.logout_token'
// The editor signs in to Drupal and gets a token. The author signs in to Drupal, and the Consumer refuses the grant.
const accounts = { editor: { pass: 'sesame', mail: 'editor@example.com' }, author: { pass: 'lantern' }, guest: { pass: 'pebble', blocked: true } }

/** The runtime config of a site that opens a Drupal session with the password sign-in. */
const config = (auth: Record<string, unknown> = {}, proxy: Record<string, unknown> = {}) => ({
  app: { baseURL: '/' },
  public: { druxt: { baseUrl: 'https://drupal.test', auth: { clientId: 'site', password: true, session: true, passwordSession: true, ...auth } } },
  druxt: { auth: { clientSecret: '' }, proxy: { trustForwarded: false, sessionCookie: '', ...proxy } },
})

/** A Drupal with the accounts above, its session routes, and a token endpoint that takes the editor's password. */
const backend = (routes: Record<string, (call: Call) => Response | Promise<Response>> = {}) => {
  const sessions = userSessions(accounts)
  const fake = drupal({
    ...sessions.routes,
    'POST /oauth/token': (call) => {
      const form = call.body as URLSearchParams
      if (form.get('grant_type') === 'refresh_token') return json({ error: 'invalid_grant', error_description: 'The refresh token is invalid.' }, 401)
      if (form.get('username') === 'editor' && form.get('password') === accounts.editor.pass) {
        return json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })
      }
      return json({ error: 'invalid_grant', error_description: 'The user credentials were incorrect.' }, 400)
    },
    ...routes,
  })
  vi.stubGlobal('fetch', fake.fetch)
  return { ...sessions, calls: fake.calls }
}

/** The site's token, session and sign-out routes, served as Nitro serves them. */
const serve = async () => {
  const token = (await import('../../packages/core/src/runtime/server/routes/token')).default as EventHandler
  const logout = (await import('../../packages/core/src/runtime/server/routes/logout')).default as EventHandler
  const session = (await import('../../packages/core/src/runtime/server/routes/session')).default as EventHandler
  const router = createRouter().post('/api/_druxt/auth/token', token).post('/api/_druxt/auth/logout', logout).post('/api/_druxt/auth/session', session)
  return toWebHandler(createApp({ onError: () => {} }).use(router))
}

/** A browser on the site: it keeps the cookies the site sets, and sends them back. */
const browser = async (cookies: Record<string, string> = {}) => {
  const handle = await serve()
  const jar = new Map(Object.entries(cookies))
  const post = async (path: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    const response = await handle(new Request(`${SITE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'host': 'site.test', 'origin': SITE, ...(cookie ? { cookie } : {}), ...headers },
      body: JSON.stringify(body),
    }), { clientAddress: '203.0.113.9' })
    for (const line of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';').map((part) => part.trim())
      const name = pair.slice(0, pair.indexOf('='))
      if (attributes.some((attribute) => /^max-age=0$/i.test(attribute))) jar.delete(name)
      else jar.set(name, pair.slice(pair.indexOf('=') + 1))
    }
    return response
  }
  const signIn = (username = 'editor', password: string = accounts.editor.pass) => post('/api/_druxt/auth/token', { grant_type: 'password', username, password })
  return { jar, post, signIn }
}

/** The `Set-Cookie` header a response sets a cookie with. */
const setCookieOf = (response: Response, name: string): string | undefined => response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`))

beforeEach(() => {
  // The token route keeps the refresh tokens it has just redeemed, so each test takes the routes afresh.
  vi.resetModules()
  state.config = config()
  state.logged = []
  vi.stubEnv('DRUXT_AUTH_CLIENT_SECRET', '')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('POST /api/_druxt/auth/token, with auth.passwordSession', () => {
  it('opens a Drupal session before the grant, with the fields Drupal names, and keeps its cookie and logout token for the browser', async () => {
    const { calls, open } = backend()
    const { jar, signIn } = await browser()
    const response = await signIn()

    expect(response.status).toBe(200)
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /oauth/token'])
    // The grant names its fields `username` and `password`. Drupal's JSON login names them `name` and `pass`.
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ name: 'editor', pass: accounts.editor.pass })
    // Drupal's cookie is set for the site's host, where the proxy finds it.
    expect(setCookieOf(response, SESSION_COOKIE)).toMatch(/; domain=site\.test; secure; HttpOnly/)
    expect(open.has(jar.get(SESSION_COOKIE)!)).toBe(true)
    // The logout token is the server's alone: no script reads it, and the answer has none.
    expect(setCookieOf(response, LOGOUT_TOKEN)).toMatch(/; HttpOnly/)
    expect(jar.get(LOGOUT_TOKEN)).toBe(open.get(jar.get(SESSION_COOKIE)!)!.logoutToken)
    expect(Object.keys(await response.json() as object).sort()).toEqual(['expires_in', 'token_type'])
  })

  it('asks Drupal for a token alone without auth.passwordSession', async () => {
    state.config = config({ passwordSession: false })
    const { calls } = backend()
    const { jar, signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /oauth/token'])
    expect([...jar.keys()].filter((name) => name === SESSION_COOKIE || name === LOGOUT_TOKEN)).toEqual([])
  })

  it('opens the session as the proxy asks Drupal: under Drupal\'s own host, for the visitor\'s address, with Drupal\'s cookie alone', async () => {
    const { calls } = backend()
    const { signIn } = await browser({ 'theme': 'dark', 'druxt.auth.session': 'on', [SESSION_COOKIE]: 'session-gone' })
    await signIn()
    const { headers } = calls[0]!
    expect(headers).toMatchObject({ 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'site.test', 'x-forwarded-proto': 'http' })
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('host')
    expect(headers.cookie).toBe(`${SESSION_COOKIE}=session-gone`)
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('authorization')
  })

  it('refuses wrong credentials at the session, and never asks for a token', async () => {
    const { calls } = backend()
    const { jar, signIn } = await browser()
    const response = await signIn('editor', 'wrong')
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'drupal_login_refused', message: 'Sorry, unrecognized username or password.' })
    expect(requested(calls)).toEqual(['POST /user/login?_format=json'])
    expect(jar.has(LOGOUT_TOKEN)).toBe(false)
  })

  it('refuses a blocked account with Drupal\'s own status, as any other refusal', async () => {
    const { calls } = backend()
    const { signIn } = await browser()
    const response = await signIn('guest', accounts.guest.pass)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'drupal_login_refused' })
    expect(requested(calls)).toEqual(['POST /user/login?_format=json'])
  })

  it.each([
    ['a page', () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })],
    ['JSON with no account', () => json({ logout_token: 'logout-9' })],
    ['JSON with no logout token', () => json({ current_user: { uid: '2', name: 'editor' } })],
    ['a redirect', () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.test/user/login' } })],
  ])('takes %s from the login path for no session, and asks for no token', async (_name, answer) => {
    const { calls } = backend({ 'POST /user/login': answer })
    const { jar, signIn } = await browser()
    const response = await signIn()
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'server_error', message: 'The Drupal login endpoint did not answer with a session.' })
    expect(requested(calls)).toEqual(['POST /user/login?_format=json'])
    expect(jar.has(LOGOUT_TOKEN)).toBe(false)
  })

  it('refuses a Drupal session that is not its own before the grant, and flags it', async () => {
    const { calls, open } = backend()
    // Someone signed in to Drupal in this browser, outside the site: the site holds no logout token for it.
    open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    const { jar, signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    const response = await signIn()
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'session_in_use', message: 'A Drupal session is already open in this browser. Sign out of it before signing in with credentials.' })
    // No token was asked for, and their session is as it was.
    expect(requested(calls)).toEqual(['POST /user/login?_format=json'])
    expect(open.has('session-theirs')).toBe(true)
    expect(jar.get(SESSION_COOKIE)).toBe('session-theirs')
  })

  it('refuses a session a wrong logout token cannot end, whatever token it holds', async () => {
    const { calls, open } = backend()
    open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    const { signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs', [LOGOUT_TOKEN]: 'logout-stale' })
    expect((await signIn()).status).toBe(409)
    // Drupal's 403 to the logout ended nothing, so the second sign-in met the session again.
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /user/logout?_format=json&token=logout-stale', 'POST /user/login?_format=json'])
    expect(open.has('session-theirs')).toBe(true)
  })

  it('ends a session of its own that is still open, then signs in', async () => {
    const { calls, open } = backend()
    const visitor = await browser()
    await visitor.signIn()
    const first = visitor.jar.get(SESSION_COOKIE)!
    // The visitor left without signing out, and signs in again: the tokens are gone, and the Drupal session is not.
    for (const name of [...visitor.jar.keys()].filter((name) => name.startsWith('druxt.auth.') && name !== LOGOUT_TOKEN)) visitor.jar.delete(name)
    calls.length = 0
    const response = await visitor.signIn()

    expect(response.status).toBe(200)
    expect(requested(calls)).toEqual([
      'POST /user/login?_format=json',
      'POST /user/logout?_format=json&token=logout-1',
      'POST /user/login?_format=json',
      'POST /oauth/token',
    ])
    expect(open.has(first)).toBe(false)
    expect(visitor.jar.get(SESSION_COOKIE)).toBe('session-2')
    expect(visitor.jar.get(LOGOUT_TOKEN)).toBe('logout-2')
  })

  // Drupal's session belongs to the person who signed in before, so a sign-in that is refused here ends it too.
  it.each([
    ['no password, with the session held by the server', true, 'editor', ''],
    ['no user name, with the session held by the server', true, '', 'sesame'],
    ['no password, with the tokens in the browser', false, 'editor', ''],
  ])('ends the session it opened when the next sign-in has %s', async (_name, session, username, password) => {
    state.config = config({ session })
    const { calls, open } = backend()
    const { jar, signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    calls.length = 0
    expect((await signIn(username, password)).status).toBe(400)
    expect(requested(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1'])
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })

  it('leaves a session it did not open as it is when a sign-in has no password', async () => {
    const { calls, open } = backend()
    open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    const { signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await signIn('editor', '')).status).toBe(400)
    expect(calls).toEqual([])
    expect(open.has('session-theirs')).toBe(true)
  })

  it('signs in over a kept logout token whose session has gone, with no logout request', async () => {
    const { calls } = backend()
    const { jar, signIn } = await browser({ [SESSION_COOKIE]: 'session-gone', [LOGOUT_TOKEN]: 'logout-gone' })
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /oauth/token'])
    expect(jar.get(LOGOUT_TOKEN)).toBe('logout-1')
  })

  it('closes the session again when Drupal refuses the grant, and leaves the browser none of it', async () => {
    const { calls, open } = backend()
    const { jar, signIn } = await browser()
    // The author's password is right for Drupal's login, and the Consumer refuses the grant.
    const response = await signIn('author', accounts.author.pass)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_grant', message: 'The user credentials were incorrect.' })
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /oauth/token', 'POST /user/logout?_format=json&token=logout-1'])
    // The session was closed as itself, with the cookie Drupal had just set.
    expect(calls[2]!.headers.cookie).toBe(`${SESSION_COOKIE}=session-1`)
    expect(open.size).toBe(0)
    expect(setCookieOf(response, SESSION_COOKIE)).toBeUndefined()
    expect(setCookieOf(response, LOGOUT_TOKEN)).toBeUndefined()
    expect(jar.has(SESSION_COOKIE)).toBe(false)
  })

  it('closes the session when the token request never reaches Drupal', async () => {
    const { calls, open } = backend({ 'POST /oauth/token': () => { throw new TypeError('fetch failed') } })
    const { jar, signIn } = await browser()
    expect((await signIn()).status).toBe(500)
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /oauth/token', 'POST /user/logout?_format=json&token=logout-1'])
    expect(open.size).toBe(0)
    expect(jar.has(SESSION_COOKIE)).toBe(false)
  })

  it('closes only the session it opened when another sign-in in the browser takes over', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const { calls, open } = backend({
      // The author's grant waits, and is then refused.
      'POST /oauth/token': async (call) => {
        if ((call.body as URLSearchParams).get('username') === 'author') {
          await held
          return json({ error: 'invalid_grant', error_description: 'The user credentials were incorrect.' }, 400)
        }
        return json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })
      },
    })
    const first = await browser()
    const second = await browser()
    const refused = first.signIn('author', accounts.author.pass)
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    // The same browser signs in as the editor meanwhile, in another tab.
    expect((await second.signIn()).status).toBe(200)
    const kept = second.jar.get(SESSION_COOKIE)!
    release()
    const response = await refused

    expect(response.status).toBe(400)
    // The refused sign-in ended its own session, and sent the browser nothing that would end the editor's.
    expect(requested(calls).filter((call) => call.startsWith('POST /user/logout'))).toEqual(['POST /user/logout?_format=json&token=logout-1'])
    expect(open.has(kept)).toBe(true)
    expect(response.headers.getSetCookie().filter((line) => line.startsWith(`${SESSION_COOKIE}=`) || line.startsWith(`${LOGOUT_TOKEN}=`))).toEqual([])
  })

  it('takes a sign-in from the site\'s own pages only, though the browser keeps the tokens', async () => {
    state.config = config({ session: false })
    const { calls } = backend()
    const { signIn, post } = await browser()
    const response = await post('/api/_druxt/auth/token', { grant_type: 'password', username: 'editor', password: accounts.editor.pass }, { origin: 'https://elsewhere.test' })
    expect(response.status).toBe(403)
    expect(calls).toEqual([])
    // The site's own page signs in, and gets the tokens it keeps itself, with the Drupal session beside them.
    const own = await signIn()
    expect(own.status).toBe(200)
    expect(await own.json()).toMatchObject({ access_token: 'access-one' })
    expect(setCookieOf(own, SESSION_COOKIE)).toBeDefined()
  })

  it.each(['', false, 'https://elsewhere.test/user/login', '//elsewhere.test/user/login', 'user/login'])('names auth.drupalLogin when it is %j, no path on Drupal, and asks nothing', async (drupalLogin) => {
    state.config = config({ drupalLogin })
    const { calls } = backend()
    const { signIn } = await browser()
    const response = await signIn()
    expect(response.status).toBe(500)
    expect((await response.json() as { statusMessage: string }).statusMessage).toBe('druxt.auth.drupalLogin is not a path on Drupal.')
    expect(calls).toEqual([])
  })

  it('signs in at the login path the site names', async () => {
    state.config = config({ drupalLogin: '/en/user/login?_format=json' })
    const sessions = userSessions(accounts)
    const { calls } = backend({ 'POST /en/user/login': sessions.routes['POST /user/login'] as (call: Call) => Response })
    const { signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /en/user/login?_format=json', 'POST /oauth/token'])
  })

  it('logs nothing of a sign-in, and answers neither the password nor the logout token', async () => {
    backend()
    const visitor = await browser()
    const answers = [await (await visitor.signIn('editor', 'wrong')).text(), await (await visitor.signIn('author', accounts.author.pass)).text(), await (await visitor.signIn()).text()]
    const secrets = ['wrong', accounts.author.pass, accounts.editor.pass, 'logout-1', 'logout-2', 'session-1', 'session-2']
    expect(state.logged).toEqual([])
    expect(answers.some((answer) => secrets.some((secret) => answer.includes(secret)))).toBe(false)
  })
})

describe('POST /api/_druxt/auth/token, with auth.sessionLogout', () => {
  /** A Drupal with another person's session open in the browser, and a route of the site's that ends any session. */
  const withRoute = (auth: Record<string, unknown> = {}, method = 'POST', route?: (call: Call) => Response) => {
    state.config = config({ sessionLogout: '/site/end-session', ...auth })
    const sessions = backend({
      [`${method} /site/end-session`]: route || ((call) => {
        const id = String(call.headers.cookie || '').split('=')[1]!
        sessions.open.delete(id)
        return new Response(null, { status: 204 })
      }),
    })
    sessions.open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    return sessions
  }

  it('ends a session it did not open through the site\'s route, with the CSRF token core\'s protection wants, then signs in', async () => {
    const { calls, open } = withRoute()
    const { jar, signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)).toEqual([
      'POST /user/login?_format=json',
      'GET /session/token',
      'POST /site/end-session?token=csrf-theirs',
      'POST /user/login?_format=json',
      'POST /oauth/token',
    ])
    // The token is read as the session it ends, and sent in the header a protected route requires, and in the URL.
    expect(calls[1]!.headers.cookie).toBe(`${SESSION_COOKIE}=session-theirs`)
    expect(calls[2]!.headers['x-csrf-token']).toBe('csrf-theirs')
    expect(open.has('session-theirs')).toBe(false)
    expect(jar.get(SESSION_COOKIE)).toBe('session-1')
  })

  // The logout_token module gives an open session the token Drupal's JSON logout reads from its `token` query.
  it('ends a session through Drupal\'s own JSON logout, with the token in the URL where that route reads it', async () => {
    state.config = config({ sessionLogout: '/user/logout?_format=json', csrfToken: '/session/logout/token' })
    const sessions = backend({
      'GET /session/logout/token': (call) => new Response(sessions.open.get(String(call.headers.cookie || '').split('=')[1]!)!.logoutToken),
    })
    sessions.open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    const { jar, signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await signIn()).status).toBe(200)
    expect(requested(sessions.calls).slice(0, 3)).toEqual(['POST /user/login?_format=json', 'GET /session/logout/token', 'POST /user/logout?_format=json&token=logout-theirs'])
    expect(sessions.calls[2]!.headers['x-csrf-token']).toBe('logout-theirs')
    expect(sessions.open.has('session-theirs')).toBe(false)
    expect(jar.get(SESSION_COOKIE)).toBe('session-1')
  })

  it('reads the CSRF token from the path auth.csrfToken names, and reads none for false', async () => {
    const named = withRoute({ csrfToken: '/site/token' })
    const first = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    await first.signIn()
    expect(requested(named.calls)[1]).toBe('GET /site/token')

    vi.resetModules()
    const off = withRoute({ csrfToken: false })
    const second = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await second.signIn()).status).toBe(200)
    expect(requested(off.calls)).toEqual(['POST /user/login?_format=json', 'POST /site/end-session', 'POST /user/login?_format=json', 'POST /oauth/token'])
    expect(Object.keys(off.calls[1]!.headers)).not.toContain('x-csrf-token')
  })

  it('asks the site\'s route with the method auth.sessionLogoutMethod names', async () => {
    const { calls } = withRoute({ sessionLogoutMethod: 'delete' }, 'DELETE')
    const { signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)[2]).toBe('DELETE /site/end-session?token=csrf-theirs')
  })

  it('keeps the refusal when the site\'s route refuses, or leaves the session open', async () => {
    const refusing = withRoute({}, 'POST', () => json({ message: 'Access denied' }, 403))
    const first = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    const response = await first.signIn()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: 'session_in_use' })
    expect(requested(refusing.calls)).toEqual(['POST /user/login?_format=json', 'GET /session/token', 'POST /site/end-session?token=csrf-theirs'])

    vi.resetModules()
    const idle = withRoute({}, 'POST', () => new Response(null, { status: 204 }))
    const second = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await second.signIn()).status).toBe(409)
    expect(requested(idle.calls).at(-1)).toBe('POST /user/login?_format=json')
    expect(idle.open.has('session-theirs')).toBe(true)
  })

  // Drupal gives the same 403 for a session that has gone and for a token that is another session's.
  it('ends another person\'s session through the site\'s route when the kept logout token is of a session that has gone', async () => {
    const { calls, open } = withRoute()
    const { jar, signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs', [LOGOUT_TOKEN]: 'logout-gone' })
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)).toEqual([
      'POST /user/login?_format=json',
      'POST /user/logout?_format=json&token=logout-gone',
      'POST /user/login?_format=json',
      'GET /session/token',
      'POST /site/end-session?token=csrf-theirs',
      'POST /user/login?_format=json',
      'POST /oauth/token',
    ])
    expect(open.has('session-theirs')).toBe(false)
    expect([jar.get(SESSION_COOKIE), jar.get(LOGOUT_TOKEN)]).toEqual(['session-1', 'logout-1'])
  })

  it('refuses the sign-in when neither the kept logout token nor the site\'s route ends the session', async () => {
    const { calls } = withRoute({}, 'POST', () => json({ message: 'Access denied' }, 403))
    const { signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs', [LOGOUT_TOKEN]: 'logout-gone' })
    expect((await signIn()).status).toBe(409)
    expect(requested(calls).at(-1)).toBe('POST /site/end-session?token=csrf-theirs')
  })

  it('sends the visitor\'s session to no other host, whatever auth.sessionLogout names', async () => {
    const { calls } = withRoute({ sessionLogout: 'https://elsewhere.test/end-session' })
    const { signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await signIn()).status).toBe(409)
    expect(calls.filter((call) => !call.url.startsWith('https://drupal.test/'))).toEqual([])
  })
})

describe('POST /api/_druxt/auth/logout, with a Drupal session', () => {
  const signedIn = async () => {
    const sessions = backend()
    const visitor = await browser()
    await visitor.signIn()
    sessions.calls.length = 0
    return { ...sessions, ...visitor }
  }

  it('ends the Drupal session it opened with the kept logout token, and clears both cookies', async () => {
    const { calls, open, jar, post } = await signedIn()
    const response = await post('/api/_druxt/auth/logout')
    expect(response.status).toBe(204)
    expect(requested(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1'])
    expect(calls[0]!.headers.cookie).toBe(`${SESSION_COOKIE}=session-1`)
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })

  it.each([
    ['could not be reached', () => { throw new TypeError('fetch failed') }],
    ['answered 500', () => json({ message: 'The website encountered an unexpected error.' }, 500)],
  ])('signs out and keeps the logout token when Drupal %s, as the session may live on', async (_name, answer) => {
    const { open, jar, post } = await signedIn()
    vi.stubGlobal('fetch', drupal({ 'POST /user/logout': answer }).fetch)
    const response = await post('/api/_druxt/auth/logout')
    expect(response.status).toBe(204)
    // The site's own session is over. The token is the only way back to Drupal's.
    expect([...jar.keys()].sort()).toEqual([SESSION_COOKIE, LOGOUT_TOKEN].sort())
    expect(open.size).toBe(1)
  })

  it('drops the logout token once Drupal says the session is gone', async () => {
    const { open, jar, post } = await signedIn()
    open.clear()
    const response = await post('/api/_druxt/auth/logout')
    expect(response.status).toBe(204)
    expect(jar.has(LOGOUT_TOKEN)).toBe(false)
  })

  // As druxt-auth 0.x, whose late sign-out kept a logout token a newer sign-in had stored.
  it('leaves the session of a newer sign-in alone when Drupal answers the sign-out late', async () => {
    const sessions = userSessions(accounts)
    const logout = (sessions.routes as Record<string, (call: Call) => Response | Promise<Response>>)['POST /user/logout']!
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    let asked = 0
    backend({
      ...sessions.routes,
      // Drupal ends the first session at once, and its answer is slow.
      'POST /user/logout': async (call) => {
        const answer = await logout(call)
        if (!asked++) await held
        return answer
      },
    })
    const { jar, post, signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    const old = jar.get(LOGOUT_TOKEN)
    const late = post('/api/_druxt/auth/logout')
    await vi.waitFor(() => expect(asked).toBe(1))
    // The visitor signs in again in another tab of the browser.
    expect((await signIn()).status).toBe(200)
    const cookies = [...jar]
    expect(jar.get(LOGOUT_TOKEN)).toBeTruthy()
    expect(jar.get(LOGOUT_TOKEN)).not.toBe(old)
    release()
    const response = await late
    expect(response.status).toBe(204)
    expect(response.headers.getSetCookie()).toEqual([])
    expect([...jar]).toEqual(cookies)
    // The newer session's own sign-out clears it.
    expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
    expect([jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([false, false])
  })

  it('asks Drupal nothing for a browser with no logout token', async () => {
    const { calls } = backend()
    const { post } = await browser({ 'druxt.auth.session': 'on', [SESSION_COOKIE]: 'session-theirs' })
    expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
    expect(calls).toEqual([])
  })

  it('names auth.drupalLogout when it is no path on Drupal and there is a session to end, and still signs out of the site', async () => {
    const { calls, jar, post } = await signedIn()
    state.config = config({ drupalLogout: '' })
    const response = await post('/api/_druxt/auth/logout')
    expect(response.status).toBe(500)
    expect((await response.json() as { statusMessage: string }).statusMessage).toBe('druxt.auth.drupalLogout is not a path on Drupal.')
    expect(calls).toEqual([])
    expect(jar.has('druxt.auth.session')).toBe(false)
    expect(jar.has(LOGOUT_TOKEN)).toBe(true)
  })
})

// A server render reads the session's cookies, and clears them when Drupal refuses its refresh. It asks Drupal as
// itself, with no cookie of the browser's, so the Drupal session is never its to end.
describe('the logout token\'s cookie', () => {
  it('is none of the cookies a client clears, so a server render that ends a session leaves the Drupal session to the routes', async () => {
    const { AUTH_STORAGE_KEYS, DruxtClient } = await import('../../packages/client/src')
    const { DRUPAL_LOGOUT_COOKIE } = await import('../../packages/core/src/runtime/server/utils/drupalSession')
    expect(DRUPAL_LOGOUT_COOKIE).toBe(LOGOUT_TOKEN)
    expect(Object.values(AUTH_STORAGE_KEYS)).not.toContain(DRUPAL_LOGOUT_COOKIE)
    // A render's client, on the cookies of a browser with a Drupal session: ending its session removes the tokens alone.
    const cookies = new Map<string, string | number | undefined>([[LOGOUT_TOKEN, 'logout-1'], [SESSION_COOKIE, 'session-1'], [AUTH_STORAGE_KEYS.accessToken, 'access-one'], [AUTH_STORAGE_KEYS.refreshToken, 'refresh-one']])
    const storage = { get: (key: string) => cookies.get(key), set: (key: string, value: string | number | undefined) => { cookies.set(key, value) }, remove: (key: string) => { cookies.delete(key) } }
    const { calls, fetch } = drupal({ 'POST /oauth/token': () => json({ error: 'invalid_grant' }, 401), 'GET /jsonapi/node/page': () => json({ errors: [{ title: 'Unauthorized' }] }, 401) })
    const render = new DruxtClient('https://drupal.test', { fetch, auth: { clientId: 'site', storage } })
    await render.request('/jsonapi/node/page').catch(() => undefined)
    expect(render.auth!.loggedIn).toBe(false)
    expect([...cookies.keys()].sort()).toEqual([SESSION_COOKIE, LOGOUT_TOKEN].sort())
    expect(requested(calls).filter((call) => call.includes('/user/logout'))).toEqual([])
  })
})

describe('POST /api/_druxt/auth/token, for a refresh Drupal refuses', () => {
  it('ends the Drupal session the site opened with the session, as the visitor is signed out', async () => {
    const { calls, open } = backend()
    const { jar, post, signIn } = await browser()
    await signIn()
    calls.length = 0
    const response = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token' })
    expect(response.status).toBe(401)
    expect(requested(calls)).toEqual(['POST /oauth/token', 'POST /user/logout?_format=json&token=logout-1'])
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })
})

// The sign-in with a username and password through the authorization code grant: the server opens the Drupal session,
// and the browser then goes to Drupal's authorize step on the site's own origin, with that session's cookie.
describe('POST /api/_druxt/auth/session, with auth.credentials', () => {
  const SESSION_ROUTE = '/api/_druxt/auth/session'
  beforeEach(() => {
    state.config = config({ passwordSession: false, password: false, credentials: true })
  })

  it('opens a Drupal session for the username and password, and answers 204 with its cookie and no token', async () => {
    const { calls, open } = backend()
    const { jar, post } = await browser()
    const response = await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })
    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    // Drupal is asked for a session alone. The token comes later, for the code Drupal's authorize step returns.
    expect(requested(calls)).toEqual(['POST /user/login?_format=json'])
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ name: 'editor', pass: accounts.editor.pass })
    expect(setCookieOf(response, SESSION_COOKIE)).toMatch(/; domain=site\.test; secure; HttpOnly/)
    expect(setCookieOf(response, LOGOUT_TOKEN)).toMatch(/; HttpOnly/)
    expect(open.get(jar.get(SESSION_COOKIE)!)).toMatchObject({ name: 'editor', logoutToken: jar.get(LOGOUT_TOKEN) })
  })

  it('refuses wrong credentials with Drupal\'s status, and sets no cookie', async () => {
    const { calls } = backend()
    const { jar, post } = await browser()
    const response = await post(SESSION_ROUTE, { username: 'editor', password: 'wrong' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'drupal_login_refused' })
    expect(requested(calls)).toEqual(['POST /user/login?_format=json'])
    expect([...jar.keys()]).toEqual([])
  })

  it('refuses a Drupal session that is not its own, and flags it', async () => {
    const { open } = backend()
    open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    const { jar, post } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    const response = await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: 'session_in_use' })
    expect(jar.get(SESSION_COOKIE)).toBe('session-theirs')
    expect(open.has('session-theirs')).toBe(true)
  })

  it('ends a session of its own that the visitor left at Drupal\'s authorize step, then opens another', async () => {
    const { calls, open } = backend()
    const { jar, post } = await browser()
    await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })
    calls.length = 0
    expect((await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })).status).toBe(204)
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /user/logout?_format=json&token=logout-1', 'POST /user/login?_format=json'])
    expect([...open.keys()]).toEqual(['session-2'])
    expect(jar.get(LOGOUT_TOKEN)).toBe('logout-2')
  })

  it('ends the session the browser had with the site, as any sign-in does', async () => {
    state.config = config({ passwordSession: false, credentials: true })
    backend()
    const { jar, post } = await browser({ 'druxt.auth.access_token': 'access-last', 'druxt.auth.session': 'on' })
    await post(SESSION_ROUTE, { username: 'editor', password: 'wrong' })
    expect([...jar.keys()]).toEqual([])
  })

  it('takes a request from the site\'s own pages only, and asks Drupal nothing for another site\'s', async () => {
    const { calls } = backend()
    const { post } = await browser()
    const response = await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass }, { origin: 'https://elsewhere.test' })
    expect(response.status).toBe(403)
    expect(calls).toEqual([])
  })

  it.each([{}, { username: 'editor' }, { password: 'sesame' }, { username: ['editor'], password: 'sesame' }])('answers 400 for %j, and asks Drupal nothing', async (body) => {
    const { calls } = backend()
    const { post } = await browser()
    expect((await post(SESSION_ROUTE, body)).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('ends the session it opened when the next sign-in has no password', async () => {
    const { calls, open } = backend()
    const { jar, post } = await browser()
    await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })
    calls.length = 0
    expect((await post(SESSION_ROUTE, { username: 'editor', password: '' })).status).toBe(400)
    expect(requested(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1'])
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })

  it('answers 404 on a site that has not turned auth.credentials on, and asks Drupal nothing', async () => {
    state.config = config({ credentials: false })
    const { calls } = backend()
    const { post } = await browser()
    expect((await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })).status).toBe(404)
    expect(calls).toEqual([])
  })

  it('ends at the sign-out route, as a session opened with the password sign-in does', async () => {
    const { calls, open } = backend()
    const { jar, post } = await browser()
    await post(SESSION_ROUTE, { username: 'editor', password: accounts.editor.pass })
    calls.length = 0
    expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
    expect(requested(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1'])
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })
})

describe('POST /api/_druxt/auth/token, behind a front proxy that ends TLS', () => {
  const https = { 'x-forwarded-proto': 'https', 'origin': 'https://site.test' }

  // Drupal names its session cookie from the scheme it is told, so a page proxy that passes on https finds none.
  it('warns once that Drupal is told http, when the request names https and the front proxy is not trusted', async () => {
    backend()
    const { post } = await browser()
    expect((await post('/api/_druxt/auth/token', { grant_type: 'password', username: 'editor', password: accounts.editor.pass }, https)).status).toBe(200)
    await post('/api/_druxt/auth/logout', {}, https)
    await post('/api/_druxt/auth/token', { grant_type: 'password', username: 'editor', password: accounts.editor.pass }, https)
    const warned = state.logged.filter((line) => line.includes('proxy.trustForwarded'))
    expect(warned).toHaveLength(1)
    expect(warned[0]).toContain('X-Forwarded-Proto')
  })

  it('does not warn when the front proxy is trusted, or the request names no https', async () => {
    state.config = config({}, { trustForwarded: true })
    backend()
    const trusted = await browser()
    expect((await trusted.post('/api/_druxt/auth/token', { grant_type: 'password', username: 'editor', password: accounts.editor.pass }, https)).status).toBe(200)
    state.config = config()
    const plain = await browser()
    expect((await plain.signIn()).status).toBe(200)
    expect(state.logged.filter((line) => line.includes('proxy.trustForwarded'))).toEqual([])
  })
})
