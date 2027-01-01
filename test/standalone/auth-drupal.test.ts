import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetch, setup, url } from '@nuxt/test-utils/e2e'
import backend from '../../examples/drupal/modules/druxt_examples/druxt_examples.sign-in.json'
import { drupalFront } from './drupal-front'
import { configGet, drush, hasDrush } from './drush'
import { installPackages } from './installed'

const RUN = randomUUID().slice(0, 8)
// This run's own password, never a fixed string in the repository.
const PASS = randomUUID()
const EDITOR = `druxt-auth-drupal-editor-${RUN}`
const OTHER = `druxt-auth-drupal-other-${RUN}`
// An editor whose roles may not approve the code grant.
const WITHOUT_GRANT = `druxt-auth-drupal-plain-${RUN}`
// This run's own too, so a run that overlaps with it removes neither. The fixture reads both from the environment.
const CLIENT = `druxt-auth-drupal-${RUN}`
const SCOPE = `druxt_auth_drupal_${RUN}`
const ROLE = SCOPE
const TITLE = `Druxt Drupal session test ${RUN}`

const php = (code: string) => drush(['php:eval', code])

// Two editors with this run's password, and a role of the test's own that may approve the code grant and edit pages.
// A scope for that role alone, so a token reads less than an editor's session: no content overview. The site's public
// Consumer that authorizes automatically, a confidential Consumer that signs in as the first editor, and an
// unpublished page only an editor may read.
const SET_UP = `
use Drupal\\simple_oauth\\Entity\\Oauth2Scope;
use Drupal\\simple_oauth\\Oauth2ScopeInterface;
$types = \\Drupal::entityTypeManager();
$role = \\Drupal\\user\\Entity\\Role::create(['id' => '${ROLE}', 'label' => 'Druxt Drupal session test']);
foreach (['access content', 'view any unpublished content', 'edit any page content', 'use editorial transition create_new_draft'] as $permission) $role->grantPermission($permission);
$role->save();
foreach (['${EDITOR}', '${OTHER}'] as $name) {
  $user = $types->getStorage('user')->create(['name' => $name, 'mail' => "$name@example.com", 'status' => 1, 'pass' => '${PASS}']);
  $user->addRole('editor');
  $user->addRole('${ROLE}');
  $user->save();
}
$types->getStorage('user')->create(['name' => '${WITHOUT_GRANT}', 'mail' => '${WITHOUT_GRANT}@example.com', 'status' => 1, 'pass' => '${PASS}', 'roles' => ['editor']])->save();
Oauth2Scope::create(['id' => '${SCOPE}', 'name' => '${SCOPE}', 'description' => 'A Druxt test editor.', 'grant_types' => ['authorization_code' => ['status' => TRUE], 'password' => ['status' => TRUE], 'refresh_token' => ['status' => TRUE]], 'umbrella' => FALSE, 'granularity_id' => Oauth2ScopeInterface::GRANULARITY_ROLE, 'granularity_configuration' => ['role' => '${ROLE}']])->save();
$types->getStorage('consumer')->create(['client_id' => '${CLIENT}', 'label' => 'Druxt Drupal session test', 'confidential' => FALSE, 'pkce' => TRUE, 'automatic_authorization' => TRUE, 'redirect' => 'http://127.0.0.1:9/callback', 'grant_types' => ['authorization_code', 'password', 'refresh_token'], 'scopes' => [['scope_id' => '${SCOPE}']]])->save();
$node = $types->getStorage('node')->create(['type' => 'page', 'title' => '${TITLE}', 'status' => 0, 'moderation_state' => 'draft', 'uid' => 1]);
$node->save();
print json_encode(['uuid' => $node->uuid()]);
`
const TEAR_DOWN = `
$types = \\Drupal::entityTypeManager();
foreach ($types->getStorage('node')->loadByProperties(['title' => '${TITLE}']) as $node) $node->delete();
foreach (['${CLIENT}'] as $id) foreach ($types->getStorage('consumer')->loadByProperties(['client_id' => $id]) as $consumer) $consumer->delete();
if ($scope = \\Drupal\\simple_oauth\\Entity\\Oauth2Scope::load('${SCOPE}')) $scope->delete();
foreach (['${EDITOR}', '${OTHER}', '${WITHOUT_GRANT}'] as $name) foreach ($types->getStorage('user')->loadByProperties(['name' => $name]) as $user) $user->delete();
if ($role = \\Drupal\\user\\Entity\\Role::load('${ROLE}')) $role->delete();
`
const LEFT = `
$types = \\Drupal::entityTypeManager();
print json_encode([
  'users' => count($types->getStorage('user')->loadByProperties(['name' => ['${EDITOR}', '${OTHER}', '${WITHOUT_GRANT}']])),
  'consumers' => count($types->getStorage('consumer')->loadByProperties(['client_id' => ['${CLIENT}']])),
  'scopes' => \\Drupal\\simple_oauth\\Entity\\Oauth2Scope::load('${SCOPE}') ? 1 : 0,
  'roles' => \\Drupal\\user\\Entity\\Role::load('${ROLE}') ? 1 : 0,
  'nodes' => count($types->getStorage('node')->loadByProperties(['title' => '${TITLE}'])),
]);
`

