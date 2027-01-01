import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_STORAGE_KEYS, DruxtClient } from '../../packages/client/src'
import type { DruxtFetch } from '../../packages/client/src'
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
  }, { follows: true })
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
    ['a redirect that keeps the method', () => new Response(null, { status: 307, headers: { Location: 'https://elsewhere.test/user/login' } })],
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
    const { jar, signIn } = await browser({ [SESSION_COOKIE]: 'session-theirs', [LOGOUT_TOKEN]: 'logout-stale' })
    expect((await signIn()).status).toBe(409)
    // The session is another person's, so its cookie stays.
    expect(jar.get(SESSION_COOKIE)).toBe('session-theirs')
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
  ])('signs out and clears both of the Drupal session\'s cookies when Drupal %s', async (_name, answer) => {
    const { open, jar, post } = await signedIn()
    vi.stubGlobal('fetch', drupal({ 'POST /user/logout': answer }).fetch)
    const response = await post('/api/_druxt/auth/logout')
    expect(response.status).toBe(204)
    expect(state.logged).toEqual([expect.stringContaining('A Drupal session was left open at a sign-out')])
    expect(state.logged.join()).not.toContain('logout-1')
    // Drupal still has the session. The browser has nothing left to send it with.
    expect([...jar.keys()]).toEqual([])
    expect(open.size).toBe(1)
  })

  // Drupal answers 403 for a token of another session too, so its cookie may still sign the browser in.
  it('clears Drupal\'s session cookie when Drupal answers the sign-out with a 403', async () => {
    const { jar, post } = await signedIn()
    vi.stubGlobal('fetch', drupal({ 'POST /user/logout': () => json({ message: '\'csrf_token\' URL query argument is invalid.' }, 403) }).fetch)
    expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
    expect([...jar.keys()]).toEqual([])
  })

  // Drupal ends a session at its HTML logout with a redirect. One to the confirmation form has ended nothing.
  const page = () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=UTF-8' } })
  const redirect = (location: string, status = 302) => () => new Response(null, { status, headers: { Location: location } })
  it.each<[string, () => Response, boolean]>([
    ['a page', page, false],
    ['a redirect to the confirmation form', redirect('https://drupal.test/en/user/logout/confirm?destination=/'), false],
    ['a redirect to the confirmation form by a path from the site\'s root', redirect('/user/logout/confirm'), false],
    ['a redirect to the confirmation form by a path from the route', redirect('logout/confirm?destination=/'), false],
    ['a redirect of the route itself', redirect('https://www.drupal.test/user/logout', 301), false],
    ['a temporary redirect of the route itself', redirect('https://www.drupal.test/user/logout?_format=json&token=logout-1'), false],
    ['a redirect to a page that names the form in its query', redirect('/?from=/user/logout/confirm'), true],
    ['a redirect to no address', redirect('https://'), false],
    ['a redirect to the front page', redirect('https://drupal.test/'), true],
    ['a redirect to a path', redirect('/user/login', 303), true],
    ['JSON', () => json({}), true],
    ['nothing', () => new Response(null, { status: 204 }), true],
  ])('takes %s for a session that ended or not, and clears the cookies either way', async (_name, answer, ended) => {
    const { jar, post } = await signedIn()
    vi.stubGlobal('fetch', drupal({ 'POST /user/logout': answer }).fetch)
    expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
    expect(jar.has(LOGOUT_TOKEN)).toBe(false)
    // An answer that ends the session clears Drupal's cookie itself. A page, or a redirect, may not.
    expect(jar.has(SESSION_COOKIE)).toBe(ended && answer().ok)
    expect(state.logged).toEqual(ended ? [] : [expect.stringContaining('A Drupal session was left open at a sign-out')])
  })

  it('signs in on the next try when the logout path answers the sign-in with a page', async () => {
    const { calls } = backend({ 'POST /user/logout': page })
    const { jar, signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    // Drupal still has the session, so it refuses a login beside it. The browser is left with no cookie of it.
    expect((await signIn()).status).toBe(409)
    expect([...jar.keys()]).toEqual([])
    calls.length = 0
    expect((await signIn()).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /oauth/token'])
  })

  // A browser tells cookies apart by name, domain and path. One cleared with another domain or path stays.
  it.each([
    ['for its own host', 'SSESSabc', 'path=/; domain=.drupal.test; secure', {}],
    ['with no domain', 'SESSabc', 'path=/', {}],
    ['for a parent domain of the site', 'SSESSabc', 'path=/; domain=.site.test; secure', { host: 'www.site.test' }],
    ['on a site below a path', 'SSESSabc', 'path=/; domain=.drupal.test; secure', { mount: '/portal/' }],
    ['below a path, on a site at the root', 'SESSabc', 'path=/cms/', { baseUrl: 'https://drupal.test/cms' }],
    ['for a path above its own', 'SESSabc', 'path=/', { baseUrl: 'https://drupal.test/cms', mount: '/portal/' }],
    ['under a name the site gives', 'site_session', 'path=/; domain=.drupal.test', { sessionCookie: 'site_session' }],
  ])('clears the cookie Drupal set %s by the domain and path the browser keeps it under', async (_name, name, attributes, given: { host?: string, mount?: string, baseUrl?: string, sessionCookie?: string }) => {
    const { host = 'site.test', mount = '/', baseUrl = 'https://drupal.test', sessionCookie = '' } = given
    const site = config({}, { sessionCookie })
    site.app.baseURL = mount
    site.public.druxt.baseUrl = baseUrl
    state.config = site
    const base = new URL(baseUrl).pathname.replace(/\/$/, '')
    backend({
      [`POST ${base}/user/login`]: () => new Response(JSON.stringify({ current_user: { uid: '2', name: 'editor' }, logout_token: 'logout-1' }), {
        headers: { 'content-type': 'application/json', 'set-cookie': `${name}=session-1; ${attributes}; HttpOnly; SameSite=Lax` },
      }),
      [`POST ${base}/oauth/token`]: () => json({ token_type: 'Bearer', access_token: 'access-one', expires_in: 300 }),
      [`POST ${base}/user/logout`]: () => json({}, 500),
    })
    const handle = await serve()
    const post = (path: string, cookie = '') => handle(new Request(`http://${host}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host, 'origin': `http://${host}`, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ grant_type: 'password', username: 'editor', password: accounts.editor.pass }),
    }))
    /** What a browser keeps a cookie under. A domain's leading dot says nothing, and a missing one is the host alone. */
    const kept = (line: string) => {
      const attribute = (key: string) => new RegExp(`;\\s*${key}=([^;]*)`, 'i').exec(line)?.[1]?.replace(/^\./, '')
      return [line.slice(0, line.indexOf('=')), attribute('domain') ?? null, attribute('path')]
    }
    const signIn = await post('/api/_druxt/auth/token')
    expect(signIn.status).toBe(200)
    const set = setCookieOf(signIn, name)!
    const out = await post('/api/_druxt/auth/logout', `theme=dark; nuxt-session=other; ${name}=session-1; ${LOGOUT_TOKEN}=logout-1`)
    expect(out.status).toBe(204)
    const cleared = out.headers.getSetCookie().filter((line) => /; max-age=0/i.test(line))
    expect(cleared.map(kept)).toContainEqual(kept(set))
    // A browser takes no change of a Secure cookie from an answer that is not Secure too, on an http page.
    if (/; secure/i.test(set)) expect(cleared.filter((line) => line.startsWith(`${name}=`)).every((line) => /; secure/i.test(line))).toBe(true)
    // The browser's other cookies are not Drupal's.
    expect(cleared.filter((line) => /^(?:theme|nuxt-session)=/.test(line))).toEqual([])
  })

  it('clears Drupal\'s own cookie alone when the site\'s pattern matches others too', async () => {
    const { post } = await signedIn()
    state.config = config({}, { sessionCookie: '.*' })
    vi.stubGlobal('fetch', drupal({ 'POST /user/logout': () => json({}, 500) }).fetch)
    const response = await post('/api/_druxt/auth/logout', {}, { cookie: `nuxt-session=other; ${SESSION_COOKIE}=session-1; ${LOGOUT_TOKEN}=logout-1` })
    expect(setCookieOf(response, SESSION_COOKIE)).toMatch(/max-age=0/i)
    expect(setCookieOf(response, 'nuxt-session')).toBeUndefined()
  })

  it('leaves the cookies of a newer sign-in alone when Drupal answers the sign-out late with an error', async () => {
    let answer!: (response: Response) => void
    backend({ 'POST /user/logout': () => new Promise<Response>((resolve) => { answer = resolve }) })
    const { jar, post, signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    const late = post('/api/_druxt/auth/logout')
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    // The browser signs in again in another tab, once Drupal has dropped the first session by itself.
    jar.delete(SESSION_COOKIE)
    expect((await signIn()).status).toBe(200)
    const cookies = [...jar]
    answer(json({}, 500))
    const response = await late
    expect(response.status).toBe(204)
    expect(response.headers.getSetCookie()).toEqual([])
    expect([...jar]).toEqual(cookies)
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

  // The build refuses such a value, so only one set at runtime gets here. A forgotten slash is enough.
  it.each(['', 'user/logout?_format=json'])('signs out with a 204 and logs the option when auth.drupalLogout is %j at runtime', async (drupalLogout) => {
    const { calls, jar, post } = await signedIn()
    state.config = config({ drupalLogout })
    const response = await post('/api/_druxt/auth/logout')
    expect(response.status).toBe(204)
    expect(calls).toEqual([])
    expect(jar.has('druxt.auth.session')).toBe(false)
    expect(state.logged).toEqual([expect.stringContaining('druxt.auth.drupalLogout is not a path on Drupal.')])
    // The Drupal session is still open, and the token is the only way back to it.
    expect(jar.has(LOGOUT_TOKEN)).toBe(true)
  })

  it('refuses the next sign-in with the option\'s name while auth.drupalLogout is no path, and signs in once it is one', async () => {
    const { post, signIn } = await signedIn()
    state.config = config({ drupalLogout: 'user/logout?_format=json' })
    await post('/api/_druxt/auth/logout')
    const refused = await signIn()
    expect(refused.status).toBe(500)
    expect((await refused.json() as { statusMessage: string }).statusMessage).toBe('druxt.auth.drupalLogout is not a path on Drupal.')
    state.config = config()
    expect((await signIn()).status).toBe(200)
  })
})

// A server render reads the session's cookies, and clears them when Drupal refuses its refresh. It asks Drupal as
// itself, with no cookie of the browser's, so the Drupal session is never its to end.
// Each of these carries the visitor's session cookie, and a logout its token too.
describe('a redirect that Drupal answers one of the server\'s session requests with', () => {
  const away = () => new Response(null, { status: 307, headers: { Location: 'https://elsewhere.test/away' } })
  const sessionLogout = '/user/logout/session'

  it.each([
    ['logout', 'POST /user/logout', {}, { [LOGOUT_TOKEN]: 'logout-open' }],
    ['CSRF token', 'GET /session/token', { sessionLogout }, {}],
    ['sessionLogout', `POST ${sessionLogout}`, { sessionLogout }, {}],
  ])('is not followed for the %s request', async (_name, route, auth, held) => {
    state.config = config(auth)
    const { calls, open } = backend({ [route]: away })
    open.set('session-open', { name: 'editor', logoutToken: 'logout-open', csrfToken: 'csrf-open' })
    const { signIn } = await browser({ [SESSION_COOKIE]: 'session-open', ...held })
    await signIn()
    expect(requested(calls).filter((call) => call.startsWith(route))).toHaveLength(1)
    expect(calls.filter(({ url }) => url.includes('elsewhere.test'))).toEqual([])
  })
})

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

  // The visitor is signed out by the refusal, as by a sign-out.
  it.each([true, false])('clears the Drupal session\'s cookies when Drupal does not close it, with the session held by the server: %s', async (session) => {
    state.config = config({ session })
    backend({ 'POST /user/logout': () => json({}, 500) })
    const { jar, post, signIn } = await browser()
    expect((await signIn()).status).toBe(200)
    const response = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token', refresh_token: 'refresh-one' })
    expect(response.status).toBe(401)
    expect([...jar.keys()]).toEqual([])
  })

  describe('with the tokens in the browser', () => {
    const refresh = { grant_type: 'refresh_token', refresh_token: 'refresh-one' }
    const older = { grant_type: 'refresh_token', refresh_token: 'refresh-zero' }
    beforeEach(() => { state.config = config({ session: false }) })

    /** A Drupal that holds each refresh until it is told the answer to give. */
    const holding = () => {
      const answers: Array<(response: Response) => void> = []
      const fake = backend({
        'POST /oauth/token': (call) => (call.body as URLSearchParams).get('grant_type') === 'refresh_token'
          ? new Promise<Response>((resolve) => { answers.push(resolve) })
          : json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 }),
      })
      return { ...fake, answers }
    }
    const refusal = () => json({ error: 'invalid_grant', error_description: 'The refresh token is invalid.' }, 401)

    // As druxt-auth 0.x, which reset the strategy on such a refresh.
    it('ends the Drupal session the site opened, and clears its cookies', async () => {
      const { calls, open } = backend()
      const { jar, post, signIn } = await browser()
      expect((await signIn()).status).toBe(200)
      calls.length = 0
      const response = await post('/api/_druxt/auth/token', refresh)
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'invalid_grant', message: 'The refresh token is invalid.' })
      expect(requested(calls)).toEqual(['POST /oauth/token', 'POST /user/logout?_format=json&token=logout-1'])
      expect(open.size).toBe(0)
      expect([...jar.keys()]).toEqual([])
    })

    it.each([
      ['a list', ['refresh-one']],
      ['a number', 1],
      ['zero', 0],
      ['an object', { token: 'refresh-one' }],
      ['true', true],
      ['null', null],
    ])('refuses %s as a refresh token, asks Drupal nothing and keeps the session', async (_name, token) => {
      const { calls, open } = backend()
      const { jar, post, signIn } = await browser()
      expect((await signIn()).status).toBe(200)
      const cookies = [...jar]
      calls.length = 0
      const response = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token', refresh_token: token })
      expect(response.status).toBe(400)
      expect(requested(calls)).toEqual([])
      expect(response.headers.getSetCookie()).toEqual([])
      expect([...jar]).toEqual(cookies)
      expect(open.size).toBe(1)
    })

    it('keeps the Drupal session when Drupal fails to answer the refresh, as the sign-in goes on', async () => {
      const { answers, open } = holding()
      const { jar, post, signIn } = await browser()
      await signIn()
      const late = post('/api/_druxt/auth/token', refresh)
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      answers[0]!(json({}, 503))
      expect((await late).status).toBe(503)
      expect(open.size).toBe(1)
      expect(jar.has(LOGOUT_TOKEN)).toBe(true)
    })

    it.each([
      ['a sign-in', false],
      ['a sign-out and a sign-in', true],
    ])('leaves the newer Drupal session alone when the refusal comes after %s', async (_name, signsOut) => {
      const { answers, open } = holding()
      const { jar, post, signIn } = await browser()
      await signIn()
      const late = post('/api/_druxt/auth/token', refresh)
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      if (signsOut) expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
      expect((await signIn()).status).toBe(200)
      const cookies = [...jar]
      expect(jar.get(LOGOUT_TOKEN)).toBe('logout-2')
      answers[0]!(refusal())
      const response = await late
      expect(response.status).toBe(401)
      expect(response.headers.getSetCookie()).toEqual([])
      expect([...jar]).toEqual(cookies)
      expect([...open.keys()]).toEqual(['session-2'])
    })

    // A tab that has not seen the newest tokens sends an older refresh token, and Drupal refuses it.
    it('keeps the Drupal session when another tab\'s refresh of the same sign-in succeeded', async () => {
      const { answers, open } = holding()
      const { jar, post, signIn } = await browser()
      await signIn()
      const first = post('/api/_druxt/auth/token', refresh)
      const second = post('/api/_druxt/auth/token', older)
      await vi.waitFor(() => expect(answers).toHaveLength(2))
      answers[0]!(json({ token_type: 'Bearer', access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 300 }))
      expect((await first).status).toBe(200)
      answers[1]!(refusal())
      expect((await second).status).toBe(401)
      expect(open.size).toBe(1)
      expect(jar.has(LOGOUT_TOKEN)).toBe(true)
    })

    describe('answered with a refusal before another tab\'s refresh', () => {
      /** Two tabs refresh one sign-in, the first with an older refresh token, and Drupal refuses that one. */
      const refused = async () => {
        const drupal = holding()
        const visitor = await browser()
        await visitor.signIn()
        const [first, second] = [visitor.post('/api/_druxt/auth/token', older), visitor.post('/api/_druxt/auth/token', refresh)]
        await vi.waitFor(() => expect(drupal.answers).toHaveLength(2))
        drupal.answers[0]!(refusal())
        // The refusal has time to do what it does.
        await new Promise((resolve) => setTimeout(resolve, 20))
        return { ...drupal, ...visitor, first, second }
      }
      const logouts = (calls: Call[]) => requested(calls).filter((call) => call.startsWith('POST /user/logout'))

      it('keeps the Drupal session when the other one succeeds', async () => {
        const { answers, calls, first, jar, open, second } = await refused()
        answers[1]!(json({ token_type: 'Bearer', access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 300 }))
        expect([(await first).status, (await second).status]).toEqual([401, 200])
        expect(logouts(calls)).toEqual([])
        expect([open.size, jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([1, true, true])
      })

      it.each([
        ['is refused too', refusal],
        ['is not answered', () => json({}, 503)],
        ['has no token', () => json({})],
      ])('ends it once when the other one %s', async (_name, other) => {
        const { answers, calls, first, jar, open, second } = await refused()
        answers[1]!(other())
        expect((await first).status).toBe(401)
        await second
        expect(logouts(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1'])
        expect(open.size).toBe(0)
        expect([...jar.keys()]).toEqual([])
      })

      // The one it waits for is refused as well, while a third is still out.
      it.each([
        ['keeps the Drupal session when a later one succeeds', () => json({ token_type: 'Bearer', access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 300 }), true],
        ['ends it once when a later one is refused too', refusal, false],
      ])('%s, though it began after the refusal', async (_name, last, kept) => {
        const { answers, calls, first, jar, open, post, second } = await refused()
        const third = post('/api/_druxt/auth/token', { ...refresh, refresh_token: 'refresh-newer' })
        await vi.waitFor(() => expect(answers).toHaveLength(3))
        answers[1]!(refusal())
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(logouts(calls)).toEqual([])
        answers[2]!(last())
        await Promise.all([first, second, third])
        expect(logouts(calls)).toHaveLength(kept ? 0 : 1)
        expect([open.size, jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([kept ? 1 : 0, kept, kept])
      })

      it('leaves a newer sign-in alone', async () => {
        const { answers, first, jar, open, second, signIn } = await refused()
        expect((await signIn()).status).toBe(200)
        const cookies = [...jar]
        answers[1]!(refusal())
        expect((await first).headers.getSetCookie()).toEqual([])
        expect((await second).headers.getSetCookie()).toEqual([])
        expect([...jar]).toEqual(cookies)
        expect(jar.get(LOGOUT_TOKEN)).toBe('logout-2')
        expect(open.has(jar.get(SESSION_COOKIE)!)).toBe(true)
      })
    })

    // Drupal takes a refresh token once: it refuses the second at once, and holds the first's answer until it is told.
    describe('sent by two tabs at once, with Drupal\'s refusal first', () => {
      const redeemingOnce = (next: () => Response) => {
        let answer: (() => void) | undefined
        const fake = backend({
          'POST /oauth/token': (call) => {
            if ((call.body as URLSearchParams).get('grant_type') !== 'refresh_token') {
              return json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })
            }
            if (answer) return refusal()
            return new Promise<Response>((resolve) => { answer = () => resolve(next()) })
          },
        })
        return { ...fake, asked: () => !!answer, answer: () => answer!() }
      }
      const renewed = () => json({ token_type: 'Bearer', access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 300 })

      /**
       * Two tabs of one browser, each with a client that holds its tokens in cookies.
       *
       * A tab writes the browser's cookies at once. It sees what the other one wrote only once `deliver()` tells it.
       */
      const tabs = async () => {
        const visitor = await browser()
        const { access_token: access, refresh_token: token } = await (await visitor.signIn()).json() as Record<string, string>
        const cookies = new Map<string, string | number | undefined>([[AUTH_STORAGE_KEYS.accessToken, access], [AUTH_STORAGE_KEYS.refreshToken, token]])
        const open = () => {
          let seen = new Map(cookies)
          const client = new DruxtClient(SITE, {
            fetch: (async (url: string, init: { body: URLSearchParams }) => visitor.post(new URL(url).pathname, Object.fromEntries(init.body))) as unknown as DruxtFetch,
            auth: {
              clientId: 'site',
              tokenUrl: '/api/_druxt/auth/token',
              storage: {
                get: (key) => seen.get(key),
                set: (key, value) => { for (const map of [seen, cookies]) map.set(key, value) },
                remove: (key) => { for (const map of [seen, cookies]) map.delete(key) },
              },
            },
          })
          return { auth: client.auth!, deliver: () => { seen = new Map(cookies) } }
        }
        return { ...visitor, cookies, first: open(), second: open() }
      }

      it.each([
        ['neither tab has seen the other\'s tokens', false],
        ['the second tab has seen the first\'s tokens', true],
      ])('keeps both tabs signed in with the new tokens, when %s', async (_name, delivered) => {
        const { answer, asked, open } = redeemingOnce(renewed)
        const { cookies, first, jar, second } = await tabs()
        // The first tab stores its tokens before the second one reads its own answer.
        const refreshes = [first.auth.refresh().then(() => { if (delivered) second.deliver() }), second.auth.refresh()]
        await vi.waitFor(() => expect(asked()).toBe(true))
        await new Promise((resolve) => setTimeout(resolve, 20))
        answer()
        const outcomes = await Promise.allSettled(refreshes)
        first.deliver()
        second.deliver()
        expect([first.auth.accessToken, second.auth.accessToken]).toEqual(['access-two', 'access-two'])
        expect(cookies.get(AUTH_STORAGE_KEYS.refreshToken)).toBe('refresh-two')
        expect([open.size, jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([1, true, true])
        expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled'])
      })

      it('signs both tabs out, and ends the Drupal session once, when Drupal refuses both', async () => {
        const { answer, asked, calls, open } = redeemingOnce(refusal)
        const { cookies, first, jar, second } = await tabs()
        const refreshes = [first.auth.refresh(), second.auth.refresh()]
        await vi.waitFor(() => expect(asked()).toBe(true))
        answer()
        expect((await Promise.allSettled(refreshes)).map(({ status }) => status)).toEqual(['rejected', 'rejected'])
        expect([...cookies.keys(), ...jar.keys()]).toEqual([])
        expect([open.size, requested(calls).filter((call) => call.startsWith('POST /user/logout')).length]).toEqual([0, 1])
      })

      it('gives a tab that asks a moment later the same tokens, with the seconds they have left', async () => {
        const { answer, asked, calls } = redeemingOnce(renewed)
        const { post, signIn } = await browser()
        await signIn()
        const early = post('/api/_druxt/auth/token', refresh)
        await vi.waitFor(() => expect(asked()).toBe(true))
        answer()
        expect(await (await early).json()).toMatchObject({ access_token: 'access-two', expires_in: 300 })
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000)
        try {
          const late = await post('/api/_druxt/auth/token', refresh)
          expect(late.status).toBe(200)
          expect(await late.json()).toMatchObject({ access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 295 })
        } finally {
          clock.mockRestore()
        }
        expect(requested(calls).filter((call) => call === 'POST /oauth/token')).toHaveLength(2)
      })

      it.each([
        ['another browser', true],
        ['a browser with no Drupal session of the site\'s', false],
      ])('gives %s none of the new tokens for the token just spent', async (_name, signsIn) => {
        const { answer, asked } = redeemingOnce(renewed)
        const [visitor, other] = [await browser(), await browser()]
        await visitor.signIn()
        if (signsIn) await other.signIn()
        const mine = visitor.post('/api/_druxt/auth/token', refresh)
        await vi.waitFor(() => expect(asked()).toBe(true))
        answer()
        expect((await mine).status).toBe(200)
        expect((await other.post('/api/_druxt/auth/token', refresh)).status).toBe(401)
      })
    })

    // The browser has the new tokens by then, and a tab that has not seen them repeats the spent refresh token.
    describe('with an answer kept from the refresh before', () => {
      const renewed = () => json({ token_type: 'Bearer', access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 300 })
      const newest = { ...refresh, refresh_token: 'refresh-two' }
      const logouts = (calls: Call[]) => requested(calls).filter((call) => call.startsWith('POST /user/logout'))

      it('ends the Drupal session when Drupal refuses the newest refresh token, though a tab was given the kept answer meanwhile', async () => {
        const { answers, calls, open } = holding()
        const { jar, post, signIn } = await browser()
        await signIn()
        const first = post('/api/_druxt/auth/token', refresh)
        await vi.waitFor(() => expect(answers).toHaveLength(1))
        answers[0]!(renewed())
        expect((await first).status).toBe(200)
        const second = post('/api/_druxt/auth/token', newest)
        await vi.waitFor(() => expect(answers).toHaveLength(2))
        const repeated = await post('/api/_druxt/auth/token', refresh)
        expect([repeated.status, answers.length]).toEqual([200, 2])
        answers[1]!(refusal())
        expect((await second).status).toBe(401)
        expect(logouts(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1'])
        expect(open.size).toBe(0)
        expect([...jar.keys()]).toEqual([])
      })

      it('gives the kept answer to no tab once the Drupal session has ended', async () => {
        let spent = false
        backend({
          'POST /oauth/token': (call) => {
            const form = call.body as URLSearchParams
            if (form.get('grant_type') !== 'refresh_token') return json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })
            if (spent || form.get('refresh_token') !== 'refresh-one') return refusal()
            spent = true
            return renewed()
          },
        })
        const { jar, post, signIn } = await browser()
        await signIn()
        // The tab sent its request while the browser still had the session's cookies.
        const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
        expect((await post('/api/_druxt/auth/token', refresh)).status).toBe(200)
        expect((await post('/api/_druxt/auth/token', newest)).status).toBe(401)
        const late = await post('/api/_druxt/auth/token', refresh, { cookie })
        expect(late.status).toBe(401)
        expect(await late.json()).toEqual({ error: 'invalid_grant', message: 'The refresh token is invalid.' })
        expect([...jar.keys()]).toEqual([])
      })

      it('keeps the Drupal session for two tabs that share one answer, when an older refresh token is refused beside them', async () => {
        const { answers, calls, jar, open, post, signIn } = { ...holding(), ...await browser() }
        await signIn()
        const stale = post('/api/_druxt/auth/token', older)
        await vi.waitFor(() => expect(answers).toHaveLength(1))
        const sharing = [post('/api/_druxt/auth/token', refresh), post('/api/_druxt/auth/token', refresh)]
        await vi.waitFor(() => expect(answers).toHaveLength(2))
        answers[0]!(refusal())
        answers[1]!(renewed())
        expect((await Promise.all([stale, ...sharing])).map(({ status }) => status)).toEqual([401, 200, 200])
        expect(answers).toHaveLength(2)
        expect(logouts(calls)).toEqual([])
        expect([open.size, jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([1, true, true])
      })
    })

    it('waits for no other browser\'s refresh', async () => {
      const { answers, open } = holding()
      const [visitor, other] = [await browser(), await browser()]
      await visitor.signIn()
      await other.signIn()
      const theirs = other.post('/api/_druxt/auth/token', refresh)
      const mine = visitor.post('/api/_druxt/auth/token', refresh)
      await vi.waitFor(() => expect(answers).toHaveLength(2))
      answers[1]!(refusal())
      expect((await mine).status).toBe(401)
      expect([...open.keys()]).toEqual(['session-2'])
      answers[0]!(json({}, 503))
      await theirs
    })

    it('takes a refresh from the site\'s own pages only, as its answer can end the Drupal session', async () => {
      const { calls, open } = backend()
      const { post, signIn } = await browser()
      await signIn()
      calls.length = 0
      expect((await post('/api/_druxt/auth/token', refresh, { origin: 'https://elsewhere.test' })).status).toBe(403)
      expect(calls).toEqual([])
      expect(open.size).toBe(1)
    })
  })
})

// A tab can send a refresh before the browser's sign-in ends, and the site can read it after. It still has the old cookies.
describe('POST /api/_druxt/auth/token, for a spent refresh token repeated after its sign-in ended', () => {
  const TOKENS = [AUTH_STORAGE_KEYS.accessToken, AUTH_STORAGE_KEYS.refreshToken]

  /** A Drupal that takes each refresh token once, and none of `revoked`. `held`, when set, holds the next refresh's answer. */
  const spending = () => {
    const valid = new Set<string>()
    const revoked = new Set<string>()
    const hold: { next?: Promise<void> } = {}
    let issued = 0
    const issue = () => {
      const number = ++issued
      valid.add(`refresh-${number}`)
      return json({ token_type: 'Bearer', access_token: `access-${number}`, refresh_token: `refresh-${number}`, expires_in: 300 })
    }
    const fake = backend({
      'POST /oauth/token': async (call) => {
        const form = call.body as URLSearchParams
        if (form.get('grant_type') !== 'refresh_token') return issue()
        const token = String(form.get('refresh_token'))
        if (!valid.delete(token) || revoked.has(token)) return json({ error: 'invalid_grant', error_description: 'The refresh token is invalid.' }, 401)
        const held = hold.next
        hold.next = undefined
        await held
        return issue()
      },
    })
    return { ...fake, hold, revoked }
  }

  /** A browser that signed in, with what sends a refresh, and what repeats one with the cookies it has now. */
  const visiting = async () => {
    const visitor = await browser()
    expect((await visitor.signIn()).status).toBe(200)
    const refresh = (token: string) => visitor.post('/api/_druxt/auth/token', { grant_type: 'refresh_token', refresh_token: token })
    const repeatLater = (token: string) => {
      const cookie = [...visitor.jar].map(([name, value]) => `${name}=${value}`).join('; ')
      return () => visitor.post('/api/_druxt/auth/token', { grant_type: 'refresh_token', refresh_token: token }, { cookie })
    }
    return { ...visitor, refresh, repeatLater }
  }

  /** Asserts that the answer is a refusal, with no token in it and none set as a cookie. */
  const expectRefused = async (response: Response) => {
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'invalid_grant', message: 'The refresh token is invalid.' })
    for (const name of TOKENS) expect(setCookieOf(response, name) || 'Max-Age=0').toMatch(/Max-Age=0/i)
  }

  /** What a test ends the first sign-in with. */
  type Ending = ReturnType<typeof spending> & Awaited<ReturnType<typeof visiting>>

  describe.each([['the browser', false], ['the server', true]])('with the tokens held by %s', (_holder, session) => {
    beforeEach(() => { state.config = config({ session }) })

    it('refuses it after a sign-out, and opens nothing again', async () => {
      const { open } = spending()
      const { jar, post, refresh, repeatLater } = await visiting()
      const repeat = repeatLater('refresh-1')
      expect((await refresh('refresh-1')).status).toBe(200)
      expect((await post('/api/_druxt/auth/logout')).status).toBe(204)
      await expectRefused(await repeat())
      expect(open.size).toBe(0)
      expect([...jar.keys()]).toEqual([])
    })

    it('refuses it after a sign-out that comes two refreshes later', async () => {
      spending()
      const { jar, post, refresh, repeatLater } = await visiting()
      const repeat = repeatLater('refresh-1')
      expect([(await refresh('refresh-1')).status, (await refresh('refresh-2')).status]).toEqual([200, 200])
      await post('/api/_druxt/auth/logout')
      await expectRefused(await repeat())
      expect([...jar.keys()]).toEqual([])
    })

    it('does not join it to a refresh that Drupal had not answered at the sign-out', async () => {
      const { calls, hold } = spending()
      const { jar, post, refresh, repeatLater } = await visiting()
      const repeat = repeatLater('refresh-1')
      let answer = () => {}
      hold.next = new Promise((resolve) => { answer = resolve })
      const waiting = refresh('refresh-1')
      await vi.waitFor(() => expect(requested(calls).filter((call) => call === 'POST /oauth/token')).toHaveLength(2))
      await post('/api/_druxt/auth/logout')
      const repeated = repeat()
      await new Promise((resolve) => setTimeout(resolve, 20))
      answer()
      await waiting
      await expectRefused(await repeated)
      expect([...jar.keys()]).toEqual([])
    })

    it.each([
      ['a sign-in over a session that is still open on Drupal', () => {}],
      ['a sign-in over a session that has gone from Drupal', ({ open }: Ending) => open.clear()],
      ['a sign-out and a sign-in', async ({ post }: Ending) => { await post('/api/_druxt/auth/logout') }],
      ['a refused refresh and a sign-in', async ({ refresh, revoked }: Ending) => {
        revoked.add('refresh-2')
        expect((await refresh('refresh-2')).status).toBe(401)
      }],
    ])('refuses it after %s, and leaves the newer session in the browser', async (_name, end) => {
      const fake = spending()
      const { open } = fake
      const visitor = await visiting()
      const { jar, refresh, repeatLater, signIn } = visitor
      const repeat = repeatLater('refresh-1')
      expect((await refresh('refresh-1')).status).toBe(200)
      await end({ ...fake, ...visitor })
      expect((await signIn()).status).toBe(200)
      const newer = [...open.keys()]
      expect(newer).toHaveLength(1)
      const cookies = [...jar]
      const refused = await repeat()
      await expectRefused(refused)
      expect([...open.keys()]).toEqual(newer)
      expect(refused.headers.getSetCookie()).toEqual([])
      expect([...jar]).toEqual(cookies)
      // The browser goes on as the newer sign-in: its refresh succeeds, beside its own Drupal session.
      expect((await refresh('refresh-3')).status).toBe(200)
      expect(jar.get(SESSION_COOKIE)).toBe(newer[0])
    })

    it('refuses it after Drupal refused the newest refresh token', async () => {
      const { open, revoked } = spending()
      const { jar, refresh, repeatLater } = await visiting()
      const repeat = repeatLater('refresh-1')
      expect((await refresh('refresh-1')).status).toBe(200)
      revoked.add('refresh-2')
      expect((await refresh('refresh-2')).status).toBe(401)
      await expectRefused(await repeat())
      expect(open.size).toBe(0)
      expect([...jar.keys()]).toEqual([])
    })

    it('still answers another browser\'s repeat from its own kept answer', async () => {
      spending()
      const [visitor, other] = [await visiting(), await visiting()]
      const repeat = other.repeatLater('refresh-2')
      expect((await other.refresh('refresh-2')).status).toBe(200)
      await visitor.post('/api/_druxt/auth/logout')
      expect((await repeat()).status).toBe(200)
    })
  })

  // The sign-in has asked Drupal by then, and the browser still has the older session's cookies.
  it('sets none of the older session\'s cookies over a newer one, when the refresh begins while the sign-in runs', async () => {
    const waiting: Array<(response: Response) => void> = []
    backend({ 'POST /oauth/token': () => new Promise<Response>((resolve) => { waiting.push(resolve) }) })
    const tokens = (number: number) => json({ token_type: 'Bearer', access_token: `access-${number}`, refresh_token: `refresh-${number}`, expires_in: 300 })
    const { jar, post, signIn } = await browser({ [AUTH_STORAGE_KEYS.accessToken]: 'access-1', [AUTH_STORAGE_KEYS.refreshToken]: 'refresh-1' })
    const newer = signIn()
    await vi.waitFor(() => expect(waiting).toHaveLength(1))
    const late = post('/api/_druxt/auth/token', { grant_type: 'refresh_token' })
    await vi.waitFor(() => expect(waiting).toHaveLength(2))
    waiting[0]!(tokens(2))
    expect((await newer).status).toBe(200)
    const cookies = [...jar]
    waiting[1]!(tokens(3))
    const response = await late
    expect(response.status).toBe(409)
    expect(response.headers.getSetCookie()).toEqual([])
    expect([...jar]).toEqual(cookies)
  })

  // Drupal still takes a refresh token that the sign-in before never spent.
  it('sets none of the older session\'s cookies over a newer one, when Drupal takes the refresh token late', async () => {
    spending()
    const { jar, repeatLater, signIn } = await visiting()
    const late = repeatLater('refresh-1')
    expect((await signIn()).status).toBe(200)
    const cookies = [...jar]
    const response = await late()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: 'session_ended' })
    expect(response.headers.getSetCookie()).toEqual([])
    expect([...jar]).toEqual(cookies)
  })
})

