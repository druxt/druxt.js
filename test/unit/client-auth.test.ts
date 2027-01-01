import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AUTH_STORAGE_KEYS, DruxtAuth, DruxtClient, createPkce, isSuperseded } from '../../packages/client/src'
import type { AuthStorage, DruxtAuthOptions, DruxtFetch } from '../../packages/client/src'
import { sessionMarkerStorage } from '../../packages/core/src/runtime/utils/session'
import { BASE_URL, drupal, json, requested } from './fake-drupal'
import type { Call } from './fake-drupal'

const ARTICLE = '/jsonapi/node/article/a1'
const article = { data: { type: 'node--article', id: 'a1' } }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The fields of a token request. */
const form = (call?: Call): Record<string, string> => Object.fromEntries(call?.body as URLSearchParams)

/** Simple OAuth issuing numbered tokens, or refusing them with a status, and an article only some tokens may read. */
const simpleOauth = (accepts: (authorization?: string) => boolean, refuse?: number) => {
  let issued = 1
  return drupal({
    'POST /oauth/token': () => {
      if (refuse) return json({ error: 'invalid_grant' }, refuse)
      issued += 1
      return json({ token_type: 'Bearer', access_token: `access-${issued}`, refresh_token: `refresh-${issued}`, expires_in: 300 })
    },
    [`GET ${ARTICLE}`]: (call) => (accepts(call.headers.Authorization) ? json(article) : json({ errors: [{ title: 'Unauthorized' }] }, 401)),
  })
}

const signedIn = (fetch: DruxtFetch, options: Partial<DruxtAuthOptions> = {}): DruxtClient & { auth: DruxtAuth } => {
  const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', ...options } })
  client.auth!.setTokens({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 }, 'druxt')
  return client as DruxtClient & { auth: DruxtAuth }
}

const expire = (client: DruxtClient) => client.auth!.storage.set(AUTH_STORAGE_KEYS.expiresAt, String(Date.now() - 1000))

// With the tokens in the browser, the browser still sends Drupal's session cookie to its own origin.
describe('a request meant to be anonymous, from a client that holds its tokens', () => {
  const asks = (calls: Call[]) => calls.map((call) => call.headers['X-Druxt-Auth'])

  it('asks the proxy for no credentials when it goes to the page\'s origin', async () => {
    vi.stubGlobal('location', { origin: BASE_URL })
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    await client.request(ARTICLE, { auth: false })
    await client.request(ARTICLE)
    expect(asks(calls)).toEqual(['none', undefined])
    expect(calls[0]?.headers.Authorization).toBeUndefined()
  })

  it('asks the same on the read it repeats after a refused refresh', async () => {
    vi.stubGlobal('location', { origin: BASE_URL })
    const { fetch, calls } = simpleOauth((authorization) => !authorization, 400)
    expect((await signedIn(fetch).request(ARTICLE)).status).toBe(200)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /oauth/token', `GET ${ARTICLE}`])
    expect(asks(calls)).toEqual([undefined, 'none', 'none'])
    expect(calls[2]?.headers.Authorization).toBeUndefined()
  })

  // The site's server opened a Drupal session beside the tokens. Its cookie can stay after they are gone, as when
  // Drupal refuses a refresh the browser sent it.
  it('asks the proxy for no credentials while signed out, when the site has a sign-out route for a Drupal session', async () => {
    vi.stubGlobal('location', { origin: BASE_URL })
    const { fetch, calls } = simpleOauth(() => true)
    const logoutUrl = `${BASE_URL}/api/_druxt/auth/logout`
    await new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', logoutUrl } }).request(ARTICLE)
    expect(asks(calls)).toEqual(['none'])
  })

  it('asks the same after a sign-out whose route failed', async () => {
    vi.stubGlobal('location', { origin: BASE_URL })
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch, { logoutUrl: `${BASE_URL}/api/_druxt/auth/logout` })
    await client.request(ARTICLE)
    await expect(client.auth.logout()).rejects.toThrow()
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /api/_druxt/auth/logout', `GET ${ARTICLE}`])
    expect(asks(calls)).toEqual([undefined, 'none', 'none'])
  })

  it.each(['GET', 'PATCH'])('asks the same for a %s that waits on a refresh while the visitor signs out', async (method) => {
    vi.stubGlobal('location', { origin: BASE_URL })
    let answer!: () => void
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { answer = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2' })) }),
      'POST /api/_druxt/auth/logout': () => json({}, 500),
      [`${method} ${ARTICLE}`]: article,
    })
    const client = signedIn(fetch, { logoutUrl: `${BASE_URL}/api/_druxt/auth/logout` })
    expire(client)
    const waiting = client.request(ARTICLE, { method })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    await expect(client.auth.logout()).rejects.toThrow()
    answer()
    await waiting
    expect(requested(calls)).toEqual(['POST /oauth/token', 'POST /api/_druxt/auth/logout', `${method} ${ARTICLE}`])
    expect(calls[2]?.headers.Authorization).toBeUndefined()
    expect(asks(calls)).toEqual(['none', 'none', 'none'])
  })

  it('leaves the header off a signed-in request, and off a signed-out one with no sign-out route', async () => {
    vi.stubGlobal('location', { origin: BASE_URL })
    const { fetch, calls } = simpleOauth(() => true)
    await signedIn(fetch, { logoutUrl: `${BASE_URL}/api/_druxt/auth/logout` }).request(ARTICLE)
    await new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }).request(ARTICLE)
    expect(calls[0]?.headers.Authorization).toBe('Bearer access-1')
    expect(asks(calls)).toEqual([undefined, undefined])
  })

  // A browser sends another origin none of its cookies. A header of Druxt's own would need Drupal's CORS to allow it.
  it('adds no header to a request for another origin, or on a server', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    await signedIn(fetch).request(ARTICLE, { auth: false })
    vi.stubGlobal('location', { origin: 'https://site.test' })
    await signedIn(fetch).request(ARTICLE, { auth: false })
    expect(asks(calls)).toEqual([undefined, undefined])
  })
})

describe('the access token', () => {
  it('is sent as a bearer token', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    await signedIn(fetch).request(ARTICLE)
    expect(calls[0]?.headers.Authorization).toBe('Bearer access-1')
  })

  it('is read from and written to the storage given', async () => {
    const values = new Map<string, string | number | undefined>([[AUTH_STORAGE_KEYS.accessToken, 'stored']])
    const storage: AuthStorage = { get: (key) => values.get(key), set: (key, value) => { values.set(key, value) }, remove: (key) => { values.delete(key) } }
    const { fetch, calls } = simpleOauth(() => true)
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', storage } })
    await client.request(ARTICLE)
    expect(calls[0]?.headers.Authorization).toBe('Bearer stored')
    client.auth!.setTokens({ access_token: 'new', refresh_token: 'refresh' }, 'druxt')
    expect(Object.fromEntries(values)).toEqual({ [AUTH_STORAGE_KEYS.accessToken]: 'new', [AUTH_STORAGE_KEYS.refreshToken]: 'refresh', [AUTH_STORAGE_KEYS.clientId]: 'druxt' })
  })

  it('expires after expires_in', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const client = signedIn(drupal({}).fetch)
    expect(client.auth.expired).toBe(false)
    vi.setSystemTime(Date.now() + 300_000)
    expect(client.auth.expired).toBe(true)
  })

  it('never expires without expires_in, even after one that did', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    vi.setSystemTime(Date.now() + 600_000)
    client.auth.setTokens({ access_token: 'lasting', refresh_token: 'refresh-1' })
    expect(client.auth.expired).toBe(false)
    expect(client.auth.storage.get(AUTH_STORAGE_KEYS.expiresAt)).toBeUndefined()
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`])
  })

  it('is expired at once with an expires_in of 0, which is not a missing one', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const client = signedIn(drupal({}).fetch)
    client.auth.setTokens({ access_token: 'spent', refresh_token: 'refresh-1', expires_in: 0 })
    expect(client.auth.storage.get(AUTH_STORAGE_KEYS.expiresAt)).toBe(String(Date.now()))
    expect(client.auth.expired).toBe(true)
  })

  it('replaces a client Authorization header of any case, sending one', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    client.addHeaders({ authorization: 'Basic ZWRpdG9yOnNlY3JldA==' })
    await client.request(ARTICLE)
    const sent = Object.entries(calls[0]!.headers).filter(([name]) => name.toLowerCase() === 'authorization')
    expect(sent).toEqual([['Authorization', 'Bearer access-1']])
  })

  it('is left off, with no refresh, by auth: false', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    expire(client)
    await client.request(ARTICLE, { auth: false })
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`])
    expect(calls[0]?.headers.Authorization).toBeUndefined()
  })

  it('is forgotten at once by logout(), with no request, when no logout route is set', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    const logout = client.auth.logout()
    expect([client.auth.loggedIn, client.auth.accessToken, client.auth.refreshToken]).toEqual([false, undefined, undefined])
    await expect(logout).resolves.toBeUndefined()
    expect(calls).toHaveLength(0)
  })

  // The site's server can hold a Drupal session beside tokens the browser keeps. 1.x's sign-out ended both.
  it('is forgotten by logout() once the logout route has ended the Drupal session beside it', async () => {
    const held: Array<string | undefined> = []
    const { fetch, calls } = drupal({ 'POST /api/_druxt/auth/logout': () => { held.push(client.auth.accessToken); return new Response(null, { status: 204 }) } })
    const client = signedIn(fetch, { logoutUrl: `${BASE_URL}/api/_druxt/auth/logout` })
    await client.auth.logout()
    expect(requested(calls)).toEqual(['POST /api/_druxt/auth/logout'])
    expect(calls[0]?.headers.Authorization).toBeUndefined()
    expect(held).toEqual(['access-1'])
    expect([client.auth.loggedIn, client.auth.accessToken, client.auth.refreshToken]).toEqual([false, undefined, undefined])
  })

  it('is forgotten by logout() though the logout route fails, and the promise rejects', async () => {
    const { fetch } = drupal({ 'POST /api/_druxt/auth/logout': () => json({ error: 'server_error' }, 500) })
    const client = signedIn(fetch, { logoutUrl: `${BASE_URL}/api/_druxt/auth/logout` })
    await expect(client.auth.logout()).rejects.toMatchObject({ response: { status: 500 } })
    expect([client.auth.loggedIn, client.auth.accessToken, client.auth.refreshToken]).toEqual([false, undefined, undefined])
  })

  it('is no longer sent after logout()', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    client.auth.logout()
    await client.request(ARTICLE)
    expect(client.auth.loggedIn).toBe(false)
    expect(calls[0]?.headers.Authorization).toBeUndefined()
  })
})