/** The `Set-Cookie` headers of a response, by cookie name. The last one set for a name wins, as in a browser. */
const setCookies = (response: Response): Record<string, string> =>
  Object.fromEntries(response.headers.getSetCookie().map((cookie) => [cookie.slice(0, cookie.indexOf('=')), cookie]))
/** Whether a `Set-Cookie` header deletes its cookie. */
const deletes = (cookie?: string) => /max-age=0|expires=thu, 01[ -]jan[ -]1970/i.test(cookie || '')
/** The `Cookie` header a browser sends back for the cookies it keeps. */
const cookieHeader = (cookies: Record<string, string>): string =>
  Object.values(cookies).filter((cookie) => !deletes(cookie)).map((cookie) => cookie.split(';')[0]).join('; ')
/** The name of Drupal's session cookie among a response's cookies. */
const drupalCookie = (cookies: Record<string, string>) => Object.keys(cookies).find((name) => /^S?SESS[0-9a-f]+$/.test(name))

describe.skipIf(!hasDrush)('@druxt/core, sign-in with a Drupal session on the example backend', async () => {
  // Every request goes on to the backend as it came, recorded: the password grant, the refresh, Drupal's login,
  // logout, password reset, authorize step and code grant are the backend's own.
  const front = await drupalFront()
  /** The grants the site's server asked Drupal's token endpoint for. */
  const grantsAsked = () => front.received.filter((request) => request.url === '/oauth/token').map((request) => new URLSearchParams(request.body).get('grant_type'))
  process.env.DRUXT_AUTH_DRUPAL_BACKEND = front.origin
  process.env.DRUXT_AUTH_DRUPAL_CLIENT = CLIENT
  process.env.DRUXT_AUTH_DRUPAL_SCOPE = SCOPE
  let uuid: string
  installPackages('auth-drupal', ['client', 'core'])
  beforeAll(() => {
    try {
      uuid = (JSON.parse(php(SET_UP).split('\n').pop()!) as { uuid: string }).uuid
    } catch (error) {
      php(TEAR_DOWN)
      throw error
    }
  })
  afterAll(async () => {
    php(TEAR_DOWN)
    expect(JSON.parse(php(LEFT).split('\n').pop()!)).toEqual({ users: 0, consumers: 0, scopes: 0, roles: 0, nodes: 0 })
    await front.close()
  })

  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/auth-drupal', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    redirect: 'manual',
  })
  // As the browser's client asks: with the site's `auth.scope`.
  const signIn = (username: string, headers: Record<string, string> = {}) =>
    post('/api/_druxt/auth/token', { grant_type: 'password', username, password: PASS, scope: SCOPE }, headers)
  /** An editor's unpublished page through the proxy, with the given cookies and no token of the site's. */
  const readPage = (cookie: string) => fetch(`/jsonapi/node/page/${uuid}`, { headers: { cookie } })
  /** A Drupal session opened on the backend directly, under the front's host, as another visitor left it. */
  const drupalLogin = async (name: string) => {
    const response = await globalThis.fetch(`${front.origin}/user/login?_format=json`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, pass: PASS }) })
    const cookies = setCookies(response)
    const { logout_token: token } = await response.json() as { logout_token: string }
    return { cookie: cookieHeader({ session: cookies[drupalCookie(cookies)!]! }), token }
  }
  const drupalLogout = ({ cookie, token }: { cookie: string, token: string }) =>
    globalThis.fetch(`${front.origin}/user/logout?_format=json&token=${token}`, { method: 'POST', headers: { cookie } })

  /** The site's callback page, set as the public Consumer's redirect URI. The site's port is known once it serves. */
  const callbackOnSite = () => {
    const callback = url('/callback')
    php(`$c = current(\\Drupal::entityTypeManager()->getStorage('consumer')->loadByProperties(['client_id' => '${CLIENT}'])); $c->set('redirect', '${callback}'); $c->save();`)
    return callback
  }

  it('opens a Drupal session with the password sign-in, which Drupal reads through the proxy, and closes it at the sign-out', async () => {
    const anonymous = await readPage('')
    expect(anonymous.status).not.toBe(200)

    const response = await signIn(EDITOR)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ token_type: 'Bearer', expires_in: expect.any(Number) })
    const cookies = setCookies(response)
    const name = drupalCookie(cookies)
    // Drupal's own session cookie, for the site's host: no Domain names the backend's.
    expect(name).toBeDefined()
    expect(cookies[name!]).toMatch(/; HttpOnly/i)
    expect(cookies[name!]).not.toMatch(/; Domain=/i)
    expect(cookies['druxt.auth.logout_token']).toMatch(/; HttpOnly/i)

    // Drupal's session, alone, reads as the editor.
    const session = cookieHeader({ [name!]: cookies[name!]! })
    const read = await readPage(session)
    expect(read.status).toBe(200)
    expect(((await read.json()) as { data: { attributes: { title: string } } }).data.attributes.title).toBe(TITLE)
    // A request meant to be anonymous reads as nobody, with every one of those cookies in the browser.
    const asNobody = await fetch(`/jsonapi/node/page/${uuid}`, { headers: { 'cookie': cookieHeader(cookies), 'x-druxt-auth': 'none' } })
    expect(asNobody.status).toBe(anonymous.status)

    const out = await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader(cookies) } })
    expect(out.status).toBe(204)
    const cleared = setCookies(out)
    expect(deletes(cleared[name!])).toBe(true)
    expect(deletes(cleared['druxt.auth.logout_token'])).toBe(true)
    // Drupal ended the session: the old cookie reads as nobody, through the proxy and on Drupal itself.
    expect((await readPage(session)).status).not.toBe(200)
    expect((await globalThis.fetch(`${front.origin}/jsonapi/node/page/${uuid}`, { headers: { cookie: session } })).status).not.toBe(200)
  })

  it('refreshes a session with Drupal\'s refresh token, and the Drupal session stays open', async () => {
    const cookies = setCookies(await signIn(EDITOR))
    const name = drupalCookie(cookies)!
    const session = cookieHeader({ [name]: cookies[name]! })
    try {
      const refreshed = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token' }, { cookie: cookieHeader(cookies) })
      expect(refreshed.status).toBe(200)
      expect(await refreshed.json()).toEqual({ token_type: 'Bearer', expires_in: expect.any(Number) })
      const rotated = setCookies(refreshed)
      expect(rotated['druxt.auth.refresh_token']).toMatch(/; HttpOnly/i)
      expect(rotated['druxt.auth.refresh_token']!.split(';')[0]).not.toBe(cookies['druxt.auth.refresh_token']!.split(';')[0])
      expect(grantsAsked().at(-1)).toBe('refresh_token')
      // The new token reads as the editor, and the Drupal session is still the editor's.
      const read = await fetch(`/jsonapi/node/page/${uuid}`, { headers: { cookie: cookieHeader(Object.fromEntries(Object.entries({ ...cookies, ...rotated }).filter(([cookie]) => cookie.startsWith('druxt.auth.')))) } })
      expect(read.status).toBe(200)
      expect((await readPage(session)).status).toBe(200)
      Object.assign(cookies, rotated)
    } finally {
      await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader(cookies) } })
    }
  })

  it('ends the session and its Drupal session when Drupal refuses the refresh', async () => {
    const cookies = setCookies(await signIn(EDITOR))
    const name = drupalCookie(cookies)!
    const session = cookieHeader({ [name]: cookies[name]! })
    // Drupal revokes every token of this run's editor, and no other account's.
    expect(php(`$types = \\Drupal::entityTypeManager();
$user = current($types->getStorage('user')->loadByProperties(['name' => '${EDITOR}']));
$tokens = $types->getStorage('oauth2_token')->loadByProperties(['auth_user_id' => $user->id()]);
foreach ($tokens as $token) { $token->revoke(); $token->save(); }
print count($tokens) > 0 ? 'revoked' : 'none';`)).toBe('revoked')
    const refused = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token' }, { cookie: cookieHeader(cookies) })
    expect(refused.status).toBe(400)
    const cleared = setCookies(refused)
    for (const cookie of ['druxt.auth.access_token', 'druxt.auth.refresh_token', 'druxt.auth.session', 'druxt.auth.logout_token']) expect(deletes(cleared[cookie])).toBe(true)
    expect((await readPage(session)).status).not.toBe(200)
  }, 60_000)

  // A tab can send the refresh token from before another tab's refresh. The browser has the newer session's cookies by then.
  it('leaves the newer session and its Drupal session alone when a spent refresh token is sent again', async () => {
    const cookies = setCookies(await signIn(EDITOR))
    const name = drupalCookie(cookies)!
    const session = cookieHeader({ [name]: cookies[name]! })
    const spent = cookieHeader(cookies)
    try {
      const refreshed = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token' }, { cookie: spent })
      expect(refreshed.status).toBe(200)
      Object.assign(cookies, setCookies(refreshed))
      // A refresh joins one Drupal answered within ten seconds, so the spent token is sent once that has passed.
      await new Promise((done) => setTimeout(done, 10_500))
      const grants = grantsAsked().length
      const late = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token' }, { cookie: spent })
      expect(late.status).toBe(409)
      expect(await late.json()).toMatchObject({ error: 'session_refreshed' })
      expect(late.headers.getSetCookie()).toEqual([])
      // Drupal was asked, and refused the spent token.
      expect(grantsAsked().length).toBe(grants + 1)
      expect((await readPage(session)).status).toBe(200)
      // The newer session goes on: its refresh token still works.
      const next = await post('/api/_druxt/auth/token', { grant_type: 'refresh_token' }, { cookie: cookieHeader(cookies) })
      expect(next.status).toBe(200)
      Object.assign(cookies, setCookies(next))
    } finally {
      await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader(cookies) } })
    }
  }, 60_000)

  it('saves through the proxy for a visitor signed in with a Drupal session, with no CSRF token from the browser', async () => {
    const cookies = setCookies(await signIn(EDITOR))
    try {
      const saved = await fetch(`/jsonapi/node/page/${uuid}`, {
        method: 'PATCH',
        headers: { 'cookie': cookieHeader(cookies), 'content-type': 'application/vnd.api+json', 'accept': 'application/vnd.api+json' },
        body: JSON.stringify({ data: { type: 'node--page', id: uuid, attributes: { title: TITLE } } }),
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
      expect(((await saved.json()) as { data: { attributes: { title: string } } }).data.attributes.title).toBe(TITLE)
    } finally {
      await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader(cookies) } })
    }
  })

  it('refuses a sign-in over another person\'s Drupal session, and leaves that session as it was', async () => {
    const other = await drupalLogin(OTHER)
    try {
      expect((await readPage(other.cookie)).status).toBe(200)
      const grants = grantsAsked().length
      const response = await signIn(EDITOR, { cookie: other.cookie })
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ error: 'session_in_use' })
      // No token was asked for, and the browser got no session of the site's.
      expect(grantsAsked().length).toBe(grants)
      expect(Object.keys(setCookies(response)).filter((name) => name.startsWith('druxt.auth.') && !deletes(setCookies(response)[name]))).toEqual([])
      expect((await readPage(other.cookie)).status).toBe(200)
    } finally {
      await drupalLogout(other)
    }
  })

  it('asks Drupal to mail a reset link, and answers 204 alike for an account Drupal has and one it lacks', async () => {
    // Drupal's test mail collector keeps each mail in state, in place of sending it.
    const mailer = configGet('system.mail', 'interface.default')
    const collected = 'system.test_mail_collector'
    const kept = php(`print json_encode(\\Drupal::state()->get('${collected}'));`)
    drush(['config:set', '-y', 'system.mail', 'interface.default', 'test_mail_collector'])
    php(`\\Drupal::state()->delete('${collected}');`)
    try {
      for (const body of [{ name: EDITOR }, { mail: `${EDITOR}@example.com` }, { name: `nobody-${RUN}` }, { mail: `nobody-${RUN}@example.com` }]) {
        const response = await post('/api/_druxt/auth/password', body)
        expect(response.status).toBe(204)
        expect(await response.text()).toBe('')
        expect(response.headers.getSetCookie()).toEqual([])
      }
      const mails = JSON.parse(php(`print json_encode(array_map(fn ($mail) => ['id' => $mail['id'], 'to' => $mail['to']], \\Drupal::state()->get('${collected}', [])));`)) as Array<{ id: string, to: string }>
      expect(mails).toEqual([
        { id: 'user_password_reset', to: `${EDITOR}@example.com` },
        { id: 'user_password_reset', to: `${EDITOR}@example.com` },
      ])
    } finally {
      drush(['config:set', '-y', 'system.mail', 'interface.default', mailer])
      php(kept === 'null' ? `\\Drupal::state()->delete('${collected}');` : `\\Drupal::state()->set('${collected}', json_decode('${kept.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}', TRUE));`)
    }
  })

  it('signs in with a username and password through Drupal\'s authorize step, with no password grant and no secret', async () => {
    const callback = callbackOnSite()
    const tokenRequests = () => front.received.filter((request) => request.url === '/oauth/token')
    const before = tokenRequests().length

    const opened = await post('/api/_druxt/auth/session', { username: EDITOR, password: PASS })
    expect(opened.status).toBe(204)
    const cookies = setCookies(opened)
    const name = drupalCookie(cookies)!
    expect(name).toBeDefined()
    expect(cookies['druxt.auth.logout_token']).toMatch(/; HttpOnly/i)

    // The browser takes Drupal's authorize step on the site's own origin, with Drupal's session cookie.
    const verifier = `${randomUUID()}${randomUUID()}`
    const state = randomUUID()
    const query = new URLSearchParams({ response_type: 'code', client_id: CLIENT, redirect_uri: callback, scope: SCOPE, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
    const authorized = await fetch(`/oauth/authorize?${query}`, { headers: { cookie: cookieHeader({ [name]: cookies[name]! }) }, redirect: 'manual' })
    expect(authorized.status).toBe(302)
    const back = new URL(authorized.headers.get('location')!)
    expect(`${back.origin}${back.pathname}`).toBe(callback)
    expect(back.searchParams.get('error')).toBeNull()
    expect(back.searchParams.get('state')).toBe(state)
    const code = back.searchParams.get('code')!
    expect(code).toBeTruthy()

    const exchanged = await post('/api/_druxt/auth/token', { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: callback }, { cookie: cookieHeader(cookies) })
    expect(exchanged.status).toBe(200)
    const tokens = setCookies(exchanged)
    expect(tokens['druxt.auth.access_token']).toMatch(/; HttpOnly/i)
    // The token reads as the editor, through the proxy, with no Drupal session.
    const read = await fetch(`/jsonapi/node/page/${uuid}`, { headers: { cookie: cookieHeader(tokens) } })
    expect(read.status).toBe(200)

    // Drupal was asked for one token, by the code grant, with no secret: the public Consumer has none.
    const sent = tokenRequests().slice(before).map((request) => Object.fromEntries(new URLSearchParams(request.body)))
    expect(sent.map((form) => form.grant_type)).toEqual(['authorization_code'])
    expect(sent[0]).not.toHaveProperty('client_secret')

    const out = await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader({ ...cookies, ...tokens }) } })
    expect(out.status).toBe(204)
    expect(deletes(setCookies(out)[name])).toBe(true)
  })

  // The backend's own account for tests has no role but authenticated, which the backend lets grant codes.
  it('signs in the backend\'s ordinary account through Drupal\'s authorize step', async () => {
    const callback = callbackOnSite()
    const opened = await post('/api/_druxt/auth/session', { username: backend.user.name, password: backend.user.pass })
    expect(opened.status).toBe(204)
    const cookies = setCookies(opened)
    const name = drupalCookie(cookies)!
    const verifier = `${randomUUID()}${randomUUID()}`
    const query = new URLSearchParams({ response_type: 'code', client_id: CLIENT, redirect_uri: callback, scope: SCOPE, state: RUN, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
    const authorized = await fetch(`/oauth/authorize?${query}`, { headers: { cookie: cookieHeader({ [name]: cookies[name]! }) }, redirect: 'manual' })
    expect(authorized.status).toBe(302)
    const back = new URL(authorized.headers.get('location')!)
    expect(back.searchParams.get('error')).toBeNull()
    const exchanged = await post('/api/_druxt/auth/token', { grant_type: 'authorization_code', code: back.searchParams.get('code'), code_verifier: verifier, redirect_uri: callback }, { cookie: cookieHeader(cookies) })
    expect(exchanged.status).toBe(200)
    const tokens = setCookies(exchanged)
    expect(tokens['druxt.auth.access_token']).toMatch(/; HttpOnly/i)
    const out = await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader({ ...cookies, ...tokens }) } })
    expect(out.status).toBe(204)
  })

  // The callback page then asks the sign-out route, as it does for any sign-in that fails there.
  it('sends back with access_denied a visitor whose role may not grant codes, and the sign-out closes the session it opened', async () => {
    const callback = callbackOnSite()
    // The backend lets the authenticated role grant codes. For this test alone, it does not.
    drush(['role:perm:remove', 'authenticated', 'grant simple_oauth codes'])
    try {
      await refusedAtAuthorize(callback)
    } finally {
      drush(['role:perm:add', 'authenticated', 'grant simple_oauth codes'])
    }
    expect(php("print \\Drupal\\user\\Entity\\Role::load('authenticated')->hasPermission('grant simple_oauth codes') ? 'yes' : 'no';")).toBe('yes')
  })

  const refusedAtAuthorize = async (callback: string) => {
    const opened = await post('/api/_druxt/auth/session', { username: WITHOUT_GRANT, password: PASS })
    expect(opened.status).toBe(204)
    const cookies = setCookies(opened)
    const name = drupalCookie(cookies)!
    const session = cookieHeader({ [name]: cookies[name]! })
    const query = new URLSearchParams({ response_type: 'code', client_id: CLIENT, redirect_uri: callback, scope: SCOPE, state: RUN, code_challenge: createHash('sha256').update(RUN).digest('base64url'), code_challenge_method: 'S256' })
    const authorized = await fetch(`/oauth/authorize?${query}`, { headers: { cookie: session }, redirect: 'manual' })
    expect(authorized.status).toBe(302)
    const back = new URL(authorized.headers.get('location')!)
    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.get('code')).toBeNull()
    expect((await readPage(session)).status).toBe(200)

    const out = await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie: cookieHeader(cookies) } })
    expect(out.status).toBe(204)
    expect((await readPage(session)).status).not.toBe(200)
  }

  it('proxies Drupal\'s five session paths, and keeps a form\'s post without _format away from Drupal', async () => {
    const login = await post('/user/login?_format=json', { name: OTHER, pass: PASS })
    expect(login.status).toBe(200)
    const { current_user: user, logout_token: logoutToken } = await login.json() as { current_user: { name: string }, logout_token: string }
    expect(user.name).toBe(OTHER)
    const cookies = setCookies(login)
    const name = drupalCookie(cookies)!
    expect(cookies[name]).not.toMatch(/; Domain=/i)
    const cookie = cookieHeader({ [name]: cookies[name]! })
    try {
      // The session's CSRF token, which is not an anonymous visitor's.
      const token = await fetch('/session/token', { headers: { cookie } })
      expect(token.status).toBe(200)
      const anonymous = await (await fetch('/session/token')).text()
      expect((await token.text()).length).toBe(43)
      expect(anonymous.length).toBe(43)
      // Drupal's authorize step reads the session: it sends a visitor without one to Drupal's login.
      const query = new URLSearchParams({ response_type: 'code', client_id: CLIENT, redirect_uri: callbackOnSite(), scope: SCOPE, code_challenge: createHash('sha256').update(RUN).digest('base64url'), code_challenge_method: 'S256' })
      const authorize = await fetch(`/oauth/authorize?${query}`, { redirect: 'manual' })
      expect(authorize.status).toBe(302)
      expect(authorize.headers.get('location')).toMatch(/^\/(?:en\/)?user\/login\?destination=/)
      // An account Drupal lacks: Drupal mails nothing and answers.
      const reset = await post('/user/password?_format=json', { name: `nobody-${RUN}` })
      expect(reset.status).toBe(200)
      // A form's post, as the login page sends before its scripts load, is turned back and never reaches Drupal.
      const reached = front.received.length
      const form = await fetch('/user/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ name: OTHER, pass: PASS }), redirect: 'manual' })
      expect(form.status).toBe(303)
      expect(form.headers.get('location')).toBe('/user/login')
      expect(front.received.slice(reached).filter((request) => request.url.startsWith('/user/'))).toEqual([])

      const logout = await fetch(`/user/logout?_format=json&token=${logoutToken}`, { method: 'POST', headers: { cookie } })
      expect(logout.status).toBe(204)
      expect(deletes(setCookies(logout)[name])).toBe(true)
      expect((await readPage(cookie)).status).not.toBe(200)
    } finally {
      await drupalLogout({ cookie, token: logoutToken })
    }
  })
})