// The sign-in with a username and password through the authorization code grant: the server opens the Drupal session,
// and the browser then goes to Drupal's authorize step on the site's own origin, with that session's cookie.
// As druxt-auth 0.x, whose switch to the other strategy ended the Drupal session of the one before it.
describe('POST /api/_druxt/auth/token, for a sign-in that opens no Drupal session of its own', () => {
  const exchange = { grant_type: 'authorization_code', code: 'c', code_verifier: 'v', redirect_uri: `${SITE}/callback` }
  const issued = () => json({ token_type: 'Bearer', access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 300 })
  const refused = () => json({ error: 'invalid_grant', error_description: 'The authorization code is invalid.' }, 400)

  /** A browser signed in with the password sign-in and its Drupal session. The next token request has the answer given. */
  const signedIn = async (answer: () => Response, routes: Record<string, (call: Call) => Response | Promise<Response>> = {}) => {
    let asked = 0
    const sessions = backend({
      'POST /oauth/token': () => (asked++ ? answer() : json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })),
      ...routes,
    })
    const visitor = await browser()
    expect((await visitor.signIn()).status).toBe(200)
    sessions.calls.length = 0
    return { ...sessions, ...visitor }
  }

  it.each([
    ['Drupal refuses the code', refused, 400],
    ['Drupal answers no token', () => json({}), 502],
    ['Drupal answers a token too large for a cookie', () => json({ access_token: 'a'.repeat(5000) }), 502],
    ['the token request never reaches Drupal', () => { throw new TypeError('fetch failed') }, 500],
  ])('ends the Drupal session of the sign-in before when %s', async (_name, answer, status) => {
    const { open, jar, post } = await signedIn(answer)
    expect((await post('/api/_druxt/auth/token', exchange)).status).toBe(status)
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })

  it('ends the Drupal session of the sign-in before when a code signs in, as another person may have', async () => {
    const { calls, open, jar, post } = await signedIn(issued)
    expect((await post('/api/_druxt/auth/token', exchange)).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /user/logout?_format=json&token=logout-1', 'POST /oauth/token'])
    expect(open.size).toBe(0)
    expect(jar.get('druxt.auth.access_token')).toBe('access-two')
    expect([jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([false, false])
  })

  it('ends the Drupal session of the sign-in before when a password signs in without auth.passwordSession', async () => {
    const { open, jar, signIn } = await signedIn(issued)
    state.config = config({ passwordSession: false, credentials: true })
    expect((await signIn()).status).toBe(200)
    expect(open.size).toBe(0)
    expect(jar.get('druxt.auth.access_token')).toBe('access-two')
    expect([jar.has(LOGOUT_TOKEN), jar.has(SESSION_COOKIE)]).toEqual([false, false])
  })

  it('keeps the Drupal session auth.credentials opened for the code, and ends it when Drupal refuses the code', async () => {
    state.config = config({ passwordSession: false, credentials: true })
    let answer = issued
    const { calls, open } = backend({ 'POST /oauth/token': () => answer() })
    const { jar, post } = await browser()
    const openSession = async () => expect((await post('/api/_druxt/auth/session', { username: 'editor', password: accounts.editor.pass })).status).toBe(204)
    await openSession()
    calls.length = 0
    expect((await post('/api/_druxt/auth/token', exchange)).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /oauth/token'])
    expect(open.has(jar.get(SESSION_COOKIE)!)).toBe(true)
    expect(jar.has(LOGOUT_TOKEN)).toBe(true)

    answer = refused
    await openSession()
    expect((await post('/api/_druxt/auth/token', exchange)).status).toBe(400)
    expect(open.size).toBe(0)
    expect([...jar.keys()]).toEqual([])
  })

  it('leaves a Drupal session it did not open as it is when Drupal refuses the code', async () => {
    const { calls, open } = backend({ 'POST /oauth/token': refused })
    open.set('session-theirs', { name: 'author', logoutToken: 'logout-theirs', csrfToken: 'csrf-theirs' })
    const { post } = await browser({ [SESSION_COOKIE]: 'session-theirs' })
    expect((await post('/api/_druxt/auth/token', exchange)).status).toBe(400)
    expect(requested(calls)).toEqual(['POST /oauth/token'])
    expect(open.has('session-theirs')).toBe(true)
  })

  it('keeps the session a code signs in with when Drupal answers the sign-out before it late', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    let asked = 0
    const sessions = userSessions(accounts)
    const logout = (sessions.routes as Record<string, (call: Call) => Response | Promise<Response>>)['POST /user/logout']!
    const { jar, post } = await signedIn(issued, {
      ...sessions.routes,
      // Drupal ends the session at once, and its answer is slow.
      'POST /user/logout': async (call) => {
        const answer = await logout(call)
        if (!asked++) await held
        return answer
      },
    })
    const late = post('/api/_druxt/auth/logout')
    await vi.waitFor(() => expect(asked).toBe(1))
    // The visitor comes back from Drupal with a code in another tab of the browser.
    expect((await post('/api/_druxt/auth/token', exchange)).status).toBe(200)
    const cookies = [...jar]
    expect(jar.get('druxt.auth.access_token')).toBe('access-two')
    release()
    const response = await late
    expect(response.status).toBe(204)
    expect(response.headers.getSetCookie()).toEqual([])
    expect([...jar]).toEqual(cookies)
  })
})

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

// A sign-in ends the Drupal session the site opened before it. Drupal's own pages go by the cookie, so the browser
// keeps none of that session, whatever Drupal answers.
describe('a sign-in that ends a Drupal session Drupal does not close', () => {
  const SESSION_ROUTE = '/api/_druxt/auth/session'
  const TOKEN_ROUTE = '/api/_druxt/auth/token'
  const editor = { username: 'editor', password: accounts.editor.pass }
  const exchange = { grant_type: 'authorization_code', code: 'c', code_verifier: 'v', redirect_uri: `${SITE}/callback` }
  const issued = () => json({ token_type: 'Bearer', access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })
  const refused = () => json({ error: 'invalid_grant', error_description: 'The authorization code is invalid.' }, 400)
  const beside = { passwordSession: true }
  const credentials = { passwordSession: false, credentials: true }

  type Visitor = Awaited<ReturnType<typeof browser>>
  const drupalCookies = ({ jar }: Visitor) => [jar.has(SESSION_COOKIE), jar.has(LOGOUT_TOKEN)]
  const drupalLines = (response: Response) => response.headers.getSetCookie().filter((line) => line.startsWith(`${SESSION_COOKIE}=`) || line.startsWith(`${LOGOUT_TOKEN}=`))

  // The options the first sign-in is made with and those of the next, the next sign-in, and its answer. The first is
  // made with the password grant or the session route, as its options say.
  const places: Array<[string, Record<string, unknown>, Record<string, unknown>, (visitor: Visitor) => Promise<Response>, number]> = [
    ['a code signs in', beside, beside, ({ post }) => post(TOKEN_ROUTE, exchange), 200],
    ['a password signs in without auth.passwordSession', beside, credentials, ({ signIn }) => signIn(), 200],
    ['a sign-in has no password', beside, beside, ({ signIn }) => signIn('editor', ''), 400],
    ['a sign-in has no password, with the tokens in the browser', { ...beside, session: false }, { ...beside, session: false }, ({ signIn }) => signIn('editor', ''), 400],
    ['a sign-in has no password, without auth.passwordSession', beside, credentials, ({ signIn }) => signIn('editor', ''), 400],
    ['a sign-in with auth.credentials has no password', credentials, credentials, ({ post }) => post(SESSION_ROUTE, { username: 'editor', password: '' }), 400],
    ['a password signs in with auth.passwordSession', beside, beside, ({ signIn }) => signIn(), 409],
    ['a password signs in with auth.credentials', credentials, credentials, ({ post }) => post(SESSION_ROUTE, editor), 409],
  ]

  const first = async (visitor: Visitor, auth: Record<string, unknown>) => {
    state.config = config(auth)
    expect((await (auth.credentials ? visitor.post(SESSION_ROUTE, editor) : visitor.signIn())).status).toBeLessThan(300)
    expect(drupalCookies(visitor)).toEqual([true, true])
  }

  describe.each([
    ['answers 500', () => json({}, 500)],
    ['can\'t be reached', () => { throw new TypeError('fetch failed') }],
  ])('and Drupal %s', (_answer, answer) => {
    it.each(places)('clears the session\'s cookies when %s', async (_name, before, after, next, status) => {
      const { calls } = backend({ 'POST /oauth/token': issued, 'POST /user/logout': answer })
      const visitor = await browser()
      await first(visitor, before)
      state.config = config(after)
      expect((await next(visitor)).status).toBe(status)
      expect(requested(calls)).toContain('POST /user/logout?_format=json&token=logout-1')
      expect(drupalCookies(visitor)).toEqual([false, false])
    })

    it('clears the cookies of the session auth.credentials opened when Drupal refuses the code', async () => {
      backend({ 'POST /oauth/token': refused, 'POST /user/logout': answer })
      const visitor = await browser()
      await first(visitor, credentials)
      expect((await visitor.post(TOKEN_ROUTE, exchange)).status).toBe(400)
      expect([...visitor.jar.keys()]).toEqual([])
    })
  })

  it('signs in on the next try once the cookies of a session Drupal did not close are cleared', async () => {
    backend({ 'POST /oauth/token': issued, 'POST /user/logout': () => json({}, 500) })
    const visitor = await browser()
    await first(visitor, beside)
    expect((await visitor.signIn()).status).toBe(409)
    expect((await visitor.signIn()).status).toBe(200)
    expect([visitor.jar.get(SESSION_COOKIE), visitor.jar.get(LOGOUT_TOKEN)]).toEqual(['session-2', 'logout-2'])
  })

  it.each(places)('leaves the cookies of a newer sign-in alone when Drupal fails late and %s', async (_name, before, after, next, status) => {
    let answer!: (response: Response) => void
    backend({ 'POST /oauth/token': issued, 'POST /user/logout': () => new Promise<Response>((resolve) => { answer = resolve }) })
    const visitor = await browser()
    await first(visitor, before)
    state.config = config(after)
    const late = next(visitor)
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    // The browser signs in again in another tab, once Drupal has dropped the first session by itself.
    visitor.jar.delete(SESSION_COOKIE)
    await first(visitor, before)
    const kept = [visitor.jar.get(SESSION_COOKIE), visitor.jar.get(LOGOUT_TOKEN)]
    expect(kept).toEqual(['session-2', 'logout-2'])
    answer(json({}, 500))
    const response = await late
    expect(response.status).toBe(status)
    expect(drupalLines(response)).toEqual([])
    expect([visitor.jar.get(SESSION_COOKIE), visitor.jar.get(LOGOUT_TOKEN)]).toEqual(kept)
  })

  it.each([
    ['refuses the code', refused, 400],
    ['fails', () => { throw new TypeError('fetch failed') }, 500],
  ])('leaves the session of a newer sign-in alone when Drupal %s late', async (_name, answer, status) => {
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const { calls, open } = backend({ 'POST /oauth/token': async () => { await held; return answer() }, 'POST /user/logout': () => json({}, 500) })
    const visitor = await browser()
    await first(visitor, credentials)
    const late = visitor.post(TOKEN_ROUTE, exchange)
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    visitor.jar.delete(SESSION_COOKIE)
    await first(visitor, credentials)
    const kept = [visitor.jar.get(SESSION_COOKIE), visitor.jar.get(LOGOUT_TOKEN)]
    expect(kept).toEqual(['session-2', 'logout-2'])
    release()
    const response = await late
    expect(response.status).toBe(status)
    expect(drupalLines(response)).toEqual([])
    expect([visitor.jar.get(SESSION_COOKIE), visitor.jar.get(LOGOUT_TOKEN)]).toEqual(kept)
    expect(open.has('session-2')).toBe(true)
  })
})

// The login is the first request of a sign-in that opens a Drupal session. When it fails, Drupal has said nothing of
// the session before, which the site opened and the browser would go on sending.
describe('a sign-in that opens a Drupal session, when Drupal fails to answer the login', () => {
  const SESSION_ROUTE = '/api/_druxt/auth/session'
  const editor = { username: 'editor', password: accounts.editor.pass }
  const unreachable = () => { throw new TypeError('fetch failed') }

  type Visitor = Awaited<ReturnType<typeof browser>>
  // The options of the sign-in, and the sign-in.
  const places: Array<[string, Record<string, unknown>, (visitor: Visitor) => Promise<Response>]> = [
    ['auth.passwordSession', {}, ({ signIn }) => signIn()],
    ['auth.passwordSession and the tokens in the browser', { session: false }, ({ signIn }) => signIn()],
    ['auth.credentials', { passwordSession: false, credentials: true }, ({ post }) => post(SESSION_ROUTE, editor)],
  ]

  /** Has the login answer as given from here on, and no other request reach Drupal. */
  const failing = (answer: () => Response | Promise<Response>) => {
    const fetch = vi.fn(async (url: string) => (url.includes('/user/login') ? answer() : unreachable()))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }
  /** The cookies a response clears, by name. It sets no other. */
  const cleared = (response: Response) => {
    const lines = response.headers.getSetCookie()
    expect(lines.filter((line) => !/; max-age=0/i.test(line))).toEqual([])
    return [...new Set(lines.map((line) => line.slice(0, line.indexOf('='))))].sort()
  }

  describe.each([
    ['can\'t be reached', unreachable, 500],
    ['answers 503', () => json({}, 503), 503],
    ['answers with a page', () => new Response('<!doctype html><html></html>', { status: 200 }), 502],
  ])('and Drupal %s', (_answer, answer, status) => {
    it.each(places)('answers as with no session before, and clears the cookies of the one before, with %s', async (_name, auth, next) => {
      state.config = config(auth)
      backend()
      const visitor = await browser()
      expect((await next(visitor)).status).toBeLessThan(300)
      const held = [...visitor.jar.keys()].sort()
      expect(held).toEqual(expect.arrayContaining([SESSION_COOKIE, LOGOUT_TOKEN]))
      failing(answer)
      const response = await next(visitor)
      const fresh = await next(await browser())

      expect(response.status).toBe(status)
      expect([response.status, await response.text()]).toEqual([fresh.status, await fresh.text()])
      expect(cleared(response)).toEqual(expect.arrayContaining(held))
      // Drupal's cookie goes under the site's host alone, and under the domain it was set with.
      expect(response.headers.getSetCookie().filter((line) => line.startsWith(`${SESSION_COOKIE}=`))).toEqual([
        `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
        `${SESSION_COOKIE}=; Max-Age=0; Domain=site.test; Path=/; HttpOnly; Secure; SameSite=Lax`,
      ])
      expect(setCookieOf(response, LOGOUT_TOKEN)).toBe(`${LOGOUT_TOKEN}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`)
      expect([...visitor.jar.keys()]).toEqual([])
      // Drupal keeps the session, so the server says so, once and without its token. The sign-in with none says nothing.
      expect(state.logged).toEqual([expect.stringContaining('A Drupal session was left open at a sign-in')])
      expect(state.logged.join()).not.toContain('logout-1')
    })

    it.each(places)('leaves the cookies of a newer sign-in alone when the failure comes late, with %s', async (_name, auth, next) => {
      state.config = config(auth)
      backend()
      const visitor = await browser()
      await next(visitor)
      const drupal = globalThis.fetch
      let release!: () => void
      const held = new Promise<void>((resolve) => { release = resolve })
      const asked = failing(async () => { await held; return answer() })
      const late = next(visitor)
      await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
      // The browser signs in again in another tab, once Drupal has dropped the first session by itself.
      vi.stubGlobal('fetch', drupal)
      visitor.jar.delete(SESSION_COOKIE)
      expect((await next(visitor)).status).toBeLessThan(300)
      const kept = Object.fromEntries(visitor.jar)
      expect(kept).toMatchObject({ [SESSION_COOKIE]: 'session-2', [LOGOUT_TOKEN]: 'logout-2' })
      release()
      const response = await late

      expect(response.status).toBe(status)
      expect(response.headers.getSetCookie()).toEqual([])
      expect(Object.fromEntries(visitor.jar)).toEqual(kept)
    })

    it.each(places)('leaves the cookie of a session it did not open, with %s', async (_name, auth, next) => {
      state.config = config(auth)
      const asked = failing(answer)
      const visitor = await browser({ [SESSION_COOKIE]: 'session-theirs' })
      expect((await next(visitor)).status).toBe(status)
      expect(asked).toHaveBeenCalledTimes(1)
      expect(visitor.jar.get(SESSION_COOKIE)).toBe('session-theirs')
    })
  })

  it.each<[string, Record<string, unknown>, (visitor: Awaited<ReturnType<typeof browser>>) => Promise<Response>]>([
    ['a sign-in with no password', {}, ({ signIn }) => signIn('editor', '')],
    ['a sign-in with no password, with auth.credentials', { passwordSession: false, credentials: true }, ({ post }) => post(SESSION_ROUTE, { username: 'editor' })],
    ['a code\'s sign-in', {}, ({ post }) => post('/api/_druxt/auth/token', { grant_type: 'authorization_code', code: 'c', code_verifier: 'v', redirect_uri: `${SITE}/callback` })],
    ['a sign-in over a session Drupal still has', {}, ({ signIn }) => signIn()],
  ])('logs the session before when Drupal does not close it at %s', async (_name, auth, next) => {
    state.config = config(auth)
    backend({ 'POST /user/logout': () => json({}, 500) })
    const visitor = await browser()
    await (auth.credentials ? visitor.post(SESSION_ROUTE, editor) : visitor.signIn())
    expect(state.logged).toEqual([])
    await next(visitor)
    expect(state.logged).toEqual([expect.stringContaining('A Drupal session was left open at a sign-in')])
  })

  it('names auth.drupalLogout when it is no path on Drupal and the login fails', async () => {
    backend()
    const visitor = await browser()
    await visitor.signIn()
    state.config = config({ drupalLogout: 'user/logout' })
    failing(unreachable)
    expect((await visitor.signIn()).status).toBe(500)
    expect(state.logged).toEqual([expect.stringMatching(/left open at a sign-in: druxt\.auth\.drupalLogout is not a path/)])
  })

  it('asks Drupal to close the session before when the login alone failed', async () => {
    let down = false
    const sessions = userSessions(accounts)
    const { calls } = backend({ ...sessions.routes, 'POST /user/login': (call) => {
      if (down) throw new TypeError('fetch failed')
      return (sessions.routes['POST /user/login'] as (call: Call) => Response)(call)
    } })
    const visitor = await browser()
    expect((await visitor.signIn()).status).toBe(200)
    expect(sessions.open.size).toBe(1)
    down = true
    calls.length = 0
    expect((await visitor.signIn()).status).toBe(500)
    expect(requested(calls)).toEqual(['POST /user/login?_format=json', 'POST /user/logout?_format=json&token=logout-1'])
    expect(sessions.open.size).toBe(0)
    expect([...visitor.jar.keys()]).toEqual([])
  })

  // The session before is ended by then, so each later request that fails leaves none of its cookies.
  it.each([
    ['the login after it', 'POST /user/login?_format=json', 2],
    ['the token request', 'POST /oauth/token', 1],
  ])('leaves no cookie of the session before when Drupal closed it and %s never reaches Drupal', async (_name, failed, turn) => {
    const { open } = backend()
    const visitor = await browser()
    expect((await visitor.signIn()).status).toBe(200)
    const drupal = globalThis.fetch
    let turns = 0
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (`${init.method} ${new URL(url).pathname}${new URL(url).search}` === failed && ++turns === turn) throw new TypeError('fetch failed')
      return drupal(url, init)
    })
    expect((await visitor.signIn()).status).toBe(500)
    expect(turns).toBeGreaterThanOrEqual(turn)
    expect(open.size).toBe(0)
    expect([...visitor.jar.keys()]).toEqual([])
  })
})

// A sign-in that opened no Drupal session leaves tokens and no logout token. That is a code sign-in, or one from before
// the site turned the option on. The next sign-in there still follows the browser's own session, and no other browser's.
describe('a sign-in in a browser with no logout token, when Drupal fails the login late', () => {
  const SESSION_ROUTE = '/api/_druxt/auth/session'
  const editor = { username: 'editor', password: accounts.editor.pass }
  type Visitor = Awaited<ReturnType<typeof browser>>
  const places: Array<[string, Record<string, unknown>, (visitor: Visitor) => Promise<Response>]> = [
    ['auth.passwordSession', {}, ({ signIn }) => signIn()],
    ['auth.credentials', { passwordSession: false, credentials: true }, ({ post }) => post(SESSION_ROUTE, editor)],
  ]
  /** The cookies of a session the server holds, for one browser. */
  const tokens = (name: string) => ({
    'druxt.auth.access_token': `access-${name}`,
    'druxt.auth.refresh_token': `refresh-${name}`,
    'druxt.auth.session': 'on',
  })
  /** The same session from a Consumer without the refresh grant. */
  const accessOnly = (name: string) => ({ 'druxt.auth.access_token': `access-${name}`, 'druxt.auth.session': 'on' })

  /** Starts a sign-in whose login waits until it is released, and then fails. Every later login is answered. */
  const failLate = async (visitor: Visitor, next: (visitor: Visitor) => Promise<Response>) => {
    const drupal = globalThis.fetch
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const asked = vi.fn(async () => { await held; return json({}, 503) })
    vi.stubGlobal('fetch', asked)
    const late = next(visitor)
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
    vi.stubGlobal('fetch', drupal)
    return async () => {
      release()
      return late
    }
  }

  describe.each(places)('with %s', (_name, auth, next) => {
    beforeEach(() => { state.config = config(auth) })

    it.each([
      ['tokens', tokens('a'), tokens('b')],
      ['an access token alone', accessOnly('a'), accessOnly('b')],
      ['tokens, and the other has no session', tokens('a'), {}],
    ])('clears the session before when another browser signs in meanwhile, with %s', async (_held, own, others) => {
      backend()
      const [visitor, other] = [await browser(own), await browser(others)]
      const finish = await failLate(visitor, next)
      expect((await next(other)).status).toBeLessThan(300)
      const kept = Object.fromEntries(other.jar)
      expect((await finish()).status).toBe(503)
      expect([...visitor.jar.keys()]).toEqual([])
      expect(Object.fromEntries(other.jar)).toEqual(kept)
    })

    it('clears the session before when another browser signs out meanwhile', async () => {
      backend()
      const [visitor, other] = [await browser(tokens('a')), await browser(tokens('b'))]
      const finish = await failLate(visitor, next)
      expect((await other.post('/api/_druxt/auth/logout')).status).toBe(204)
      expect((await finish()).status).toBe(503)
      expect([...visitor.jar.keys()]).toEqual([])
    })

    it('clears the session before when a browser with a logout token signs in meanwhile', async () => {
      backend()
      const [visitor, other] = [await browser(tokens('a')), await browser({ ...tokens('b'), [LOGOUT_TOKEN]: 'logout-b' })]
      const finish = await failLate(visitor, next)
      expect((await next(other)).status).toBeLessThan(300)
      expect((await finish()).status).toBe(503)
      expect([...visitor.jar.keys()]).toEqual([])
    })

    it.each([
      ['tokens', tokens('a')],
      ['an access token alone', accessOnly('a')],
      ['no session', {}],
    ])('leaves the cookies of the browser\'s own newer sign-in alone, with %s', async (_held, own) => {
      backend()
      const visitor = await browser(own)
      const finish = await failLate(visitor, next)
      expect((await next(visitor)).status).toBeLessThan(300)
      const kept = Object.fromEntries(visitor.jar)
      expect(kept).toMatchObject({ [SESSION_COOKIE]: 'session-1', [LOGOUT_TOKEN]: 'logout-1' })
      const response = await finish()
      expect(response.status).toBe(503)
      expect(response.headers.getSetCookie()).toEqual([])
      expect(Object.fromEntries(visitor.jar)).toEqual(kept)
    })

    // Each of these clears the browser's tokens, so the sign-in after it is sent with none.
    it.each<[string, (visitor: Visitor) => Promise<Response>]>([
      ['a sign-out', ({ post }) => post('/api/_druxt/auth/logout')],
      ['a refused sign-in', ({ post }) => post(auth.credentials ? SESSION_ROUTE : '/api/_druxt/auth/token', { grant_type: 'password', username: 'editor', password: 'wrong' })],
      ['a sign-in with no password', ({ post }) => post(auth.credentials ? SESSION_ROUTE : '/api/_druxt/auth/token', { grant_type: 'password', username: 'editor' })],
      ['a refused refresh', ({ post }) => post('/api/_druxt/auth/token', { grant_type: 'refresh_token' })],
    ])('leaves the cookies of the browser\'s own newer sign-in alone when it comes after %s', async (_name, between) => {
      backend()
      const visitor = await browser(tokens('a'))
      const finish = await failLate(visitor, next)
      await between(visitor)
      expect([...visitor.jar.keys()]).toEqual([])
      expect((await next(visitor)).status).toBeLessThan(300)
      const kept = Object.fromEntries(visitor.jar)
      const response = await finish()
      expect(response.status).toBe(503)
      expect(response.headers.getSetCookie()).toEqual([])
      expect(Object.fromEntries(visitor.jar)).toEqual(kept)
    })

    it('leaves the cookies of the browser\'s own newer sign-in alone when it comes after a refresh', async () => {
      const { calls } = backend({ 'POST /oauth/token': () => json({ token_type: 'Bearer', access_token: 'access-new', refresh_token: 'refresh-new', expires_in: 300 }) })
      const visitor = await browser(tokens('a'))
      const finish = await failLate(visitor, next)
      expect((await visitor.post('/api/_druxt/auth/token', { grant_type: 'refresh_token' })).status).toBe(200)
      expect(requested(calls)).toEqual(['POST /oauth/token'])
      expect(visitor.jar.get('druxt.auth.refresh_token')).toBe('refresh-new')
      expect((await next(visitor)).status).toBeLessThan(300)
      const kept = Object.fromEntries(visitor.jar)
      const response = await finish()
      expect(response.status).toBe(503)
      expect(response.headers.getSetCookie()).toEqual([])
      expect(Object.fromEntries(visitor.jar)).toEqual(kept)
    })

    it('clears the browser\'s session when only a refresh came meanwhile', async () => {
      backend({ 'POST /oauth/token': () => json({ token_type: 'Bearer', access_token: 'access-new', refresh_token: 'refresh-new', expires_in: 300 }) })
      const visitor = await browser(tokens('a'))
      const finish = await failLate(visitor, next)
      expect((await visitor.post('/api/_druxt/auth/token', { grant_type: 'refresh_token' })).status).toBe(200)
      expect((await finish()).status).toBe(503)
      expect([...visitor.jar.keys()]).toEqual([])
    })

    it('keeps two browsers with logout tokens apart', async () => {
      backend()
      const [visitor, other] = [await browser(tokens('a')), await browser(tokens('b'))]
      await next(visitor)
      await next(other)
      expect([visitor.jar.get(LOGOUT_TOKEN), other.jar.get(LOGOUT_TOKEN)]).toEqual(['logout-1', 'logout-2'])
      const finish = await failLate(visitor, next)
      other.jar.delete(SESSION_COOKIE)
      expect((await next(other)).status).toBeLessThan(300)
      const kept = Object.fromEntries(other.jar)
      expect((await finish()).status).toBe(503)
      expect([...visitor.jar.keys()]).toEqual([])
      expect(Object.fromEntries(other.jar)).toEqual(kept)
    })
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