describe('refresh and retry', () => {
  it('refreshes an expired token before the request', async () => {
    const { fetch, calls } = simpleOauth((authorization) => authorization === 'Bearer access-2')
    const client = signedIn(fetch)
    expire(client)
    const response = await client.request(ARTICLE)
    expect(response.data).toEqual(article)
    expect(requested(calls)).toEqual(['POST /oauth/token', `GET ${ARTICLE}`])
    expect(form(calls[0])).toEqual({ grant_type: 'refresh_token', refresh_token: 'refresh-1', client_id: 'druxt' })
    expect(calls[0]?.headers.Authorization).toBeUndefined()
    expect(calls[1]?.headers.Authorization).toBe('Bearer access-2')
  })

  it('refreshes and retries a 401 once', async () => {
    const { fetch, calls } = simpleOauth((authorization) => authorization === 'Bearer access-2')
    const response = await signedIn(fetch).request(ARTICLE)
    expect(response.status).toBe(200)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /oauth/token', `GET ${ARTICLE}`])
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', undefined, 'Bearer access-2'])
  })

  it('gives up when the retry is refused too, without looping', async () => {
    const { fetch, calls } = simpleOauth(() => false)
    await expect(signedIn(fetch).request(ARTICLE)).rejects.toMatchObject({ message: 'Request failed with status code 401', response: { status: 401 } })
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /oauth/token', `GET ${ARTICLE}`])
  })

  it('throws the formatted 401 from the resource methods when the retry is refused', async () => {
    const { fetch, calls } = simpleOauth(() => false)
    await expect(signedIn(fetch).get(ARTICLE)).rejects.toThrow(`401: Unauthorized\n\nURL: ${BASE_URL}${ARTICLE}`)
    expect(calls).toHaveLength(3)
  })

  it('retries as the anonymous visitor when Drupal refuses the refresh token', async () => {
    const { fetch, calls } = simpleOauth((authorization) => !authorization, 400)
    const client = signedIn(fetch)
    const response = await client.request(ARTICLE)
    expect(response.status).toBe(200)
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', undefined, undefined])
    expect(client.auth.loggedIn).toBe(false)
  })

  it('ends the session on a refresh refused with a 400 or a 401, and repeats the read anonymously', async () => {
    for (const status of [400, 401]) {
      const { fetch, calls } = simpleOauth((authorization) => !authorization, status)
      const client = signedIn(fetch)
      expect((await client.request(ARTICLE)).status).toBe(200)
      expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', undefined, undefined])
      expect(client.auth.loggedIn).toBe(false)
    }
  })

  it('keeps the session through a refresh that times out or fails with a 5xx, and reports the original 401', async () => {
    const failures = [
      () => Promise.reject(new Error('The operation was aborted due to timeout')),
      () => Promise.resolve(json({ error: 'server_error' }, 503)),
    ]
    for (const failure of failures) {
      const { fetch, calls } = drupal({
        'POST /oauth/token': failure,
        [`GET ${ARTICLE}`]: () => json({ errors: [{ title: 'Unauthorized' }] }, 401),
      })
      const client = signedIn(fetch)
      await expect(client.request(ARTICLE)).rejects.toMatchObject({ response: { status: 401 } })
      expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /oauth/token'])
      expect(client.auth.accessToken).toBe('access-1')
      expect(client.auth.refreshToken).toBe('refresh-1')
    }
  })

  it('does not repeat a write anonymously after a refused refresh, as it was meant to be made as the user', async () => {
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => json({ error: 'invalid_grant' }, 400),
      'POST /jsonapi/node/article': () => json({ errors: [{ title: 'Unauthorized' }] }, 401),
    })
    const client = signedIn(fetch)
    const body = { data: { type: 'node--article', attributes: { title: 'Draft' } } }
    await expect(client.request('/jsonapi/node/article', { method: 'POST', body })).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual(['POST /jsonapi/node/article', 'POST /oauth/token'])
    expect(client.auth.loggedIn).toBe(false)
  })

  /** Drupal answering each method on the article, anonymously or with a token, and a token endpoint that refuses or fails. */
  const expiredSite = (token: () => Response | Promise<Response>) => drupal({
    'POST /oauth/token': token,
    ...Object.fromEntries(['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].map((method) => [`${method} ${ARTICLE}`, (call: Call) => (call.headers.Authorization ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article))])),
  })

  for (const method of ['GET', 'HEAD']) {
    it(`sends a ${method} whose expired token's refresh is refused as the anonymous visitor`, async () => {
      const { fetch, calls } = expiredSite(() => json({ error: 'invalid_grant' }, 400))
      const client = signedIn(fetch)
      expire(client)
      expect((await client.request(ARTICLE, { method })).status).toBe(200)
      expect(requested(calls)).toEqual(['POST /oauth/token', `${method} ${ARTICLE}`])
      expect(calls[1]?.headers.Authorization).toBeUndefined()
      expect(client.auth.loggedIn).toBe(false)
    })
  }

  for (const method of ['POST', 'PATCH', 'DELETE']) {
    it(`does not send a ${method} whose expired token's refresh is refused, and rejects with the refusal`, async () => {
      for (const status of [400, 401]) {
        const { fetch, calls } = expiredSite(() => json({ error: 'invalid_grant' }, status))
        const client = signedIn(fetch)
        expire(client)
        const write = client.request(ARTICLE, { method, body: { data: { type: 'node--article', id: 'a1' } } })
        await expect(write).rejects.toMatchObject({ response: { status } })
        expect(isSuperseded(await write.catch((error: unknown) => error))).toBe(false)
        expect(requested(calls)).toEqual(['POST /oauth/token'])
        expect(client.auth.loggedIn).toBe(false)
      }
    })
  }

  it('sends a request whose expired token\'s refresh fails otherwise as the session, and reports its 401', async () => {
    for (const method of ['GET', 'POST']) {
      const { fetch, calls } = expiredSite(() => json({ error: 'server_error' }, 503))
      const client = signedIn(fetch)
      expire(client)
      await expect(client.request(ARTICLE, { method })).rejects.toMatchObject({ response: { status: 401 } })
      // The 401 path then decides, as for a token Drupal revoked: its refresh fails too, and the 401 stands.
      expect(requested(calls)).toEqual(['POST /oauth/token', `${method} ${ARTICLE}`, 'POST /oauth/token'])
      expect(calls[1]?.headers.Authorization).toBe('Bearer access-1')
      expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-1', 'refresh-1'])
    }
  })

  /** A stream body and an async iterable one, each new, which a first send consumes. */
  const streams = () => {
    const bytes = new TextEncoder().encode('{"data":{}}')
    async function* chunks() { yield bytes }
    return [new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close() } }), chunks()]
  }

  it('refreshes on a 401 to a stream body but does not send it again, returning the 401 for the caller to retry', async () => {
    for (const body of streams()) {
      const { fetch, calls } = drupal({
        'POST /oauth/token': () => json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
        'POST /jsonapi/file/upload': (call) => (call.headers.Authorization === 'Bearer access-2' ? json({}, 201) : json({ errors: [{ title: 'Unauthorized' }] }, 401)),
      })
      const client = signedIn(fetch)
      await expect(client.request('/jsonapi/file/upload', { method: 'POST', body })).rejects.toMatchObject({ response: { status: 401 } })
      expect(requested(calls)).toEqual(['POST /jsonapi/file/upload', 'POST /oauth/token'])
      // The session is refreshed, so the caller's retry with a fresh stream goes as it.
      expect(client.auth.accessToken).toBe('access-2')
    }
  })

  it('does not repeat a read with a stream body anonymously, after a refused refresh or with no refresh token', async () => {
    for (const refreshToken of ['refresh-1', undefined]) {
      for (const body of streams()) {
        const { fetch, calls } = drupal({
          'POST /oauth/token': () => json({ error: 'invalid_grant' }, 400),
          [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article)),
        })
        const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
        client.auth.setTokens({ access_token: 'access-1', refresh_token: refreshToken, expires_in: 300 }, 'druxt')
        await expect(client.request(ARTICLE, { body })).rejects.toMatchObject({ response: { status: 401 } })
        expect(requested(calls)).toEqual(refreshToken ? [`GET ${ARTICLE}`, 'POST /oauth/token'] : [`GET ${ARTICLE}`])
        expect(client.auth.loggedIn).toBe(false)
      }
    }
  })

  // A header a site set can sign the request in by itself, as Drupal's basic_auth module reads one. druxt-auth 0.x
  // took it off the repeat, whatever added it.
  describe('a read repeated as the anonymous visitor', () => {
    /** The `Authorization` headers each request to the article carried, by any spelling of the name. */
    const authorizations = (calls: Call[]) => calls.filter((call) => call.method === 'GET').map((call) => Object.entries(call.headers).filter(([name]) => name.toLowerCase() === 'authorization').map(([, value]) => value))
    const own = { headers: { authorization: 'Bearer of-the-caller' } }
    const cases = [
      ['the client\'s headers option', { headers: { Authorization: 'Basic gatekeeper' } }, undefined, undefined],
      ['addHeaders()', {}, { AUTHORIZATION: 'Basic gatekeeper' }, undefined],
      ['the request\'s own headers', {}, undefined, own],
    ] as const

    it.each(cases)('has no Authorization header set by %s, after a refresh Drupal refused', async (_name, options, added, request) => {
      const { fetch, calls } = drupal({
        'POST /oauth/token': () => json({ error: 'invalid_grant' }, 400),
        [`GET ${ARTICLE}`]: (call) => (Object.keys(call.headers).some((name) => name.toLowerCase() === 'authorization') ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article)),
      })
      const client = new DruxtClient(BASE_URL, { fetch, ...options, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
      client.auth.setTokens({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 }, 'druxt')
      if (added) client.addHeaders(added)
      expect((await client.request(ARTICLE, request)).status).toBe(200)
      expect(authorizations(calls)).toEqual([[request ? 'Bearer of-the-caller' : 'Bearer access-1'], []])
      // The repeat keeps the client's other headers.
      expect(calls.at(-1)!.headers.Accept).toContain('application/vnd.api+json')
    })

    // druxt-auth 0.x threw the error it had when its own repeat failed too.
    it.each([
      ['a 403', () => json({ errors: [{ title: 'Forbidden' }] }, 403)],
      ['a 404', () => json({ errors: [{ title: 'Not Found' }] }, 404)],
      ['no answer', () => Promise.reject(new Error('fetch failed'))],
    ])('reports the first 401 when the repeat gets %s, with a refresh token Drupal refuses and with none', async (_name, answer) => {
      for (const refresh of ['refresh-1', undefined]) {
        const { fetch, calls } = drupal({
          'POST /oauth/token': () => json({ error: 'invalid_grant' }, 400),
          [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : answer()),
        })
        const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
        client.auth.setTokens({ access_token: 'access-1', refresh_token: refresh, expires_in: 300 }, 'druxt')
        await expect(client.request(ARTICLE)).rejects.toMatchObject({ response: { status: 401, data: { errors: [{ title: 'Unauthorized' }] } } })
        expect(authorizations(calls)).toEqual([['Bearer access-1'], []])
        expect(client.auth.loggedIn).toBe(false)
      }
    })

    it('gives the repeat\'s own answer when the request accepts its status', async () => {
      const { fetch } = drupal({ [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization ? json({}, 401) : json({ gone: true }, 404)) })
      const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
      client.auth.setTokens({ access_token: 'access-1' })
      expect(await client.request(ARTICLE, { validateStatus: (status) => status === 404 })).toMatchObject({ status: 404, data: { gone: true } })
    })

    it.each(cases)('has no Authorization header set by %s, for a session with no refresh token, or one refused before the read', async (_name, options, added, request) => {
      for (const expired of [false, true]) {
        const { fetch, calls } = drupal({
          'POST /oauth/token': () => json({ error: 'invalid_grant' }, 400),
          [`GET ${ARTICLE}`]: (call) => (Object.keys(call.headers).some((name) => name.toLowerCase() === 'authorization') ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article)),
        })
        const client = new DruxtClient(BASE_URL, { fetch, ...options, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
        client.auth.setTokens({ access_token: 'access-1', refresh_token: expired ? 'refresh-1' : undefined, expires_in: 300 }, 'druxt')
        if (added) client.addHeaders(added)
        if (expired) expire(client)
        expect((await client.request(ARTICLE, request)).status).toBe(200)
        expect(authorizations(calls).at(-1)).toEqual([])
      }
    })
  })

  // A token request names its Consumer in its body. Simple OAuth reads an `Authorization: Basic` header as the
  // Consumer's credentials too, and druxt-auth 0.x sent none.
  it.each([
    ['the client\'s headers option', { headers: { Authorization: 'Basic gatekeeper', 'X-Consumer-ID': 'site' } }, undefined],
    ['addHeaders()', { headers: { 'X-Consumer-ID': 'site' } }, { authorization: 'Basic gatekeeper' }],
  ] as const)('sends a sign-in\'s and a refresh\'s token request with no Authorization header set by %s', async (_name, options, added) => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = new DruxtClient(BASE_URL, { fetch, ...options, auth: { clientId: 'druxt' } })
    if (added) client.addHeaders(added)
    await client.auth!.loginWithPassword({ username: 'editor', password: 'sesame' })
    await client.auth!.refresh()
    const tokenRequests = calls.filter((call) => call.method === 'POST')
    expect(tokenRequests).toHaveLength(2)
    for (const call of tokenRequests) {
      expect(Object.keys(call.headers).filter((name) => name.toLowerCase() === 'authorization')).toEqual([])
      expect(call.headers['X-Consumer-ID']).toBe('site')
    }
    // Any other request still has the site's header, under the session's token.
    await client.request(ARTICLE)
    expect(calls.at(-1)!.headers.Authorization).toBe('Bearer access-3')
  })

  it('repeats every read refused together anonymously, after their one refused refresh', async () => {
    const { fetch, calls } = simpleOauth((authorization) => !authorization, 400)
    const client = signedIn(fetch)
    const responses = await Promise.all([client.request(ARTICLE), client.request(ARTICLE), client.request(ARTICLE)])
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200])
    expect(requested(calls).filter((call) => call === 'POST /oauth/token')).toHaveLength(1)
    expect(calls.filter((call) => call.method === 'GET').map((call) => call.headers.Authorization))
      .toEqual(['Bearer access-1', 'Bearer access-1', 'Bearer access-1', undefined, undefined, undefined])
  })

  it('keeps a session signed in again while a refused refresh was pending, and repeats the read without it', async () => {
    let refuse = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { refuse = () => resolve(json({ error: 'invalid_grant' }, 400)) }),
      [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article)),
    })
    const client = signedIn(fetch)
    const read = client.request(ARTICLE)
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    // A sign-in that completes while the old session's refresh is pending is a session of its own.
    client.auth.setTokens({ access_token: 'access-new', refresh_token: 'refresh-new', expires_in: 300 }, 'druxt')
    refuse()
    expect((await read).status).toBe(200)
    expect(client.auth.accessToken).toBe('access-new')
    expect(client.auth.refreshToken).toBe('refresh-new')
    // The read belonged to the old session: it is repeated anonymously, never as the new one.
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', undefined, undefined])
  })

  // Another tab shares the storage and not this client's epoch. What the storage holds tells the two sessions apart.
  it('keeps a session another tab stored while a refused refresh was pending', async () => {
    let refuse = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { refuse = () => resolve(json({ error: 'invalid_grant' }, 400)) }),
      [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article)),
    })
    const client = signedIn(fetch)
    const epoch = client.auth.epoch
    const read = client.request(ARTICLE).catch((error: unknown) => error)
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    client.auth.storage.set(AUTH_STORAGE_KEYS.accessToken, 'access-tab')
    client.auth.storage.set(AUTH_STORAGE_KEYS.refreshToken, 'refresh-tab')
    expect(client.auth.epoch).toBe(epoch)
    refuse()
    await read
    // The refusal was of the first session's refresh token. The other tab's session is not ended for it.
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-tab', 'refresh-tab'])
  })

  // A route that redeems a refresh token once gives two tabs the same answer, and the other tab can store it first.
  it.each([
    ['resolves a refresh whose own answer another tab stored first', 'access-2', 'access-2'],
    ['rejects a refresh when another tab stored other tokens', 'access-tab', undefined],
  ])('%s', async (_name, stored, sentAs) => {
    let answer = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { answer = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) }),
      'POST /jsonapi/node/article': () => json(article, 201),
    })
    const client = signedIn(fetch)
    expire(client)
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: article }).catch((error: unknown) => error)
    await vi.waitFor(() => expect(requested(calls)).toEqual(['POST /oauth/token']))
    client.auth.storage.set(AUTH_STORAGE_KEYS.accessToken, stored)
    client.auth.storage.set(AUTH_STORAGE_KEYS.refreshToken, stored.replace('access', 'refresh'))
    answer()
    expect(isSuperseded(await write)).toBe(!sentAs)
    expect(calls.slice(1).map((call) => call.headers.Authorization)).toEqual(sentAs ? [`Bearer ${sentAs}`] : [])
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual([stored, stored.replace('access', 'refresh')])
  })

  it('drops a token Drupal refuses when there is no refresh token to try, and repeats the read anonymously', async () => {
    const { fetch, calls } = simpleOauth((authorization) => !authorization)
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    expect((await client.request(ARTICLE)).status).toBe(200)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, `GET ${ARTICLE}`])
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', undefined])
    expect(client.auth.loggedIn).toBe(false)
  })

  it('reports the 401 of a read still refused anonymously once its token is dropped', async () => {
    const { fetch, calls } = simpleOauth(() => false)
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    await expect(client.request(ARTICLE)).rejects.toMatchObject({ response: { status: 401 } })
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', undefined])
  })

  it('keeps the token and the 401 of a write refused with no refresh token, as it was meant to be made as the user', async () => {
    const { fetch, calls } = drupal({ 'POST /jsonapi/node/article': () => json({ errors: [{ title: 'Unauthorized' }] }, 401) })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    const body = { data: { type: 'node--article', attributes: { title: 'Draft' } } }
    await expect(client.request('/jsonapi/node/article', { method: 'POST', body })).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual(['POST /jsonapi/node/article'])
    expect(client.auth.accessToken).toBe('access-1')
  })

  it('returns the 401 of a read with no refresh token answered after a newer client credentials session signed in', async () => {
    let refuse = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => json({ token_type: 'Bearer', access_token: 'machine', expires_in: 300 }),
      [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article)),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', clientSecret: 'secret' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1', expires_in: 300 }, 'druxt')
    const read = client.request(ARTICLE)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // A grant that issues no refresh token, so the newer session has none to refresh with either.
    await client.auth.loginWithClientCredentials({ scope: 'druxt_build' })
    refuse()
    await expect(read).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /oauth/token'])
    expect([client.auth.accessToken, client.auth.loggedIn]).toEqual(['machine', true])
  })

  it('repeats nothing for a 401 to a read sent without a token, as there is none to drop', async () => {
    const { fetch, calls } = simpleOauth(() => false)
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } })
    await expect(client.request(ARTICLE)).rejects.toMatchObject({ response: { status: 401 } })
    expect(calls).toHaveLength(1)
  })

  it('leaves the session and the 401 of another host alone', async () => {
    const elsewhere = 'https://elsewhere.test/feed'
    const { fetch, calls } = drupal({ [`GET ${elsewhere}`]: () => json({ errors: [{ title: 'Unauthorized' }] }, 401) })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    await expect(client.request(elsewhere)).rejects.toMatchObject({ response: { status: 401 } })
    expect(calls).toHaveLength(1)
    expect(client.auth.accessToken).toBe('access-1')
  })

  it('does not retry a request as a session signed in while its refresh ran', async () => {
    let issue = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) }),
      'POST /jsonapi/node/article': (call) => (call.headers.Authorization === 'Bearer access-1' ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article, 201)),
    })
    const client = signedIn(fetch)
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    // Another user signs in while the first one's refresh runs.
    client.auth.setTokens({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 }, 'druxt')
    issue()
    await expect(write).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual(['POST /jsonapi/node/article', 'POST /oauth/token'])
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  // Another caller waits on the same refresh, and stores another account's session as the refresh resolves. The request
  // goes on only after that caller, so what is held has to be read again before the request is sent again.
  it.each([
    ['a write, as another account signs in', 'POST', 401, (client: DruxtClient) => client.auth!.setTokens({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 }, 'druxt'), ['Bearer access-1']],
    ['a read, as another account signs in', 'GET', 401, (client: DruxtClient) => client.auth!.setTokens({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 }, 'druxt'), ['Bearer access-1']],
    ['a write, as the session ends', 'POST', 401, (client: DruxtClient) => client.auth!.logout(), ['Bearer access-1']],
    ['a write, as another tab signs in', 'POST', 401, (client: DruxtClient) => client.auth!.storage.set(AUTH_STORAGE_KEYS.accessToken, 'access-tab'), ['Bearer access-1']],
    // A read is for whoever this browser is signed in as now, as when the other tab signed in before the 401.
    ['a read, as another tab signs in', 'GET', 200, (client: DruxtClient) => client.auth!.storage.set(AUTH_STORAGE_KEYS.accessToken, 'access-tab'), ['Bearer access-1', 'Bearer access-tab']],
    ['a write, as nothing else happens', 'POST', 200, () => {}, ['Bearer access-1', 'Bearer access-2']],
  ] as const)('keeps a request to its own session once its refresh resolves: %s', async (_name, method, status, meanwhile, sentAs) => {
    let issue = () => {}
    const answer = (call: Call) => (call.headers.Authorization === 'Bearer access-1' ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article))
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) }),
      [`GET ${ARTICLE}`]: answer,
      [`POST ${ARTICLE}`]: answer,
    })
    const client = signedIn(fetch)
    const other = client.auth.refresh().then(() => meanwhile(client))
    const sent = client.request(ARTICLE, { method, validateStatus: () => true })
    await vi.waitFor(() => expect(requested(calls)).toContain(`${method} ${ARTICLE}`))
    // The request got its 401, and waits on the refresh the other caller started.
    await new Promise((resolve) => setTimeout(resolve, 5))
    issue()
    await other
    expect((await sent).status).toBe(status)
    expect(calls.filter((call) => call.url.endsWith(ARTICLE)).map((call) => call.headers.Authorization)).toEqual(sentAs)
  })

  it('makes no write again through the proxy as the account that signed in while its refresh resolved', async () => {
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => json({ expires_in: 300 }),
      [`POST ${ARTICLE}`]: () => json({ errors: [{ title: 'Unauthorized' }] }, 401),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', session: true } })
    client.auth!.setTokens({ expires_in: 300 } as never)
    const other = client.auth!.refresh().then(() => client.auth!.setTokens({ expires_in: 600 } as never))
    const write = client.request(ARTICLE, { method: 'POST', body: { data: {} } })
    await expect(write).rejects.toMatchObject({ response: { status: 401 } })
    await other
    expect(requested(calls).filter((call) => call.startsWith('POST /jsonapi'))).toHaveLength(1)
  })

  it('does not send a request that waited on a refresh as a session signed in meanwhile', async () => {
    let issue = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': (call) => (form(call).grant_type === 'refresh_token'
        ? new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) })
        : json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })),
      'POST /jsonapi/node/article': () => json(article, 201),
    })
    const client = signedIn(fetch)
    expire(client)
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    // Another user signs in while the first one's refresh runs.
    await client.auth.loginWithPassword({ username: 'b', password: 'b' })
    issue()
    const error = await write.catch((reason: unknown) => reason)
    expect(isSuperseded(error)).toBe(true)
    expect(requested(calls)).toEqual(['POST /oauth/token', 'POST /oauth/token'])
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  it('rejects a get() that waited on a refresh as a session signed in meanwhile as superseded', async () => {
    let issue = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': (call) => (form(call).grant_type === 'refresh_token'
        ? new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) })
        : json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })),
      [`GET ${ARTICLE}`]: article,
    })
    const client = signedIn(fetch)
    expire(client)
    const read = client.get(ARTICLE)
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    await client.auth.loginWithPassword({ username: 'b', password: 'b' })
    issue()
    expect(isSuperseded(await read.catch((reason: unknown) => reason))).toBe(true)
    expect(requested(calls)).not.toContain(`GET ${ARTICLE}`)
  })

  it('sends a request that waited on a refresh without a token once a sign-out ended its session', async () => {
    let issue = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) }),
      [`GET ${ARTICLE}`]: article,
    })
    const client = signedIn(fetch)
    expire(client)
    const read = client.request(ARTICLE)
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    // A signed-out client sends its requests without a token, as one made after the sign-out would be.
    await client.auth.logout()
    issue()
    expect((await read).status).toBe(200)
    expect(requested(calls)).toEqual(['POST /oauth/token', `GET ${ARTICLE}`])
    expect(calls[1]?.headers.Authorization).toBeUndefined()
    expect(client.auth.loggedIn).toBe(false)
  })

  it('neither refreshes nor retries a 401 answered after another session signed in', async () => {
    let refuse = () => {}
    let posts = 0
    const { fetch, calls } = drupal({
      'POST /oauth/token': (call) => (form(call).grant_type === 'refresh_token'
        ? json({ access_token: 'access-b2', refresh_token: 'refresh-b2', expires_in: 300 })
        : json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })),
      'POST /jsonapi/node/article': () => (++posts === 1
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article, 201)),
    })
    const client = signedIn(fetch)
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(posts).toBe(1))
    // Another user signs in before the first one's 401 arrives.
    await client.auth.loginWithPassword({ username: 'b', password: 'b' })
    refuse()
    await expect(write).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual(['POST /jsonapi/node/article', 'POST /oauth/token'])
    expect(calls[0]?.headers.Authorization).toBe('Bearer access-1')
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  // A site that signs in by its own route hands the tokens to `setTokens()`. That is a new session too.
  it('neither refreshes nor retries a 401 answered after setTokens() installed another session', async () => {
    let refuse = () => {}
    let posts = 0
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => json({ access_token: 'access-b2', refresh_token: 'refresh-b2', expires_in: 300 }),
      'POST /jsonapi/node/article': () => (++posts === 1
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article, 201)),
    })
    const client = signedIn(fetch)
    const epoch = client.auth.epoch
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(posts).toBe(1))
    client.auth.setTokens({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 }, 'druxt')
    expect(client.auth.epoch).not.toBe(epoch)
    refuse()
    // The write was made as the first user. It is not made again as the second, and the second's refresh token is not spent.
    await expect(write).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual(['POST /jsonapi/node/article'])
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  it('keeps the session\'s epoch when setTokens() stores a refresh\'s answer', () => {
    const { fetch } = drupal({})
    const client = signedIn(fetch)
    const epoch = client.auth.epoch
    client.auth.setTokens({ access_token: 'access-2', expires_in: 300 }, 'druxt', true)
    expect(client.auth.epoch).toBe(epoch)
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-2', 'refresh-1'])
  })

  it('neither refreshes nor retries as the new session a 401 to a request sent while its sign-in was pending', async () => {
    let issue = () => {}
    let refuse = () => {}
    let posts = 0
    const { fetch, calls } = drupal({
      'POST /oauth/token': (call) => (form(call).grant_type === 'refresh_token'
        ? json({ access_token: 'access-b2', refresh_token: 'refresh-b2', expires_in: 300 })
        : new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })) })),
      'POST /jsonapi/node/article': () => (++posts === 1
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article, 201)),
    })
    const client = signedIn(fetch)
    const signIn = client.auth.loginWithPassword({ username: 'b', password: 'b' })
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    // A sign-in ends the session held as it starts: nothing is sent as the last user once it has begun.
    expect(client.auth.loggedIn).toBe(false)
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(posts).toBe(1))
    issue()
    await signIn
    refuse()
    await expect(write).rejects.toMatchObject({ response: { status: 401 } })
    expect(requested(calls)).toEqual(['POST /oauth/token', 'POST /jsonapi/node/article'])
    expect(calls[1]?.headers.Authorization).toBeUndefined()
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  it('retries a 401 answered after a refresh of its own session, with the refreshed token', async () => {
    let refuse = () => {}
    let posts = 0
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
      'POST /jsonapi/node/article': () => (++posts === 1
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article, 201)),
    })
    const client = signedIn(fetch)
    const write = client.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(posts).toBe(1))
    // A refresh keeps the session: the write is still the session's.
    await client.auth.refresh()
    refuse()
    expect((await write).status).toBe(201)
    expect(requested(calls)).toEqual(['POST /jsonapi/node/article', 'POST /oauth/token', 'POST /jsonapi/node/article'])
    expect(calls[2]?.headers.Authorization).toBe('Bearer access-2')
  })

  it('sends no bearer token to another host', async () => {
    const elsewhere = 'https://cdn.example/file.json'
    const { fetch, calls } = drupal({ [`GET ${elsewhere}`]: { ok: true }, [`GET ${ARTICLE}`]: article })
    const client = signedIn(fetch)
    await client.request(elsewhere)
    await client.request(`${BASE_URL}${ARTICLE}`)
    expect(calls.map((call) => call.headers.Authorization)).toEqual([undefined, 'Bearer access-1'])
  })

  // A client can be built on a path of the page's own origin, such as a site's own proxy.
  it('reads a path-built client\'s origin from the page, so the page\'s full URL gets the token and another host does not', async () => {
    vi.stubGlobal('location', { origin: 'https://site.test' })
    const { fetch, calls } = drupal({ 'GET /api/private': { ok: true }, 'GET https://site.test/api/private': { ok: true }, 'GET https://cdn.example/file.json': { ok: true } })
    const client = new DruxtClient('/api', { fetch, auth: { clientId: 'druxt' } })
    client.auth!.setTokens({ access_token: 'access-1' })
    await client.request('/private')
    await client.request('https://site.test/api/private')
    await client.request('https://cdn.example/file.json')
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1', 'Bearer access-1', undefined])
  })

  it('sends a path-built client\'s credentials to no absolute URL where there is no page, not even localhost', async () => {
    const { fetch, calls } = drupal({ 'GET /api/private': { ok: true }, 'GET http://localhost/x': { ok: true } })
    const client = new DruxtClient('/api', { fetch, headers: { Cookie: 'SESSabc=1' }, auth: { clientId: 'druxt' } })
    client.auth!.setTokens({ access_token: 'access-1' })
    await client.request('/private')
    await client.request('http://localhost/x')
    expect(calls.map((call) => [call.headers.Authorization, call.headers.Cookie])).toEqual([['Bearer access-1', 'SESSabc=1'], [undefined, undefined]])
  })

  it('sends no client Authorization, Proxy-Authorization or Cookie header to another host', async () => {
    const elsewhere = 'https://cdn.example/file.json'
    const credentials = { authorization: 'Basic ZWRpdG9yOnNlY3JldA==', 'PROXY-Authorization': 'Basic proxy-credentials', Cookie: 'SESSabc=1' }
    for (const set of ['option', 'addHeaders'] as const) {
      const { fetch, calls } = drupal({ [`GET ${elsewhere}`]: { ok: true }, [`GET ${ARTICLE}`]: article })
      const client = new DruxtClient(BASE_URL, { fetch, ...(set === 'option' ? { headers: credentials } : {}) })
      if (set === 'addHeaders') client.addHeaders(credentials)
      await client.request(elsewhere)
      await client.request(ARTICLE)
      const sent = calls.map((call) => Object.keys(call.headers).map((name) => name.toLowerCase()))
      expect(sent[0]).not.toEqual(expect.arrayContaining(['authorization']))
      expect(sent[0]).not.toEqual(expect.arrayContaining(['proxy-authorization']))
      expect(sent[0]).not.toEqual(expect.arrayContaining(['cookie']))
      // Drupal's origin gets each of them.
      expect(sent[1]).toEqual(expect.arrayContaining(['authorization', 'proxy-authorization', 'cookie']))
    }
  })

  it('sends other client headers to another host, and a request\'s own headers as given', async () => {
    const elsewhere = 'https://cdn.example/file.json'
    const { fetch, calls } = drupal({ [`GET ${elsewhere}`]: { ok: true } })
    const client = new DruxtClient(BASE_URL, { fetch, headers: { 'Accept-Language': 'es', Authorization: 'Basic ZWRpdG9yOnNlY3JldA==' } })
    await client.request(elsewhere)
    await client.request(elsewhere, { headers: { authorization: 'Bearer for-the-cdn', cookie: 'cdn=1', 'Proxy-Authorization': 'Basic proxy-credentials' } })
    expect(calls[0]?.headers).toEqual(expect.objectContaining({ 'Accept-Language': 'es' }))
    expect(calls[1]?.headers).toEqual(expect.objectContaining({ 'Accept-Language': 'es', authorization: 'Bearer for-the-cdn', cookie: 'cdn=1', 'Proxy-Authorization': 'Basic proxy-credentials' }))
  })

  it('neither refreshes nor replays another host\'s 401', async () => {
    const elsewhere = 'https://cdn.example/file.json'
    const { fetch, calls } = drupal({
      [`GET ${elsewhere}`]: () => json({}, 401),
      'POST /oauth/token': () => json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
    })
    const client = signedIn(fetch)
    await expect(client.request(elsewhere)).rejects.toMatchObject({ response: { status: 401 } })
    // Nor is an expired token refreshed for a request that will not carry it.
    expire(client)
    expect((await client.request(elsewhere, { validateStatus: () => true })).status).toBe(401)
    expect(requested(calls)).toEqual([`GET ${elsewhere}`, `GET ${elsewhere}`])
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-1', 'refresh-1'])
  })

  // Drupal makes the write and then redirects, so the 401 at the end of the redirects says nothing of the write.
  describe('a 401 at the end of a redirect', () => {
    const elsewhere = 'https://cdn.example/done'
    const here = `${BASE_URL}/done`

    /** Drupal redirecting `/moved` to a URL that answers 401, and a fetch that follows it, unless told not to. */
    const redirecting = (to: string) => {
      const { fetch, calls } = drupal({
        'POST /oauth/token': () => json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
        'POST /moved': () => new Response(null, { status: 303, headers: { location: to } }),
        'GET /moved': () => new Response(null, { status: 303, headers: { location: to } }),
        [`GET ${to.replace(BASE_URL, '')}`]: () => json({}, 401),
      })
      const following: DruxtFetch = async (input, init = {}) => {
        const response = await fetch(input, init)
        if (response.status !== 303 || init.redirect === 'manual') return response
        const end = await fetch(to, { ...init, method: 'GET', body: undefined })
        return Object.defineProperties(end, { redirected: { value: true }, url: { value: to } })
      }
      return { fetch: following, calls }
    }

    // With a forwarded header, the client follows the redirect itself.
    for (const forwards of [false, true]) {
      const client = (fetch: DruxtFetch, options?: Partial<DruxtAuthOptions>) => {
        const made = signedIn(fetch, options)
        if (forwards) made.forwardHeaders({ 'Accept-Language': 'es' })
        return made
      }
      const by = forwards ? 'the client follows' : 'fetch follows'

      it(`sends a write once, and refreshes nothing, for the 401 of another host that ${by} it to`, async () => {
        const { fetch, calls } = redirecting(elsewhere)
        const druxt = client(fetch)
        await expect(druxt.request('/moved', { method: 'POST', body: { data: {} } })).rejects.toMatchObject({ response: { status: 401 } })
        expect(requested(calls)).toEqual(['POST /moved', `GET ${elsewhere}`])
        expect([druxt.auth.accessToken, druxt.auth.refreshToken]).toEqual(['access-1', 'refresh-1'])
      })

      it(`sends a write once for the 401 of a page of Drupal's that ${by} it to, and refreshes the session`, async () => {
        const { fetch, calls } = redirecting(here)
        const druxt = client(fetch)
        await expect(druxt.request('/moved', { method: 'POST', body: { data: {} } })).rejects.toMatchObject({ response: { status: 401 } })
        expect(requested(calls)).toEqual(['POST /moved', 'GET /done', 'POST /oauth/token'])
        expect(druxt.auth.accessToken).toBe('access-2')
      })

      it(`keeps the session, with a refresh token or without, for a read's 401 from another host that ${by} it to`, async () => {
        const { fetch, calls } = redirecting(elsewhere)
        const druxt = client(fetch)
        await expect(druxt.request('/moved')).rejects.toMatchObject({ response: { status: 401 } })
        druxt.auth.setTokens({ access_token: 'access-only' })
        await expect(druxt.request('/moved')).rejects.toMatchObject({ response: { status: 401 } })
        expect(requested(calls)).toEqual(['GET /moved', `GET ${elsewhere}`, 'GET /moved', `GET ${elsewhere}`])
        expect(druxt.auth.accessToken).toBe('access-only')
      })

      it(`refreshes and sends a read again for the 401 of a page of Drupal's that ${by} it to`, async () => {
        const { fetch, calls } = redirecting(here)
        await expect(client(fetch).request('/moved')).rejects.toMatchObject({ response: { status: 401 } })
        expect(requested(calls)).toEqual(['GET /moved', 'GET /done', 'POST /oauth/token', 'GET /moved', 'GET /done'])
      })
    }
  })

  it('repeats every read refused together with a dropped token anonymously, and ends the session once', async () => {
    const { fetch, calls } = simpleOauth((authorization) => !authorization)
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    const clear = vi.spyOn(client.auth, 'clearTokens')
    const responses = await Promise.all([client.request(ARTICLE), client.request(ARTICLE), client.request(ARTICLE)])
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200])
    expect(calls.map((call) => call.headers.Authorization))
      .toEqual(['Bearer access-1', 'Bearer access-1', 'Bearer access-1', undefined, undefined, undefined])
    expect(clear).toHaveBeenCalledTimes(1)
    expect(client.auth.loggedIn).toBe(false)
  })

  it('keeps a session signed in again while a read with a dropped token was pending, and returns the read\'s 401', async () => {
    let refuse = () => {}
    const { fetch, calls } = drupal({
      [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article)),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    const read = client.request(ARTICLE)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // A sign-in that completes while the read is pending is a session of its own.
    client.auth.setTokens({ access_token: 'access-new' })
    refuse()
    // The read belonged to the old session: its 401 stands, as it is never repeated as the new one, nor anonymously.
    await expect(read).rejects.toMatchObject({ response: { status: 401 } })
    expect(client.auth.accessToken).toBe('access-new')
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1'])
  })

  it('keeps a session signed in again with the same token while a read was pending, as it is another session', async () => {
    let refuse = () => {}
    const { fetch, calls } = drupal({
      [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ errors: [{ title: 'Unauthorized' }] }, 401)) })
        : json(article)),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    client.auth.setTokens({ access_token: 'access-1' })
    const read = client.request(ARTICLE)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // A site's own token route can hand the same token over again. The storage then holds what it held as the read left.
    client.auth.setTokens({ access_token: 'access-1' })
    refuse()
    // The read's 401 stands, and the session stored since is kept: the read is not repeated as the anonymous visitor.
    await expect(read).rejects.toMatchObject({ response: { status: 401 } })
    expect(client.auth.loggedIn).toBe(true)
    expect(calls.map((call) => call.headers.Authorization)).toEqual(['Bearer access-1'])
  })

  it('shares one refresh between concurrent requests', async () => {
    const { fetch, calls } = simpleOauth((authorization) => authorization === 'Bearer access-2')
    const client = signedIn(fetch)
    const responses = await Promise.all([client.request(ARTICLE), client.request(ARTICLE)])
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect(requested(calls).filter((call) => call === 'POST /oauth/token')).toHaveLength(1)
  })

  it('refreshes without a scope, keeping the one granted', async () => {
    const { fetch, calls } = simpleOauth((authorization) => authorization === 'Bearer access-3')
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', scope: 'read write' } })
    await client.auth!.loginWithPassword({ username: 'editor', password: 'correct horse', scope: 'read' })
    expire(client)
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual(['POST /oauth/token', 'POST /oauth/token', `GET ${ARTICLE}`])
    expect(form(calls[0])).toMatchObject({ grant_type: 'password', scope: 'read' })
    expect(form(calls[1])).toEqual({ grant_type: 'refresh_token', refresh_token: 'refresh-2', client_id: 'druxt' })
  })

  it('refreshes with the Consumer that issued the tokens', async () => {
    const { fetch, calls } = drupal({
      'POST /api/password-token': () => json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
      [`GET ${ARTICLE}`]: article,
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', passwordClientId: 'druxt-password', clientSecret: 'secret', passwordTokenUrl: '/api/password-token' } })
    await client.auth!.loginWithPassword({ username: 'editor', password: 'correct horse' })
    expire(client)
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual(['POST /api/password-token', 'POST /api/password-token', `GET ${ARTICLE}`])
    expect(form(calls[1])).toEqual({ grant_type: 'refresh_token', refresh_token: 'refresh-2', client_id: 'druxt-password', client_secret: 'secret' })
  })

  // Tokens a site hands over are a new session, and it was not the last session's Consumer that issued them.
  it('refreshes tokens a site handed over as the client\'s own Consumer, whichever issued the session before', async () => {
    const { fetch, calls } = drupal({
      'POST /api/password-token': () => json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
      'POST /oauth/token': () => json({ access_token: 'access-4', refresh_token: 'refresh-4', expires_in: 300 }),
      [`GET ${ARTICLE}`]: article,
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', passwordClientId: 'druxt-password', clientSecret: 'secret', passwordTokenUrl: '/api/password-token' } })
    await client.auth!.loginWithPassword({ username: 'editor', password: 'correct horse' })
    client.auth!.setTokens({ access_token: 'access-3', refresh_token: 'refresh-3', expires_in: 300 })
    expect(client.auth!.storage.get(AUTH_STORAGE_KEYS.clientId)).toBeUndefined()
    expire(client)
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual(['POST /api/password-token', 'POST /oauth/token', `GET ${ARTICLE}`])
    expect(form(calls[1])).toEqual({ grant_type: 'refresh_token', refresh_token: 'refresh-3', client_id: 'druxt' })
    // A refresh's answer keeps the Consumer that issued the session, and a Consumer given with the tokens is kept.
    client.auth!.setTokens({ access_token: 'access-5' }, 'druxt-password')
    client.auth!.setTokens({ access_token: 'access-6' }, undefined, true)
    expect(client.auth!.storage.get(AUTH_STORAGE_KEYS.clientId)).toBe('druxt-password')
  })

  // A 307 or a 308 would send the form again, with the user's password or the Consumer's secret, wherever it points.
  it('follows no redirect from the token endpoint, for a sign-in or for a refresh', async () => {
    const inits: RequestInit[] = []
    const fake = drupal({
      'POST /oauth/token': () => new Response(null, { status: 307, headers: { Location: 'http://elsewhere.test/oauth/token' } }),
      [`GET ${ARTICLE}`]: article,
    })
    const fetch: DruxtFetch = (url, init) => {
      inits.push(init as RequestInit)
      return fake.fetch(url, init)
    }
    const fresh = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } })
    await expect(fresh.auth!.loginWithPassword({ username: 'editor', password: 'pw' })).rejects.toMatchObject({ response: { status: 307 } })
    expect(inits.map((init) => init.redirect)).toEqual(['manual'])
    expect(fresh.auth!.loggedIn).toBe(false)

    // A refresh that is answered with a redirect has failed, and was not refused: the session is kept.
    const client = signedIn(fetch)
    expire(client)
    await client.request(ARTICLE)
    expect(client.auth.loggedIn).toBe(true)
    expect(requested(fake.calls)).toEqual(['POST /oauth/token', 'POST /oauth/token', `GET ${ARTICLE}`])
    // The token requests alone: a read follows a redirect as before.
    expect(inits.map((init) => init.redirect)).toEqual(['manual', 'manual', undefined])
  })

  // Node gives the redirect's own status. A browser hides it, and gives a response with the status 0.
  it.each([308, 0])('says that the token URL redirects, and what to set, for a response with the status %i', async (status) => {
    const answer = status ? new Response(null, { status, headers: { Location: 'https://drupal.test/oauth/token' } }) : Response.error()
    const { auth, log } = new DruxtClient(BASE_URL, { fetch: async () => answer, auth: { clientId: 'druxt' } })
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const error = await auth!.loginWithPassword({ username: 'editor', password: 'correct horse' }).catch((error: unknown) => error) as Error
    expect(error).toMatchObject({ response: { status } })
    expect(error.message).toContain(`${BASE_URL}/oauth/token answered with a redirect`)
    expect(error.message).toContain('`auth.tokenUrl`')
    expect(error.message).not.toContain('correct horse')
    // The sign-in pages show a visitor none of this, so the developer reads it in the console.
    expect(warn).toHaveBeenCalledExactlyOnceWith(error.message)
  })

  // A password sign-in can go to a token URL of its own. Setting `auth.tokenUrl` would not change that one.
  it('names the option that holds the URL that redirects', async () => {
    const redirects = () => new Response(null, { status: 308, headers: { Location: 'https://drupal.test/token' } })
    const { fetch } = drupal({ 'POST /api/password-token': redirects, 'POST /oauth/token': redirects })
    const { auth, log } = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', passwordTokenUrl: '/api/password-token' } })
    vi.spyOn(log, 'warn').mockImplementation(() => {})
    const password = await auth!.loginWithPassword({ username: 'editor', password: 'pw' }).catch((error: unknown) => error) as Error
    expect(password.message).toContain(`${BASE_URL}/api/password-token answered with a redirect`)
    expect(password.message).toContain('`auth.passwordTokenUrl`')
    expect(password.message).not.toContain('`auth.tokenUrl`')
    const code = await auth!.exchangeCode({ code: 'c', verifier: 'v', redirectUri: 'https://site.test/callback' }).catch((error: unknown) => error) as Error
    expect(code.message).toContain('`auth.tokenUrl`')
  })

  // A 200 that is not Simple OAuth's, such as a login page or a proxy's own answer, holds no token.
  it.each([
    ['an empty object', () => json({})],
    ['an empty token', () => json({ access_token: '', expires_in: 300 })],
    ['a token that is not text', () => json({ access_token: { value: 'access-2' } })],
    ['a page', () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })],
    ['no body', () => new Response(null, { status: 204 })],
  ])('fails a sign-in answered with %s, and holds no session', async (_, answer) => {
    const { fetch } = drupal({ 'POST /oauth/token': answer })
    const { auth } = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } })
    await expect(auth!.loginWithPassword({ username: 'editor', password: 'pw' })).rejects.toThrow('answered with no access token')
    expect([auth!.loggedIn, auth!.accessToken]).toEqual([false, undefined])
  })

  it('fails a refresh answered with no access token, and keeps the session', async () => {
    const { fetch } = drupal({ 'POST /oauth/token': () => json({}) })
    const { auth } = signedIn(fetch)
    await expect(auth.refresh()).rejects.toThrow('answered with no access token')
    expect([auth.accessToken, auth.refreshToken]).toEqual(['access-1', 'refresh-1'])
  })

  it('leaves the message of any other failed token request as it was', async () => {
    const { fetch } = drupal({ 'POST /oauth/token': () => json({ error: 'invalid_grant' }, 401) })
    const { auth } = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } })
    await expect(auth!.loginWithPassword({ username: 'editor', password: 'pw' })).rejects.toThrow('Request failed with status code 401')
  })
})

