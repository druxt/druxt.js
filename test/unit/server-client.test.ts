import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearServerClients, serverAuthConfig, serverAuthOptions, signedInClient } from '../../packages/core/src/runtime/server/signIn'
import { BASE_URL, drupal, index, json, requested } from './fake-drupal'

describe('serverAuthOptions()', () => {
  it('signs in with client credentials when a client id and secret are set', () => {
    expect(serverAuthOptions({ clientId: 'build', clientSecret: 'secret', scope: 'druxt_build' }))
      .toEqual({ clientId: 'build', clientSecret: 'secret', username: undefined, password: undefined, scope: 'druxt_build' })
  })

  it('signs in with the password grant when a username and password are set', () => {
    expect(serverAuthOptions({ clientId: 'build', username: 'bot', password: 'pw' }))
      .toEqual({ clientId: 'build', clientSecret: undefined, username: 'bot', password: 'pw', scope: undefined })
  })

  it('returns undefined, meaning anonymous, without a client id or without a secret and password', () => {
    expect(serverAuthOptions({})).toBeUndefined()
    expect(serverAuthOptions({ clientId: 'build' })).toBeUndefined()
    expect(serverAuthOptions({ clientSecret: 'secret' })).toBeUndefined()
  })

  it('treats empty strings, which an unset runtime config key leaves behind, as unset', () => {
    expect(serverAuthOptions({ clientId: '', clientSecret: '', username: '', password: '', scope: '' })).toBeUndefined()
  })
})