describe('DruxtAuth', () => {
  it('requires a clientId', () => {
    expect(() => new DruxtAuth(new DruxtClient(BASE_URL), { clientId: '' })).toThrow('DruxtAuth requires a clientId.')
  })

  it('signs in with a password, without the bearer token and with the secret', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch, { clientSecret: 'secret', scope: 'editor' })
    const tokens = await client.auth.loginWithPassword({ username: 'editor', password: 'correct horse' })
    expect(tokens).toEqual({ token_type: 'Bearer', access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })
    expect(form(calls[0])).toEqual({ grant_type: 'password', username: 'editor', password: 'correct horse', scope: 'editor', client_id: 'druxt', client_secret: 'secret' })
    expect(calls[0]?.headers.Authorization).toBeUndefined()
    expect([client.auth.accessToken, client.auth.refreshToken, client.auth.loggedIn, client.auth.expired]).toEqual(['access-2', 'refresh-2', true, false])
  })

  it('drops the stored refresh token when a sign-in issues none', async () => {
    const { fetch } = drupal({ 'POST /oauth/token': () => json({ access_token: 'access-2', expires_in: 300 }) })
    const client = signedIn(fetch, { clientSecret: 'secret' })
    await client.auth.loginWithPassword({ username: 'editor', password: 'correct horse' })
    expect([client.auth.accessToken, client.auth.refreshToken, client.auth.canRefresh]).toEqual(['access-2', undefined, false])
  })

  it('keeps the refresh token when a refresh issues no new one, as RFC 6749 section 6 allows', async () => {
    const { fetch, calls } = drupal({ 'POST /oauth/token': () => json({ access_token: 'access-2', expires_in: 300 }) })
    const client = signedIn(fetch)
    await client.auth.refresh()
    expect(form(calls[0])).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'refresh-1' })
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-2', 'refresh-1'])
  })

  // As druxt-auth 0.x, whose password sign-in forgot the stored tokens before it asked Drupal: a visitor who tried to
  // sign in as someone else is never left signed in as the first user.
  it.each([400, 401, 500])('forgets the session it had when a password sign-in fails with a %i', async (status) => {
    const client = signedIn(simpleOauth(() => true, status).fetch)
    await expect(client.auth.loginWithPassword({ username: 'other', password: 'wrong' })).rejects.toMatchObject({ response: { status } })
    expect([client.auth.loggedIn, client.auth.accessToken, client.auth.refreshToken]).toEqual([false, undefined, undefined])
  })

  it('forgets the session it had when the code exchange is refused', async () => {
    const client = signedIn(simpleOauth(() => true, 400).fetch)
    await expect(client.auth.exchangeCode({ code: 'c', verifier: 'v', redirectUri: 'https://site.test/callback' })).rejects.toMatchObject({ response: { status: 400 } })
    expect(client.auth.loggedIn).toBe(false)
  })

  it('keeps a later sign-in when an earlier one fails after it', async () => {
    const answers: Record<string, () => void> = {}
    const { fetch } = drupal({
      'POST /oauth/token': (call) => new Promise<Response>((resolve) => {
        const user = form(call).username!
        answers[user] = () => resolve(user === 'a' ? json({ error: 'invalid_grant' }, 400) : json({ access_token: `access-${user}`, refresh_token: `refresh-${user}`, expires_in: 300 }))
      }),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    const first = client.auth.loginWithPassword({ username: 'a', password: 'wrong' })
    const second = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(Object.keys(answers)).toHaveLength(2))
    answers.b!()
    await second
    answers.a!()
    await expect(first).rejects.toMatchObject({ response: { status: 400 } })
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  it('signs in with client credentials', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt-build', clientSecret: 'secret' } })
    await client.auth!.loginWithClientCredentials({ scope: 'druxt_build' })
    expect(form(calls[0])).toEqual({ grant_type: 'client_credentials', scope: 'druxt_build', client_id: 'druxt-build', client_secret: 'secret' })
    expect(client.auth!.accessToken).toBe('access-2')
  })

  it('sends the secret to the password grant\'s Consumer alone', async () => {
    const { fetch, calls } = drupal({
      'POST /api/password-token': () => json({ access_token: 'password' }),
      'POST /oauth/token': () => json({ access_token: 'code' }),
    })
    const auth = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', passwordClientId: 'druxt-password', clientSecret: 'secret', passwordTokenUrl: '/api/password-token' } }).auth!
    await auth.loginWithPassword({ username: 'editor', password: 'correct horse' })
    await auth.exchangeCode({ code: 'auth-code', verifier: 'pkce-verifier', redirectUri: 'https://site.test/callback' })
    expect(requested(calls)).toEqual(['POST /api/password-token', 'POST /oauth/token'])
    expect(form(calls[0])).toMatchObject({ client_id: 'druxt-password', client_secret: 'secret' })
    expect(form(calls[1])).toEqual({ grant_type: 'authorization_code', code: 'auth-code', code_verifier: 'pkce-verifier', redirect_uri: 'https://site.test/callback', client_id: 'druxt' })
  })

  // One public Consumer for both sign-ins, with the password grant's requests going to the site's own route.
  it('makes the code grant at the token URL when one Consumer has both sign-ins', async () => {
    const { fetch, calls } = drupal({
      'POST /api/password-token': () => json({ access_token: 'password', refresh_token: 'refresh-2', expires_in: 300 }),
      'POST /oauth/token': () => json({ access_token: 'code' }),
      [`GET ${ARTICLE}`]: article,
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', passwordTokenUrl: '/api/password-token' } })
    await client.auth!.exchangeCode({ code: 'auth-code', verifier: 'pkce-verifier', redirectUri: 'https://site.test/callback' })
    expect(requested(calls)).toEqual(['POST /oauth/token'])
    // The password grant and its refresh go to the route, as before.
    await client.auth!.loginWithPassword({ username: 'editor', password: 'correct horse' })
    expire(client)
    await client.request(ARTICLE)
    expect(requested(calls).slice(1)).toEqual(['POST /api/password-token', 'POST /api/password-token', `GET ${ARTICLE}`])
  })

  it('starts the authorization code grant with an S256 PKCE challenge', async () => {
    const client = new DruxtClient(BASE_URL, { auth: { clientId: 'druxt', authorizeUrl: `${BASE_URL}/oauth/authorize`, scope: 'editor' } })
    const { url, state, verifier } = await client.auth!.authorize({ redirectUri: 'https://site.test/callback', state: 'xyz-state' })
    const params = Object.fromEntries(new URL(url).searchParams)
    expect(url.startsWith(`${BASE_URL}/oauth/authorize?`)).toBe(true)
    expect(state).toBe('xyz-state')
    expect(params).toEqual({
      response_type: 'code',
      client_id: 'druxt',
      redirect_uri: 'https://site.test/callback',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      state: 'xyz-state',
      scope: 'editor',
    })
  })

  it('leaves the scope out when none is set', async () => {
    const { url } = await new DruxtClient(BASE_URL, { auth: { clientId: 'druxt' } }).auth!.authorize({ redirectUri: 'https://site.test/callback' })
    expect(new URLSearchParams(url.split('?')[1]).has('scope')).toBe(false)
  })

  it('sends the visitor to Drupal\'s authorize URL by default', async () => {
    const { url } = await new DruxtClient(BASE_URL, { auth: { clientId: 'druxt' } }).auth!.authorize({ redirectUri: 'https://site.test/callback' })
    expect(url.startsWith(`${BASE_URL}/oauth/authorize?`)).toBe(true)
  })

  // A sign-in whose Drupal session is on the site's own origin takes the authorize step there, through the proxy.
  it('sends the visitor to the authorize URL one sign-in names, and the next to the configured one again', async () => {
    const auth = new DruxtClient(BASE_URL, { auth: { clientId: 'druxt', authorizeUrl: `${BASE_URL}/oauth/authorize` } }).auth!
    const proxied = await auth.authorize({ redirectUri: 'https://site.test/callback', authorizeUrl: 'https://site.test/oauth/authorize' })
    expect(proxied.url.startsWith('https://site.test/oauth/authorize?')).toBe(true)
    expect(Object.fromEntries(new URL(proxied.url).searchParams)).toMatchObject({ response_type: 'code', client_id: 'druxt', code_challenge_method: 'S256' })
    const next = await auth.authorize({ redirectUri: 'https://site.test/callback' })
    expect(next.url.startsWith(`${BASE_URL}/oauth/authorize?`)).toBe(true)
  })

  it('keeps a query the authorize URL already has, and adds its own to it', async () => {
    const client = new DruxtClient(BASE_URL, { auth: { clientId: 'druxt', authorizeUrl: '/oauth/authorize?audience=site' } })
    const { url } = await client.auth!.authorize({ redirectUri: 'https://site.test/callback', state: 'xyz-state' })
    expect(url.startsWith(`${BASE_URL}/oauth/authorize?audience=site&`)).toBe(true)
    expect(Object.fromEntries(new URL(url).searchParams)).toMatchObject({ audience: 'site', response_type: 'code', client_id: 'druxt', state: 'xyz-state' })
  })

  it('makes a URL-safe PKCE verifier and its challenge', async () => {
    const { verifier, challenge } = await createPkce()
    expect(verifier).toMatch(/^[\w-]{64}$/)
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
  })

  // A 403 is Drupal saying no to this user: the token was accepted. A request with no answer says nothing of it.
  describe('a signed-in read that is not answered with a 401', () => {
    it.each([['a refresh token', 'refresh-1'], ['no refresh token', undefined]] as const)('is not refreshed, repeated or signed out for a 403, with %s', async (_name, refreshToken) => {
      const { fetch, calls } = drupal({
        'POST /oauth/token': () => json({ token_type: 'Bearer', access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
        [`GET ${ARTICLE}`]: () => json({ errors: [{ title: 'Forbidden' }] }, 403),
      })
      const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
      client.auth.setTokens({ access_token: 'access-1', refresh_token: refreshToken, expires_in: 300 }, 'druxt')
      await expect(client.request(ARTICLE)).rejects.toMatchObject({ response: { status: 403 } })
      expect(requested(calls)).toEqual([`GET ${ARTICLE}`])
      expect([client.auth.loggedIn, client.auth.accessToken]).toEqual([true, 'access-1'])
    })

    it('is not refreshed, repeated or signed out when the request gets no answer at all', async () => {
      const { fetch, calls } = drupal({
        'POST /oauth/token': () => json({ token_type: 'Bearer', access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }),
        [`GET ${ARTICLE}`]: () => { throw new TypeError('fetch failed') },
      })
      const client = signedIn(fetch)
      await expect(client.request(ARTICLE)).rejects.toThrow('fetch failed')
      expect(requested(calls)).toEqual([`GET ${ARTICLE}`])
      expect([client.auth.loggedIn, client.auth.accessToken, client.auth.refreshToken]).toEqual([true, 'access-1', 'refresh-1'])
    })
  })

  // druxt-auth 0.x refused to replay a URL such as `//evil.test/collect`, which names another host.
  describe('a URL that names another host without a scheme the client reads', () => {
    const urls = ['//evil.test/collect', '/\\evil.test/collect', 'HTTPS://evil.test/collect']

    it.each(urls)('sends %s to Drupal\'s own origin, as a path there, and the token with it to no other', async (url) => {
      const { fetch, calls } = drupal({})
      const client = signedIn(fetch)
      await client.request(url).catch(() => undefined)
      expect(calls).toHaveLength(1)
      expect(new URL(calls[0]!.url).origin).toBe(BASE_URL)
      expect(calls[0]!.headers.Authorization).toBe('Bearer access-1')
    })

    // A proxied client with no page, as on a server, has no origin to put before a path. What it sends is the URL as
    // a browser on the site would resolve it: another host gets no token, and a path on the site is the site's.
    it.each(urls)('sends %s no token from a proxied client with no page, unless it is a path on the site itself', async (url) => {
      const { fetch, calls } = drupal({})
      const client = new DruxtClient(BASE_URL, { fetch, proxy: { api: true }, auth: { clientId: 'druxt' } })
      client.auth!.setTokens({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 }, 'druxt')
      await client.request(url).catch(() => undefined)
      expect(calls).toHaveLength(1)
      const elsewhere = new URL(calls[0]!.url, 'https://site.test').origin !== 'https://site.test'
      const token = Object.keys(calls[0]!.headers).some((name) => name.toLowerCase() === 'authorization')
      expect([calls[0]!.url, elsewhere, token]).toEqual(url.startsWith('HTTPS:') ? ['/HTTPS://evil.test/collect', false, true] : [url, true, false])
    })
  })

  it('reuses a refresh until the grace period is over, and refreshes again for a refusal past it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    expect(await client.auth.refresh()).toMatchObject({ access_token: 'access-2' })
    // The default grace is 5000 milliseconds.
    vi.advanceTimersByTime(4999)
    expect(await client.auth.refresh()).toBeUndefined()
    expect(calls).toHaveLength(1)
    vi.advanceTimersByTime(2)
    expect(await client.auth.refresh()).toMatchObject({ access_token: 'access-3' })
    expect(calls).toHaveLength(2)
  })

  it('reuses a refresh made within the grace period', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    expect(await client.auth.refresh()).toMatchObject({ access_token: 'access-2' })
    expect(await client.auth.refresh()).toBeUndefined()
    expect(calls).toHaveLength(1)
  })

  it('refreshes a session signed in within the grace of the last session\'s refresh', async () => {
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch)
    expect(await client.auth.refresh()).toMatchObject({ access_token: 'access-2' })
    await client.auth.loginWithPassword({ username: 'b', password: 'b' })
    // The grace belongs to the session the refresh was for: the new session's own refresh runs.
    expect(await client.auth.refresh()).toMatchObject({ access_token: 'access-4' })
    expect(calls.map((call) => form(call).grant_type)).toEqual(['refresh_token', 'password', 'refresh_token'])
    expect(form(calls[2]).refresh_token).toBe('refresh-3')
  })

  // A server answering several renders of one browser at once, each with a client of its own, shares one refresh
  // between them through `refresh.share`, as one refresh token can be spent only once.
  const sharing = () => {
    const running = new Map<string, Promise<unknown>>()
    const share = <T>(session: string, start: () => Promise<T>): Promise<T> => {
      if (!running.has(session)) running.set(session, start())
      return running.get(session) as Promise<T>
    }
    return { running, share }
  }

  it('shares a refresh through refresh.share, and each client stores the tokens it shared', async () => {
    const { fetch, calls } = simpleOauth((authorization) => authorization === 'Bearer access-2')
    const { running, share } = sharing()
    const renders = [signedIn(fetch, { refresh: { share } }), signedIn(fetch, { refresh: { share } })]
    const responses = await Promise.all(renders.map((client) => client.request(ARTICLE)))
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect(requested(calls).filter((call) => call === 'POST /oauth/token')).toHaveLength(1)
    expect(running.size).toBe(1)
    for (const client of renders) expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-2', 'refresh-2'])

    const other = signedIn(fetch, { refresh: { share } })
    other.auth.setTokens({ access_token: 'access-9', refresh_token: 'refresh-9', expires_in: 300 }, 'druxt')
    await other.auth.refresh()
    // Another session is another key.
    expect(running.size).toBe(2)
  })

  it('stores a shared refresh only in a client still holding the session it was for', async () => {
    let issue = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 })) }),
    })
    const { share } = sharing()
    const owner = signedIn(fetch, { refresh: { share } })
    const joined = signedIn(fetch, { refresh: { share } })
    const refreshes = [owner.auth.refresh(), joined.auth.refresh()]
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // A sign-in on the joined client before the shared refresh answers is newer, and kept.
    joined.auth.setTokens({ access_token: 'access-new', refresh_token: 'refresh-new', expires_in: 300 }, 'druxt')
    issue()
    await expect(refreshes[0]).resolves.toMatchObject({ access_token: 'access-2' })
    // The joined client's refresh was for the session it no longer holds.
    await expect(refreshes[1]).rejects.toMatchObject({ superseded: true })
    expect(owner.auth.accessToken).toBe('access-2')
    expect([joined.auth.accessToken, joined.auth.refreshToken]).toEqual(['access-new', 'refresh-new'])
  })

  it('refreshes a session signed in while the last session\'s refresh was pending, on its own', async () => {
    for (const share of [undefined, sharing().share]) {
      const answer: Record<string, () => void> = {}
      const { fetch, calls } = drupal({
        'POST /oauth/token': (call) => {
          const fields = form(call)
          if (fields.grant_type === 'password') return json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })
          const next = fields.refresh_token === 'refresh-1' ? '2' : 'b2'
          return new Promise<Response>((resolve) => { answer[fields.refresh_token!] = () => resolve(json({ access_token: `access-${next}`, refresh_token: `refresh-${next}`, expires_in: 300 })) })
        },
        [`GET ${ARTICLE}`]: (call) => (call.headers.Authorization === 'Bearer access-b2' ? json(article) : json({ errors: [{ title: 'Unauthorized' }] }, 401)),
      })
      const client = signedIn(fetch, share ? { refresh: { share } } : {})
      const last = client.auth.refresh().catch((reason: unknown) => reason)
      await vi.waitFor(() => expect(answer['refresh-1']).toBeDefined())
      await client.auth.loginWithPassword({ username: 'b', password: 'b' })
      // The new session's 401 starts a refresh of its own, rather than waiting on the last session's.
      const read = client.request(ARTICLE)
      await vi.waitFor(() => expect(answer['refresh-b']).toBeDefined())
      answer['refresh-1']!()
      expect(isSuperseded(await last)).toBe(true)
      // The last session's refresh, answering first, leaves the new session's as the one in flight, which a caller joins.
      const joined = client.auth.refresh()
      answer['refresh-b']!()
      expect((await read).status).toBe(200)
      await expect(joined).resolves.toMatchObject({ access_token: 'access-b2' })
      expect(calls.filter((call) => call.method === 'POST').map((call) => form(call).refresh_token ?? form(call).grant_type)).toEqual(['refresh-1', 'password', 'refresh-b'])
      expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b2', 'refresh-b2'])
    }
  })

  it('keeps a logout made while a sign-in was pending', async () => {
    let answer = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': () => new Promise<Response>((resolve) => { answer = () => resolve(json({ access_token: 'late', refresh_token: 'late-r', expires_in: 300 })) }),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    const signIn = client.auth.loginWithPassword({ username: 'editor', password: 'correct horse' })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    await client.auth.logout()
    answer()
    await expect(signIn).rejects.toMatchObject({ superseded: true })
    expect([client.auth.loggedIn, client.auth.accessToken]).toEqual([false, undefined])
  })

  it('keeps the later of two overlapping sign-ins', async () => {
    const answers: Record<string, () => void> = {}
    const { fetch } = drupal({
      'POST /oauth/token': (call) => new Promise<Response>((resolve) => {
        const user = form(call).username!
        answers[user] = () => resolve(json({ access_token: `access-${user}`, refresh_token: `refresh-${user}`, expires_in: 300 }))
      }),
    })
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    const first = client.auth.loginWithPassword({ username: 'a', password: 'pw' })
    const second = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(Object.keys(answers)).toHaveLength(2))
    answers.b!()
    await second
    answers.a!()
    await expect(first).rejects.toMatchObject({ superseded: true })
    expect([client.auth.accessToken, client.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  it('tells a superseded rejection from any other with isSuperseded()', async () => {
    const answers: Record<string, () => void> = {}
    let refreshed: (() => void) | undefined
    const { fetch } = drupal({
      'POST /oauth/token': (call) => new Promise<Response>((resolve) => {
        const answer = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }))
        if (form(call).grant_type === 'refresh_token') refreshed = answer
        else answers[form(call).username!] = answer
      }),
    })
    // A sign-in a later sign-in replaced.
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }) as DruxtClient & { auth: DruxtAuth }
    const first = client.auth.loginWithPassword({ username: 'a', password: 'pw' }).catch((error: unknown) => error)
    const second = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(Object.keys(answers)).toHaveLength(2))
    answers.b!()
    await second
    answers.a!()
    expect(isSuperseded(await first)).toBe(true)
    // A sign-in a sign-out replaced.
    const signIn = client.auth.loginWithPassword({ username: 'c', password: 'pw' }).catch((error: unknown) => error)
    await vi.waitFor(() => expect(answers.c).toBeDefined())
    await client.auth.logout()
    answers.c!()
    expect(isSuperseded(await signIn)).toBe(true)
    // A refresh a sign-in replaced.
    const refreshing = signedIn(fetch)
    const refresh = refreshing.auth.refresh().catch((error: unknown) => error)
    await vi.waitFor(() => expect(refreshed).toBeDefined())
    refreshing.auth.setTokens({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 }, 'druxt')
    refreshed!()
    expect(isSuperseded(await refresh)).toBe(true)
    // Anything else is not.
    for (const other of [new Error('superseded'), { superseded: true }, Object.assign(new Error('x'), { superseded: 'yes' }), undefined, null, 'superseded']) {
      expect(isSuperseded(other)).toBe(false)
    }
  })

  it('refuses more refreshes than the limit allows in a window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { fetch, calls } = simpleOauth(() => true)
    const client = signedIn(fetch, { refresh: { grace: 0, limit: 2, window: 30_000 } })
    await client.auth.refresh()
    await client.auth.refresh()
    await expect(client.auth.refresh()).rejects.toThrow('DruxtAuth refresh limit reached.')
    expect(calls).toHaveLength(2)
    vi.setSystemTime(Date.now() + 30_000)
    await client.auth.refresh()
    expect(calls).toHaveLength(3)
  })

  it('cannot refresh without a refresh token', async () => {
    const client = new DruxtClient(BASE_URL, { fetch: drupal({}).fetch, auth: { clientId: 'druxt' } })
    await expect(client.auth!.refresh()).rejects.toThrow('DruxtAuth holds no refresh token.')
  })

  it('forgets tokens Drupal refused, and keeps them through a server error', async () => {
    const refused = signedIn(simpleOauth(() => true, 401).fetch)
    await expect(refused.auth.refresh()).rejects.toMatchObject({ response: { status: 401 } })
    expect(refused.auth.loggedIn).toBe(false)

    const failed = signedIn(simpleOauth(() => true, 500).fetch)
    await expect(failed.auth.refresh()).rejects.toMatchObject({ response: { status: 500 } })
    expect(failed.auth.refreshToken).toBe('refresh-1')
  })

  it('gets the signed-in user from userinfo', async () => {
    const { fetch, calls } = drupal({ 'GET /oauth/userinfo': { sub: '1', name: 'editor' } })
    expect(await new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt' } }).auth!.getUser()).toBeUndefined()
    expect(calls).toHaveLength(0)
    expect(await signedIn(fetch).auth.getUser()).toEqual({ sub: '1', name: 'editor' })
    expect(calls[0]?.headers.Authorization).toBe('Bearer access-1')
  })
})

// In a browser behind the site's proxy, the tokens stay in httpOnly cookies the site's server holds. The browser's
// client holds only the session marker, the access token's expiry, and the proxy adds the Authorization header.
describe('a session the site\'s server holds', () => {
  const TOKEN_ROUTE = `${BASE_URL}/api/_druxt/auth/token`
  const marker = (value?: string) => {
    const values = new Map<string, string | number | undefined>(value ? [[AUTH_STORAGE_KEYS.session, value]] : [])
    const storage: AuthStorage = { get: (key) => values.get(key), set: (key, value) => { values.set(key, value) }, remove: (key) => { values.delete(key) } }
    return { values, storage }
  }
  const server = (accepts: (call: Call) => boolean = () => true) => drupal({
    'POST /api/_druxt/auth/token': () => json({ token_type: 'Bearer', expires_in: 300 }),
    'POST /api/_druxt/auth/logout': () => new Response(null, { status: 204 }),
    [`GET ${ARTICLE}`]: (call) => (accepts(call) ? json(article) : json({ errors: [{ title: 'Unauthorized' }] }, 401)),
  })
  const sessionClient = (fetch: DruxtFetch, storage: AuthStorage) => new DruxtClient(BASE_URL, {
    fetch,
    auth: { clientId: 'druxt', session: true, tokenUrl: TOKEN_ROUTE, passwordTokenUrl: TOKEN_ROUTE, logoutUrl: `${BASE_URL}/api/_druxt/auth/logout`, storage },
  }) as DruxtClient & { auth: DruxtAuth }

  it('is signed in by its marker, and sends no Authorization header of its own', async () => {
    const { fetch, calls } = server()
    const client = sessionClient(fetch, marker(String(Date.now() + 300_000)).storage)
    expect(client.auth.loggedIn).toBe(true)
    expect(client.auth.accessToken).toBeUndefined()
    expect(client.auth.refreshToken).toBeUndefined()
    await client.request(ARTICLE)
    expect(calls[0]?.headers.Authorization).toBeUndefined()
    expect(sessionClient(fetch, marker().storage).auth.loggedIn).toBe(false)
  })

  it('reads its expiry from the marker, and never expires on a marker with none', () => {
    expect(sessionClient(drupal({}).fetch, marker(String(Date.now() - 1000)).storage).auth.expired).toBe(true)
    expect(sessionClient(drupal({}).fetch, marker(String(Date.now() + 1000)).storage).auth.expired).toBe(false)
    expect(sessionClient(drupal({}).fetch, marker('on').storage).auth.expired).toBe(false)
  })

  it('takes an expires_in of 0 as an expiry, so its marker is no marker with none', () => {
    const { values, storage } = marker()
    const client = sessionClient(drupal({}).fetch, storage)
    client.auth.setTokens({ access_token: '', expires_in: 0 })
    expect(values.get(AUTH_STORAGE_KEYS.session)).not.toBe('on')
    expect(client.auth.expired).toBe(true)
  })

  it('signs in through the site\'s token route, keeping no token, only the marker', async () => {
    const { fetch, calls } = server()
    const { values, storage } = marker()
    const client = sessionClient(fetch, storage)
    await client.auth.loginWithPassword({ username: 'editor', password: 'pw' })
    expect(requested(calls)).toEqual(['POST /api/_druxt/auth/token'])
    expect([...values.keys()]).toEqual([AUTH_STORAGE_KEYS.session])
    expect(client.auth.loggedIn).toBe(true)
  })

  it('refreshes an expired session and a 401 through the token route, with no refresh token of its own', async () => {
    const { fetch, calls } = server(() => calls.some((c) => c.url.includes('/api/_druxt/auth/token')))
    const client = sessionClient(fetch, marker(String(Date.now() + 300_000)).storage)
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /api/_druxt/auth/token', `GET ${ARTICLE}`])
    expect(form(calls[1])).toEqual({ grant_type: 'refresh_token', client_id: 'druxt' })

    const expired = server()
    const stale = sessionClient(expired.fetch, marker(String(Date.now() - 1000)).storage)
    await stale.request(ARTICLE)
    expect(requested(expired.calls)).toEqual(['POST /api/_druxt/auth/token', `GET ${ARTICLE}`])
  })

  it('refreshes a session at the route that issued it, after a reload too, when the password sign-in has its own Consumer and route', async () => {
    const PASSWORD_ROUTE = `${BASE_URL}/api/password-token`
    const answer = () => json({ token_type: 'Bearer', expires_in: 300 })
    const { fetch, calls } = drupal({ 'POST /api/_druxt/auth/token': answer, 'POST /api/password-token': answer })
    const { values, storage } = marker()
    const open = () => new DruxtClient(BASE_URL, {
      fetch,
      auth: { clientId: 'druxt', passwordClientId: 'druxt-password', session: true, tokenUrl: TOKEN_ROUTE, passwordTokenUrl: PASSWORD_ROUTE, storage },
    }) as DruxtClient & { auth: DruxtAuth }
    const client = open()
    await client.auth.loginWithPassword({ username: 'editor', password: 'pw' })
    await client.auth.refresh()
    await open().auth.refresh()
    expect(requested(calls)).toEqual(Array(3).fill('POST /api/password-token'))
    expect(form(calls[2])).toEqual({ grant_type: 'refresh_token', client_id: 'druxt-password' })

    // A code sign-in after it is the other Consumer's, and so is its refresh.
    calls.length = 0
    await client.auth.exchangeCode({ code: 'code', verifier: 'verifier', redirectUri: `${BASE_URL}/callback` })
    await client.auth.refresh()
    expect(requested(calls)).toEqual(Array(2).fill('POST /api/_druxt/auth/token'))
    expect([...values.keys()]).toEqual([AUTH_STORAGE_KEYS.session])
  })

  // The refresh was answered before the other tab signed in, and its body is read after. The site's server ended
  // nothing, so only the Consumer the storage names tells the two sessions apart.
  describe.each([
    ['server', true],
    ['browser', false],
  ])('with the tokens held by the %s', (_holder, session) => {
    const PASSWORD_ROUTE = `${BASE_URL}/api/password-token`
    const byPassword = (client: DruxtClient) => client.auth!.loginWithPassword({ username: 'editor', password: 'pw' })
    const byCode = (client: DruxtClient) => client.auth!.exchangeCode({ code: 'code', verifier: 'verifier', redirectUri: `${BASE_URL}/callback` })

    it.each([
      ['a code sign-in', byPassword, byCode, undefined, 'POST /api/_druxt/auth/token'],
      ['a password sign-in', byCode, byPassword, 'druxt-password', 'POST /api/password-token'],
    ] as const)('keeps the Consumer of %s another tab completed while a refresh\'s answer was read', async (_name, before, after, consumer, route) => {
      let read = () => {}
      let issued = 0
      const answer = (call: Call) => {
        issued += 1
        const body = JSON.stringify({ token_type: 'Bearer', expires_in: 300 * issued, ...(session ? {} : { access_token: `access-${issued}`, refresh_token: `refresh-${issued}` }) })
        if (form(call).grant_type !== 'refresh_token' || issued > 2) return new Response(body)
        return new Response(new ReadableStream({ start: (controller) => {
          read = () => {
            controller.enqueue(new TextEncoder().encode(body))
            controller.close()
          }
        } }))
      }
      const { fetch, calls } = drupal({ 'POST /api/_druxt/auth/token': answer, 'POST /api/password-token': answer, [`PATCH ${ARTICLE}`]: () => json(article) })
      const { values, storage } = marker()
      const open = () => new DruxtClient(BASE_URL, {
        fetch,
        auth: { clientId: 'druxt', passwordClientId: 'druxt-password', session, tokenUrl: TOKEN_ROUTE, passwordTokenUrl: PASSWORD_ROUTE, storage },
      }) as DruxtClient & { auth: DruxtAuth }
      const [first, second] = [open(), open()]
      await before(first)
      values.set(session ? AUTH_STORAGE_KEYS.session : AUTH_STORAGE_KEYS.expiresAt, String(Date.now() - 1000))
      // A write waits on the refresh.
      const write = first.request(ARTICLE, { method: 'PATCH', body: article }).catch((error: unknown) => error)
      await vi.waitFor(() => expect(calls).toHaveLength(2))
      await after(second)
      const stored = new Map(values)
      read()
      const outcome = await write

      expect(values.get(AUTH_STORAGE_KEYS.clientId)).toBe(session ? consumer : consumer ?? 'druxt')
      expect(values).toEqual(stored)
      expect(isSuperseded(outcome)).toBe(true)
      expect(requested(calls)).not.toContain(`PATCH ${ARTICLE}`)

      calls.length = 0
      await second.auth.refresh()
      expect(requested(calls)).toEqual([route])
      expect(form(calls[0]).client_id).toBe(consumer ?? 'druxt')
    })
  })

  it('asks the proxy to leave its credentials off a request made with auth: false', async () => {
    const { fetch, calls } = server()
    await sessionClient(fetch, marker('on').storage).request(ARTICLE, { auth: false })
    expect(calls[0]?.headers['X-Druxt-Auth']).toBe('none')
    expect(calls[0]?.headers.Authorization).toBeUndefined()
  })

  it('asks the proxy for no credentials on every request once a refused refresh signed it out, though the route kept its cookies', async () => {
    const PRIVATE = '/jsonapi/node/article/private'
    // A site's own token route refuses the refresh and keeps its cookies. Its proxy adds their token unless it is
    // asked for none. Drupal refuses one request of that account's.
    const actsAs: string[] = []
    const { fetch, calls } = drupal({
      'POST /api/_druxt/auth/token': () => json({ error: 'invalid_grant' }, 400),
      [`GET ${ARTICLE}`]: (call) => {
        actsAs.push(call.headers['X-Druxt-Auth'] === 'none' ? 'anonymous' : 'the cookies\' account')
        return call.headers['X-Druxt-Auth'] === 'none' ? json(article) : json({ errors: [{ title: 'Unauthorized' }] }, 401)
      },
      [`GET ${PRIVATE}`]: (call) => {
        actsAs.push(call.headers['X-Druxt-Auth'] === 'none' ? 'anonymous' : 'the cookies\' account')
        return json(article)
      },
    })
    const client = sessionClient(fetch, marker('on').storage)
    await client.request(ARTICLE)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /api/_druxt/auth/token', `GET ${ARTICLE}`])
    expect(client.auth.loggedIn).toBe(false)
    await client.request(PRIVATE)
    expect(actsAs).toEqual(['the cookies\' account', 'anonymous', 'anonymous'])
  })

  it('asks the proxy for no credentials while it holds no marker', async () => {
    const { fetch, calls } = server()
    await sessionClient(fetch, marker().storage).request(ARTICLE)
    expect(calls[0]?.headers['X-Druxt-Auth']).toBe('none')
  })

  // The cookies of a session the site's server holds stay without a `logoutUrl`, and while a sign-in runs.
  it.each<[string, (auth: DruxtAuth) => unknown]>([
    ['signs out', (auth) => auth.logout()],
    ['starts to sign in', (auth) => { void auth.loginWithPassword({ username: 'b', password: 'pw' }) }],
  ])('asks the proxy for no credentials on a request that waits on a refresh while the visitor %s', async (_name, end) => {
    const answers: Array<() => void> = []
    const { fetch, calls } = drupal({
      'POST /api/_druxt/auth/token': () => new Promise<Response>((resolve) => { answers.push(() => resolve(json({ token_type: 'Bearer', expires_in: 300 }))) }),
      [`GET ${ARTICLE}`]: article,
    })
    const { storage } = marker(String(Date.now() - 1000))
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', session: true, tokenUrl: TOKEN_ROUTE, storage } }) as DruxtClient & { auth: DruxtAuth }
    const waiting = client.request(ARTICLE)
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    await end(client.auth)
    answers[0]!()
    await waiting
    expect(calls.filter((call) => call.url.endsWith(ARTICLE)).map((call) => call.headers['X-Druxt-Auth'])).toEqual(['none'])
  })

  it('sends a signed-out read again with the session another tab signed in meanwhile', async () => {
    const { values, storage } = marker()
    const { fetch, calls } = drupal({
      [`GET ${ARTICLE}`]: (call) => {
        if (call.headers['X-Druxt-Auth'] !== 'none') return json(article)
        values.set(AUTH_STORAGE_KEYS.session, 'on')
        return json({ errors: [{ title: 'Unauthorized' }] }, 401)
      },
    })
    expect((await sessionClient(fetch, storage).request(ARTICLE)).status).toBe(200)
    expect(calls.map((call) => call.headers['X-Druxt-Auth'])).toEqual(['none', undefined])
  })

  it('asks the proxy for no credentials on the read it repeats after a refused refresh', async () => {
    const { fetch, calls } = drupal({
      'POST /api/_druxt/auth/token': () => json({ error: 'invalid_grant' }, 400),
      [`GET ${ARTICLE}`]: (call) => (call.headers['X-Druxt-Auth'] === 'none' ? json(article) : json({ errors: [{ title: 'Unauthorized' }] }, 401)),
    })
    const response = await sessionClient(fetch, marker('on').storage).request(ARTICLE)
    expect(response.status).toBe(200)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, 'POST /api/_druxt/auth/token', `GET ${ARTICLE}`])
    // The token request, made without auth, asks for none too.
    expect(calls.map((call) => call.headers['X-Druxt-Auth'])).toEqual([undefined, 'none', 'none'])
  })

  it('asks the proxy for no credentials on a read refused after another read ended its session', async () => {
    const { values, storage } = marker('on')
    const { fetch, calls } = drupal({
      [`GET ${ARTICLE}`]: (call) => {
        if (call.headers['X-Druxt-Auth'] === 'none') return json(article)
        // Another read's refused refresh ends the session while this one is answered.
        values.delete(AUTH_STORAGE_KEYS.session)
        return json({ errors: [{ title: 'Unauthorized' }] }, 401)
      },
    })
    const response = await sessionClient(fetch, storage).request(ARTICLE)
    expect(response.status).toBe(200)
    expect(requested(calls)).toEqual([`GET ${ARTICLE}`, `GET ${ARTICLE}`])
    expect(calls.map((call) => call.headers['X-Druxt-Auth'])).toEqual([undefined, 'none'])
  })

  it('keeps a second session-mode sign-in through a refused refresh of the first, without expires_in', async () => {
    let refuse = () => {}
    const { fetch } = drupal({
      // A token route that answers without expires_in, so each sign-in stores the same `on` marker.
      'POST /api/_druxt/auth/token': (call) => (form(call).grant_type === 'refresh_token'
        ? new Promise<Response>((resolve) => { refuse = () => resolve(json({ error: 'invalid_grant' }, 400)) })
        : json({ token_type: 'Bearer' })),
    })
    const { values, storage } = marker()
    const client = sessionClient(fetch, storage)
    await client.auth.loginWithPassword({ username: 'a', password: 'pw' })
    const refresh = client.auth.refresh()
    await client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    expect(values.get(AUTH_STORAGE_KEYS.session)).toBe('on')
    refuse()
    await expect(refresh).rejects.toMatchObject({ response: { status: 400 } })
    expect(client.auth.loggedIn).toBe(true)
  })

  /** A site whose token route refuses or fails, and whose article answers each method, anonymously only when asked. */
  const expiredSite = (token: () => Response) => drupal({
    'POST /api/_druxt/auth/token': token,
    ...Object.fromEntries(['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].map((method) => [`${method} ${ARTICLE}`, (call: Call) => (call.headers['X-Druxt-Auth'] === 'none' ? json(article) : json({ errors: [{ title: 'Unauthorized' }] }, 401))])),
  })

  for (const method of ['GET', 'HEAD']) {
    it(`sends a ${method} whose expired session's refresh is refused as the anonymous visitor, asking the proxy for no credentials`, async () => {
      const { fetch, calls } = expiredSite(() => json({ error: 'invalid_grant' }, 400))
      const client = sessionClient(fetch, marker(String(Date.now() - 1000)).storage)
      expect((await client.request(ARTICLE, { method })).status).toBe(200)
      expect(requested(calls)).toEqual(['POST /api/_druxt/auth/token', `${method} ${ARTICLE}`])
      expect(calls[1]?.headers['X-Druxt-Auth']).toBe('none')
      expect(client.auth.loggedIn).toBe(false)
    })
  }

  for (const method of ['POST', 'PATCH', 'DELETE']) {
    it(`does not send a ${method} whose expired session's refresh is refused, and rejects with the refusal`, async () => {
      const { fetch, calls } = expiredSite(() => json({ error: 'invalid_grant' }, 401))
      const client = sessionClient(fetch, marker(String(Date.now() - 1000)).storage)
      await expect(client.request(ARTICLE, { method, body: { data: { type: 'node--article', id: 'a1' } } })).rejects.toMatchObject({ response: { status: 401 } })
      expect(requested(calls)).toEqual(['POST /api/_druxt/auth/token'])
      expect(client.auth.loggedIn).toBe(false)
    })
  }

  it('sends a request whose expired session\'s refresh fails otherwise as the session, and reports its 401', async () => {
    for (const method of ['GET', 'POST']) {
      const { fetch, calls } = expiredSite(() => json({ error: 'server_error' }, 503))
      const { values, storage } = marker(String(Date.now() - 1000))
      const client = sessionClient(fetch, storage)
      await expect(client.request(ARTICLE, { method })).rejects.toMatchObject({ response: { status: 401 } })
      expect(requested(calls)).toEqual(['POST /api/_druxt/auth/token', `${method} ${ARTICLE}`, 'POST /api/_druxt/auth/token'])
      expect(calls[1]?.headers['X-Druxt-Auth']).toBeUndefined()
      expect(values.has(AUTH_STORAGE_KEYS.session)).toBe(true)
    }
  })

  it('signs out through the site\'s logout route, which clears the cookies the browser cannot', async () => {
    const { fetch, calls } = server()
    const { storage } = marker('on')
    await sessionClient(fetch, storage).auth.logout()
    expect(requested(calls)).toEqual(['POST /api/_druxt/auth/logout'])
  })

  it('keeps the session and rejects when the logout route fails', async () => {
    let status = 500
    const { fetch, calls } = drupal({ 'POST /api/_druxt/auth/logout': () => (status === 204 ? new Response(null, { status }) : json({ error: 'server_error' }, status)) })
    const { values, storage } = marker('on')
    const client = sessionClient(fetch, storage)
    await expect(client.auth.logout()).rejects.toMatchObject({ response: { status: 500 } })
    expect([client.auth.loggedIn, values.get(AUTH_STORAGE_KEYS.session)]).toEqual([true, 'on'])
    // Signing out again retries it.
    status = 204
    await client.auth.logout()
    expect(client.auth.loggedIn).toBe(false)
    expect(requested(calls)).toEqual(['POST /api/_druxt/auth/logout', 'POST /api/_druxt/auth/logout'])
  })

  /** A site whose logout route answers when the test says, and whose token route answers at once or when told. */
  const parked = (token: 'now' | 'later' = 'now') => {
    const answers: { logout: () => void, token: () => void } = { logout: () => {}, token: () => {} }
    const tokenReply = () => json({ token_type: 'Bearer' })
    const { fetch, calls } = drupal({
      'POST /api/_druxt/auth/logout': () => new Promise<Response>((resolve) => { answers.logout = () => resolve(new Response(null, { status: 204 })) }),
      'POST /api/_druxt/auth/token': () => (token === 'now'
        ? tokenReply()
        : new Promise<Response>((resolve) => { answers.token = () => resolve(tokenReply()) })),
    })
    return { answers, fetch, calls }
  }

  it('forgets a sign-in completed while its logout route ran, and resolves', async () => {
    const { answers, fetch, calls } = parked()
    const { values, storage } = marker('on')
    const client = sessionClient(fetch, storage)
    const logout = client.auth.logout()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    await client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    answers.logout()
    await expect(logout).resolves.toBeUndefined()
    // The route deleted the session cookies as it answered: a logout that succeeds leaves no session.
    expect([client.auth.loggedIn, values.size]).toEqual([false, 0])
  })

  it('supersedes a sign-in started while its logout route ran and still pending when it answers', async () => {
    const { answers, fetch, calls } = parked('later')
    const { values, storage } = marker('on')
    const client = sessionClient(fetch, storage)
    const logout = client.auth.logout()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const signIn = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    answers.logout()
    await expect(logout).resolves.toBeUndefined()
    answers.token()
    await expect(signIn).rejects.toMatchObject({ superseded: true })
    expect([client.auth.loggedIn, values.size]).toEqual([false, 0])
  })

  it('supersedes a refresh still pending when its logout route answers', async () => {
    const answers: { logout: () => void, token: () => void } = { logout: () => {}, token: () => {} }
    const { fetch, calls } = drupal({
      'POST /api/_druxt/auth/logout': () => new Promise<Response>((resolve) => { answers.logout = () => resolve(new Response(null, { status: 204 })) }),
      'POST /api/_druxt/auth/token': () => new Promise<Response>((resolve) => { answers.token = () => resolve(json({ token_type: 'Bearer', expires_in: 300 })) }),
    })
    const { values, storage } = marker('on')
    const client = sessionClient(fetch, storage)
    const refresh = client.auth.refresh()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const logout = client.auth.logout()
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    answers.logout()
    await expect(logout).resolves.toBeUndefined()
    answers.token()
    await expect(refresh).rejects.toMatchObject({ superseded: true })
    expect([client.auth.loggedIn, values.size]).toEqual([false, 0])
  })

  it('signs in after a logout as a first sign-in', async () => {
    const { answers, fetch, calls } = parked('later')
    const { values, storage } = marker('on')
    const client = sessionClient(fetch, storage)
    const logout = client.auth.logout()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const early = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    answers.logout()
    await logout
    answers.token()
    expect(isSuperseded(await early.catch((error: unknown) => error))).toBe(true)
    const signIn = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    answers.token()
    const answered = await signIn.catch((error: unknown) => error)
    expect(isSuperseded(answered)).toBe(false)
    expect(answered).toMatchObject({ token_type: 'Bearer' })
    expect([client.auth.loggedIn, values.get(AUTH_STORAGE_KEYS.session)]).toEqual([true, 'on'])
  })

  it('keeps the session, and a sign-in made meanwhile, when the logout route fails', async () => {
    const { fetch } = drupal({
      'POST /api/_druxt/auth/logout': () => json({ error: 'server_error' }, 500),
      'POST /api/_druxt/auth/token': () => json({ token_type: 'Bearer' }),
    })
    const { values, storage } = marker('on')
    const client = sessionClient(fetch, storage)
    const logout = client.auth.logout()
    await client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await expect(logout).rejects.toMatchObject({ response: { status: 500 } })
    expect([client.auth.loggedIn, values.get(AUTH_STORAGE_KEYS.session)]).toEqual([true, 'on'])
  })

  it('forgets the session at once, with no request, when no logout route is set', async () => {
    const { fetch, calls } = server()
    const { values, storage } = marker('on')
    const client = new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', session: true, tokenUrl: TOKEN_ROUTE, storage } }) as DruxtClient & { auth: DruxtAuth }
    const logout = client.auth.logout()
    expect([client.auth.loggedIn, values.size]).toEqual([false, 0])
    await expect(logout).resolves.toBeUndefined()
    expect(calls).toHaveLength(0)
  })

  it('supersedes a sign-in still pending when its logout route answers, started before the logout', async () => {
    const { answers, fetch, calls } = parked('later')
    const client = sessionClient(fetch, marker('on').storage)
    const signIn = client.auth.loginWithPassword({ username: 'b', password: 'pw' })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const logout = client.auth.logout()
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    answers.logout()
    await expect(logout).resolves.toBeUndefined()
    answers.token()
    await expect(signIn).rejects.toMatchObject({ superseded: true })
    expect(client.auth.loggedIn).toBe(false)
  })
})