describe('signedInClient()', () => {
  const credentials = { clientId: 'build', clientSecret: 'secret' }

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const stubTokens = (expiresIn: number, fail = false) => {
    const fetchMock = vi.fn(async () => {
      if (fail) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify({ access_token: 'token', token_type: 'Bearer', expires_in: expiresIn }), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('signs in once, and again when the token has expired without a refresh token', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const fetchMock = stubTokens(300)
    const clients = new Map()
    const first = await signedInClient(clients, 'https://drupal.test', {}, credentials)
    expect(await signedInClient(clients, 'https://drupal.test', {}, credentials)).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 301_000)
    // Callers arriving together share the one new sign-in.
    const [a, b] = await Promise.all([
      signedInClient(clients, 'https://drupal.test', {}, credentials),
      signedInClient(clients, 'https://drupal.test', {}, credentials),
    ])
    expect(a).toBe(first)
    expect(b).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  // The module trims the URL at build, and a runtime override such as NUXT_PUBLIC_DRUXT_BASE_URL replaces that value.
  it.each(['https://drupal.test/', 'https://drupal.test///'])('signs in at /oauth/token for a base URL set as %s, and keeps the client of the URL without the slash', async (baseUrl) => {
    const fetchMock = stubTokens(300)
    const clients = new Map()
    const client = await signedInClient(clients, baseUrl, {}, credentials)
    expect(fetchMock.mock.calls.map((call) => String((call as unknown[])[0]))).toEqual(['https://drupal.test/oauth/token'])
    expect(await signedInClient(clients, 'https://drupal.test', {}, credentials)).toBe(client)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps one client per endpoint, scope and secret, as a client keeps those of its first caller', async () => {
    stubTokens(300)
    const clients = new Map()
    const first = await signedInClient(clients, 'https://drupal.test', {}, { ...credentials, scope: 'reader' })
    expect(await signedInClient(clients, 'https://drupal.test', {}, { ...credentials, scope: 'reader' })).toBe(first)
    // The endpoint however it is written.
    expect(await signedInClient(clients, 'https://drupal.test', { endpoint: 'jsonapi/' }, { ...credentials, scope: 'reader' })).toBe(first)
    const scoped = await signedInClient(clients, 'https://drupal.test', {}, { ...credentials, scope: 'editor' })
    expect(scoped).not.toBe(first)
    expect(scoped.options.auth).toMatchObject({ scope: 'editor' })
    const moved = await signedInClient(clients, 'https://drupal.test', { endpoint: '/api' }, { ...credentials, scope: 'reader' })
    expect(moved).not.toBe(first)
    expect(moved.options.endpoint).toBe('/api')
    const rotated = await signedInClient(clients, 'https://drupal.test', {}, { clientId: 'build', clientSecret: 'rotated', scope: 'reader' })
    expect(rotated).not.toBe(first)
    expect(rotated.options.auth).toMatchObject({ clientSecret: 'rotated' })
    const password = { clientId: 'build', username: 'bot', password: 'pw' }
    const bot = await signedInClient(clients, 'https://drupal.test', {}, password)
    expect(await signedInClient(clients, 'https://drupal.test', {}, { ...password, password: 'changed' })).not.toBe(bot)
    expect(clients.size).toBe(6)
  })

  // A client holds its headers from its first caller too. In development, an edit to `druxt.headers` loads the module
  // again in the same process, and the build's reads then go out with the new headers.
  it('keeps a client for each set of headers, and names no header\'s value in its key', async () => {
    stubTokens(300)
    const clients = new Map<string, Promise<unknown>>()
    const one = await signedInClient(clients as never, 'https://drupal.test', { headers: { 'X-Consumer-ID': 'one-value' } }, credentials)
    const two = await signedInClient(clients as never, 'https://drupal.test', { headers: { 'X-Consumer-ID': 'two-value' } }, credentials)
    expect(two).not.toBe(one)
    expect(two.options.headers).toEqual({ 'X-Consumer-ID': 'two-value' })
    // The same headers in another case, and in another order, are the same client's.
    expect(await signedInClient(clients as never, 'https://drupal.test', { headers: { 'x-consumer-id': 'two-value' } }, credentials)).toBe(two)
    const both = await signedInClient(clients as never, 'https://drupal.test', { headers: { A: '1', B: '2' } }, credentials)
    expect(await signedInClient(clients as never, 'https://drupal.test', { headers: { b: '2', a: '1' } }, credentials)).toBe(both)
    // No headers is a client of its own, as before.
    expect(await signedInClient(clients as never, 'https://drupal.test', {}, credentials)).not.toBe(one)
    expect([...clients.keys()].join(' ')).not.toMatch(/one-value|two-value/)
  })

  // The client reads its index, its prefixed links and its resource types by these, and keeps the first caller's.
  it('keeps a client for each set of language prefixes, and for each JSON:API resource config', async () => {
    stubTokens(300)
    const clients = new Map()
    const get = (options: Record<string, unknown>) => signedInClient(clients, 'https://drupal.test', options, credentials)
    const plain = await get({})
    const spanish = await get({ prefixes: { en: '', es: 'spanish' } })
    expect(spanish).not.toBe(plain)
    expect(spanish.options.prefixes).toEqual({ en: '', es: 'spanish' })
    // The same prefixes in another order are the same client's.
    expect(await get({ prefixes: { es: 'spanish', en: '' } })).toBe(spanish)
    expect(await get({ prefixes: { en: '', es: 'es' } })).not.toBe(spanish)
    // No prefixes is written as none, and as an empty object.
    expect(await get({ prefixes: {} })).toBe(plain)

    const renamed = await get({ jsonapiResourceConfig: 'resource_config--resource_config' })
    expect(renamed).not.toBe(plain)
    expect(renamed.options.jsonapiResourceConfig).toBe('resource_config--resource_config')
  })

  // A request without a langcode goes under the default language's prefix, so a client is kept for each default.
  it('keeps a client for each default language', async () => {
    stubTokens(300)
    const clients = new Map()
    const get = (options: Record<string, unknown>) => signedInClient(clients, 'https://drupal.test', options, credentials)
    const english = await get({ prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' })
    expect(english.options.defaultLangcode).toBe('en')
    expect(await get({ prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' })).toBe(english)
    const spanish = await get({ prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'es' })
    expect(spanish).not.toBe(english)
    expect(spanish.urlPrefix()).toBe('es')
  })

  it('names no secret or password in a client\'s key', async () => {
    stubTokens(300)
    const clients = new Map<string, Promise<unknown>>()
    await signedInClient(clients as never, 'https://drupal.test', {}, { clientId: 'build', clientSecret: 'hunter2-secret', scope: 'reader' })
    await signedInClient(clients as never, 'https://drupal.test', {}, { clientId: 'build', username: 'bot', password: 'hunter2-password' })
    expect([...clients.keys()].join(' ')).not.toMatch(/hunter2/)
  })

  it('forgets a sign-in that failed, so the next call tries again', async () => {
    const fetchMock = stubTokens(300, true)
    const clients = new Map()
    await expect(signedInClient(clients, 'https://drupal.test', {}, credentials)).rejects.toThrow()
    expect(clients.size).toBe(0)
    await expect(signedInClient(clients, 'https://drupal.test', {}, credentials)).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('signs in again once Drupal has refused its token and the client has dropped the session', async () => {
    let issued = 0
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => json({ access_token: `token-${++issued}`, token_type: 'Bearer', expires_in: 300 }),
      // Drupal refuses the first token, as it does once its keys are rotated or its database is restored.
      'GET /jsonapi/node/page': (call) => (call.headers.Authorization === 'Bearer token-1' ? json({ errors: [{ status: '401', title: 'Unauthorized' }] }, 401) : json({ data: [] })),
    })
    const tokens = () => requested(calls).filter((call) => call === 'POST /oauth/token')
    const clients = new Map()
    const first = await signedInClient(clients, BASE_URL, { fetch }, credentials)
    // With no refresh token the client reads again as a visitor, and forgets the session.
    await first.request('/jsonapi/node/page')
    expect(first.auth!.loggedIn).toBe(false)
    expect(first.auth!.expired).toBe(false)

    // Callers arriving together share the one new sign-in.
    const [a, b] = await Promise.all([
      signedInClient(clients, BASE_URL, { fetch }, credentials),
      signedInClient(clients, BASE_URL, { fetch }, credentials),
    ])
    expect(a).toBe(first)
    expect(b).toBe(first)
    expect(first.auth!.loggedIn).toBe(true)
    expect(tokens()).toHaveLength(2)

    await first.request('/jsonapi/node/page')
    expect(calls.at(-1)!.headers.Authorization).toBe('Bearer token-2')
    // A session that is held is left alone.
    await signedInClient(clients, BASE_URL, { fetch }, credentials)
    expect(tokens()).toHaveLength(2)
  })

  it('asks for no token without credentials, however often it is called', async () => {
    const { fetch, calls } = drupal({ 'GET /jsonapi/node/page': () => json({ data: [] }) })
    const clients = new Map()
    const first = await signedInClient(clients, BASE_URL, { fetch }, {})
    expect(await signedInClient(clients, BASE_URL, { fetch }, {})).toBe(first)
    await first.request('/jsonapi/node/page')
    expect(requested(calls)).toEqual(['GET /jsonapi/node/page'])
  })
})

describe('serverAuthConfig()', () => {
  const env = { DRUXT_BUILD_CLIENT_ID: 'env-id', DRUXT_BUILD_CLIENT_SECRET: 'env-secret', DRUXT_BUILD_USERNAME: 'env-user', DRUXT_BUILD_PASSWORD: 'env-pw', DRUXT_BUILD_SCOPE: 'env-scope' }

  it('reads the runtime config first, and the DRUXT_BUILD_* variables at request time for each key it leaves unset', () => {
    expect(serverAuthConfig({ clientId: 'runtime-id', clientSecret: '', username: '', password: '', scope: 'druxt_build' }, env))
      .toEqual({ clientId: 'runtime-id', clientSecret: 'env-secret', username: 'env-user', password: 'env-pw', scope: 'druxt_build' })
  })

  it('leaves the credentials unset when neither names them', () => {
    expect(serverAuthOptions(serverAuthConfig({}, {}))).toBeUndefined()
  })
})

describe('clearServerClients()', () => {
  it('empties each client\'s index, so a resource type Drupal added is seen, and skips a failed sign-in', async () => {
    let types = ['node--article']
    const { fetch } = drupal({ 'GET /jsonapi': () => json(index('', types)) })
    const clients = new Map()
    const client = await signedInClient(clients, BASE_URL, { fetch }, {})
    const listed = async () => Object.keys(await client.getIndex()).filter((key) => key.startsWith('node--'))
    clients.set('failed', Promise.reject(new Error('sign-in failed')))
    clients.get('failed').catch(() => {})

    expect(await listed()).toEqual(['node--article'])
    types = ['node--article', 'node--page']
    expect(await listed()).toEqual(['node--article'])

    await clearServerClients(clients)
    expect(await listed()).toEqual(['node--article', 'node--page'])
  })

  // A token request Drupal does not answer would otherwise hold the cache clear, and the modules' holds with it.
  it('returns without waiting for a sign-in Drupal has not answered', async () => {
    const fetch = vi.fn(() => new Promise<Response>(() => {}))
    const clients = new Map()
    signedInClient(clients, BASE_URL, { fetch }, { clientId: 'build', clientSecret: 'secret' }).catch(() => {})
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    const cleared = await Promise.race([clearServerClients(clients).then(() => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), 100))])
    expect(cleared).toBe(true)
  })

  // A client whose sign-in again fails is forgotten. The next call makes another, and the retired one is let go.
  it('lets go of a client whose sign-in again failed', async () => {
    let tokens = 0
    const { fetch } = drupal({
      // The first token expires at once. The second sign-in is refused, and the third answers.
      'POST /oauth/token': () => (++tokens === 2 ? json({ error: 'invalid_client' }, 401) : json({ access_token: `t${tokens}`, expires_in: tokens === 1 ? 0 : 300 })),
    })
    const clients = new Map()
    const config = { clientId: 'build', clientSecret: 'secret' }
    const retired = await signedInClient(clients, BASE_URL, { fetch }, config)
    await expect(signedInClient(clients, BASE_URL, { fetch }, config)).rejects.toBeDefined()
    const live = await signedInClient(clients, BASE_URL, { fetch }, config)
    expect(live).not.toBe(retired)
    const cleared = vi.spyOn(retired, 'clearCache')
    await clearServerClients(clients)
    expect(cleared).not.toHaveBeenCalled()
  })

  it('empties the index of a client that is signing in again', async () => {
    let types = ['node--article']
    let answer: (() => void) | undefined
    let tokens = 0
    const { fetch } = drupal({
      'GET /jsonapi': () => json(index('', types)),
      // The first token expires at once. The second sign-in waits.
      'POST /oauth/token': () => (++tokens === 1
        ? json({ access_token: 'one', expires_in: 0 })
        : new Promise<Response>((resolve) => { answer = () => resolve(json({ access_token: 'two', expires_in: 300 })) })),
    })
    const clients = new Map()
    const config = { clientId: 'build', clientSecret: 'secret' }
    const client = await signedInClient(clients, BASE_URL, { fetch }, config)
    expect(Object.keys(await client.getIndex()).filter((key) => key.startsWith('node--'))).toEqual(['node--article'])
    const again = signedInClient(clients, BASE_URL, { fetch }, config)
    await vi.waitFor(() => expect(tokens).toBe(2))
    types = ['node--article', 'node--page']
    await clearServerClients(clients)
    answer!()
    expect(await again).toBe(client)
    expect(Object.keys(await client.getIndex()).filter((key) => key.startsWith('node--'))).toEqual(['node--article', 'node--page'])
  })
})