// In a browser the client never writes the marker. The site's answer does, and its `Set-Cookie` headers are in
// `document.cookie` before the client reads the answer. So a route here changes the page's cookies, then answers.
describe('a session whose marker the site\'s answers write, as in a browser', () => {
  const TOKEN = 'POST /api/_druxt/auth/token'
  const WRITE = `PATCH ${ARTICLE}`
  const until = (ms: number) => `druxt.auth.session=${Date.now() + ms}`
  const change = { method: 'PATCH', body: article }

  /** A page whose access token has expired, and its client. Each route gets the page, to set its cookies, a turn after the request. */
  const open = (routes: Record<string, (page: { cookie: string }, call: Call) => Response | Promise<Response>>, cookie = until(-1000)) => {
    const page = { cookie }
    const { fetch, calls } = drupal(Object.fromEntries(Object.entries(routes).map(([route, answer]) => [route, async (call: Call) => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      return answer(page, call)
    }])))
    const client = new DruxtClient(BASE_URL, {
      fetch,
      auth: { clientId: 'druxt', session: true, tokenUrl: `${BASE_URL}/api/_druxt/auth/token`, storage: sessionMarkerStorage(() => page.cookie, { value: undefined }) },
    }) as DruxtClient & { auth: DruxtAuth }
    return { page, calls, client }
  }

  /** The token route's answer to a refresh, which moves the marker to the new token's expiry. */
  const refreshed = (page: { cookie: string }) => {
    page.cookie = until(300_000)
    return json({ token_type: 'Bearer', expires_in: 300 })
  }

  it('resolves a refresh, and reuses it within its grace', async () => {
    const { calls, client } = open({ [TOKEN]: refreshed })
    expect(client.auth.expired).toBe(true)
    expect(await client.auth.refresh()).toEqual({ token_type: 'Bearer', expires_in: 300 })
    expect([client.auth.loggedIn, client.auth.expired]).toEqual([true, false])
    expect(await client.auth.refresh()).toBeUndefined()
    expect(requested(calls)).toEqual([TOKEN])
  })

  it('sends a write the first time, once its expired session is refreshed', async () => {
    const { calls, client } = open({ [TOKEN]: refreshed, [WRITE]: () => json(article) })
    expect((await client.request(ARTICLE, change)).status).toBe(200)
    expect(requested(calls)).toEqual([TOKEN, WRITE])
  })

  it('makes a write again after a 401, once its session is refreshed', async () => {
    let writes = 0
    const { calls, client } = open({
      [TOKEN]: refreshed,
      [WRITE]: () => (++writes === 1 ? json({ errors: [{ title: 'Unauthorized' }] }, 401) : json(article)),
    }, until(60_000))
    expect((await client.request(ARTICLE, change)).status).toBe(200)
    expect(requested(calls)).toEqual([WRITE, TOKEN, WRITE])
  })

  it('rejects a refresh once another tab\'s sign-out has cleared the marker', async () => {
    const { page, client } = open({ [TOKEN]: (page) => {
      page.cookie = ''
      return json({ token_type: 'Bearer', expires_in: 300 })
    } })
    expect(isSuperseded(await client.auth.refresh().catch((error: unknown) => error))).toBe(true)
    expect([client.auth.loggedIn, page.cookie]).toEqual([false, ''])
  })

  it('sends no write as the account another tab signed in while the session was refreshed', async () => {
    const other = until(600_000)
    // The token route answers 409, and sets no cookie, for a refresh whose session ended while Drupal was asked.
    const { page, calls, client } = open({ [WRITE]: () => json(article), [TOKEN]: (page) => {
      page.cookie = other
      return json({ error: 'session_ended' }, 409)
    } })
    const error = await client.request(ARTICLE, change).catch((reason: unknown) => reason)
    expect(isSuperseded(error)).toBe(true)
    expect(requested(calls)).toEqual([TOKEN])
    expect([client.auth.loggedIn, page.cookie]).toEqual([true, other])
  })

  it('sends no write that waits as its refresh resolves, when another tab has signed in by then', async () => {
    const { page, calls, client } = open({ [TOKEN]: refreshed, [WRITE]: () => json(article) })
    const other = client.auth.refresh().then(() => { page.cookie = until(600_000) })
    const error = await client.request(ARTICLE, change).catch((reason: unknown) => reason)
    await other
    expect(isSuperseded(error)).toBe(true)
    expect(requested(calls)).toEqual([TOKEN])
  })

  it.each([
    ['signed in as someone else', (client: DruxtClient) => client.auth!.loginWithPassword({ username: 'b', password: 'b' }), true],
    ['signed out', (client: DruxtClient) => client.auth!.logout(), false],
  ] as const)('rejects a refresh when this tab has %s before its answer', async (_name, meanwhile, signedInAfter) => {
    let answer = () => {}
    const { page, calls, client } = open({
      [TOKEN]: (page, call) => {
        if (form(call).grant_type === 'refresh_token') return new Promise<Response>((resolve) => { answer = () => resolve(json({ error: 'session_ended' }, 409)) })
        page.cookie = until(600_000)
        return json({ token_type: 'Bearer', expires_in: 600 })
      },
      'POST /api/_druxt/auth/logout': (page) => {
        page.cookie = ''
        return new Response(null, { status: 204 })
      },
    })
    client.auth.options.logoutUrl = `${BASE_URL}/api/_druxt/auth/logout`
    const refresh = client.auth.refresh()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    await meanwhile(client)
    const cookie = page.cookie
    answer()
    await expect(refresh).rejects.toBeTruthy()
    expect([client.auth.loggedIn, page.cookie]).toEqual([signedInAfter, cookie])
  })

  it('rejects a refresh that answers 200 after this tab signed in as someone else', async () => {
    let answer = () => {}
    const { calls, client } = open({ [TOKEN]: (page, call) => {
      if (form(call).grant_type === 'refresh_token') return new Promise<Response>((resolve) => { answer = () => resolve(refreshed(page)) })
      page.cookie = until(600_000)
      return json({ token_type: 'Bearer', expires_in: 600 })
    } })
    const refresh = client.auth.refresh().catch((error: unknown) => error)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    await client.auth.loginWithPassword({ username: 'b', password: 'b' })
    answer()
    expect(isSuperseded(await refresh)).toBe(true)
  })
})

describe('two clients on one storage, as two tabs on the same cookies are', () => {
  const unauthorized = () => json({ errors: [{ title: 'Unauthorized' }] }, 401)

  /** One storage, and a client for each tab. */
  const tabs = (fetch: DruxtFetch) => {
    const values = new Map<string, string | number | undefined>()
    const storage: AuthStorage = { get: (key) => values.get(key), set: (key, value) => { values.set(key, value) }, remove: (key) => { values.delete(key) } }
    const client = () => new DruxtClient(BASE_URL, { fetch, auth: { clientId: 'druxt', storage } }) as DruxtClient & { auth: DruxtAuth }
    return { first: client(), second: client(), values }
  }

  /** User B signs in with a password, and each refresh answers for the refresh token it is given. */
  const tokens = (refuseRefresh = false) => (call: Call): Response => {
    const fields = form(call)
    if (fields.grant_type !== 'refresh_token') return json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })
    if (refuseRefresh) return json({ error: 'invalid_grant' }, 400)
    return json({ access_token: `${fields.refresh_token}-access`, refresh_token: `${fields.refresh_token}-next`, expires_in: 300 })
  }

  /** Drupal holds the first request to a path until `answer()`, then answers each later one with `then`. */
  const held = (then: () => Response) => {
    let answer = () => {}
    let count = 0
    return {
      handler: () => (++count === 1 ? new Promise<Response>((resolve) => { answer = () => resolve(unauthorized()) }) : then()),
      answer: () => answer(),
      count: () => count,
    }
  }

  const sentAs = (calls: Call[], path: string) => calls.filter((call) => call.url.endsWith(path)).map((call) => call.headers.Authorization)

  it('neither refreshes nor retries a write as the session the other client signed in after it was sent', async () => {
    const post = held(() => json(article, 201))
    const { fetch, calls } = drupal({ 'POST /oauth/token': tokens(), 'POST /jsonapi/node/article': post.handler })
    const { first, second } = tabs(fetch)
    first.auth.setTokens({ access_token: 'access-a', refresh_token: 'refresh-a', expires_in: 300 }, 'druxt')
    const epoch = first.auth.epoch
    const write = first.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } }).then((response) => response.status, (error: { response?: { status?: number } }) => error.response?.status)
    await vi.waitFor(() => expect(post.count()).toBe(1))
    // The first tab's client sees the storage change, and not its own epoch.
    await second.auth.loginWithPassword({ username: 'b', password: 'b' })
    expect(first.auth.epoch).toBe(epoch)
    post.answer()
    expect({ status: await write, requests: requested(calls), sentAs: sentAs(calls, '/jsonapi/node/article') }).toEqual({
      status: 401,
      requests: ['POST /jsonapi/node/article', 'POST /oauth/token'],
      sentAs: ['Bearer access-a'],
    })
    expect([first.auth.accessToken, first.auth.refreshToken]).toEqual(['access-b', 'refresh-b'])
  })

  it('keeps the session the other client signed in, and spends none of its refresh token, on a 401 to a write sent before', async () => {
    const post = held(() => json(article, 201))
    const { fetch, calls } = drupal({ 'POST /oauth/token': tokens(true), 'POST /jsonapi/node/article': post.handler })
    const { first, second } = tabs(fetch)
    first.auth.setTokens({ access_token: 'access-a', refresh_token: 'refresh-a', expires_in: 300 }, 'druxt')
    const write = first.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } }).catch(() => undefined)
    await vi.waitFor(() => expect(post.count()).toBe(1))
    await second.auth.loginWithPassword({ username: 'b', password: 'b' })
    post.answer()
    await write
    expect({ held: [second.auth.accessToken, second.auth.refreshToken], refreshes: calls.filter((call) => call.url.endsWith('/oauth/token')).map((call) => form(call).refresh_token).filter(Boolean) })
      .toEqual({ held: ['access-b', 'refresh-b'], refreshes: [] })
  })

  it('does not send a write that waited on its refresh as the session the other client signed in meanwhile', async () => {
    let issue = () => {}
    const { fetch, calls } = drupal({
      'POST /oauth/token': (call) => (form(call).grant_type === 'refresh_token'
        ? new Promise<Response>((resolve) => { issue = () => resolve(json({ access_token: 'access-a2', refresh_token: 'refresh-a2', expires_in: 300 })) })
        : json({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 300 })),
      'POST /jsonapi/node/article': () => json(article, 201),
    })
    const { first, second, values } = tabs(fetch)
    first.auth.setTokens({ access_token: 'access-a', refresh_token: 'refresh-a', expires_in: 300 }, 'druxt')
    values.set(AUTH_STORAGE_KEYS.expiresAt, String(Date.now() - 1000))
    const write = first.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } }).then((response) => response.status, (error: unknown) => (isSuperseded(error) ? 'superseded' : error))
    await vi.waitFor(() => expect(requested(calls)).toContain('POST /oauth/token'))
    await second.auth.loginWithPassword({ username: 'b', password: 'b' })
    issue()
    expect({ outcome: await write, sentAs: sentAs(calls, '/jsonapi/node/article') }).toEqual({ outcome: 'superseded', sentAs: [] })
  })

  // The storage alone cannot tell the other tab's refresh of the same session from another account's sign-in. A write
  // is not made again as a session this client did not store, and its caller sends it again.
  it('keeps the 401 of a write sent before the other client refreshed the same session', async () => {
    const post = held(() => json(article, 201))
    const { fetch, calls } = drupal({ 'POST /oauth/token': tokens(), 'POST /jsonapi/node/article': post.handler })
    const { first, second } = tabs(fetch)
    first.auth.setTokens({ access_token: 'access-a', refresh_token: 'refresh-a', expires_in: 300 }, 'druxt')
    const write = first.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } }).then((response) => response.status, (error: { response?: { status?: number } }) => error.response?.status)
    await vi.waitFor(() => expect(post.count()).toBe(1))
    await second.auth.refresh()
    post.answer()
    expect({ status: await write, sentAs: sentAs(calls, '/jsonapi/node/article') }).toEqual({ status: 401, sentAs: ['Bearer access-a'] })
  })

  it('sends a read again once, with what the storage holds, after the other client refreshed the same session', async () => {
    const get = held(() => json(article))
    const { fetch, calls } = drupal({ 'POST /oauth/token': tokens(), [`GET ${ARTICLE}`]: get.handler })
    const { first, second } = tabs(fetch)
    first.auth.setTokens({ access_token: 'access-a', refresh_token: 'refresh-a', expires_in: 300 }, 'druxt')
    const read = first.request(ARTICLE)
    await vi.waitFor(() => expect(get.count()).toBe(1))
    await second.auth.refresh()
    get.answer()
    expect((await read).status).toBe(200)
    expect({ sentAs: sentAs(calls, ARTICLE), refreshes: calls.filter((call) => call.url.endsWith('/oauth/token')).map((call) => form(call).refresh_token) })
      .toEqual({ sentAs: ['Bearer access-a', 'Bearer refresh-a-access'], refreshes: ['refresh-a'] })
  })

  it('still refreshes for and retries a write after this client\'s own refresh, which another request started', async () => {
    const post = held(() => json(article, 201))
    const { fetch, calls } = drupal({ 'POST /oauth/token': tokens(), 'POST /jsonapi/node/article': post.handler })
    const { first } = tabs(fetch)
    first.auth.setTokens({ access_token: 'access-a', refresh_token: 'refresh-a', expires_in: 300 }, 'druxt')
    const write = first.request('/jsonapi/node/article', { method: 'POST', body: { data: { type: 'node--article' } } })
    await vi.waitFor(() => expect(post.count()).toBe(1))
    await first.auth.refresh()
    post.answer()
    expect((await write).status).toBe(201)
    expect(sentAs(calls, '/jsonapi/node/article')).toEqual(['Bearer access-a', 'Bearer refresh-a-access'])
  })
})
