import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_STORAGE_KEYS, DruxtClient, clearHttpCache, dumpHttpCache, forgetHttpCache } from '../../packages/client/src'
import type { DruxtFetch } from '../../packages/client/src'
import { BASE_URL, json } from './fake-drupal'

// The content cache: with `cache.content`, a server response to a request without credentials is kept for as long as
// its Cache-Control allows, and the next server request for the same URL is answered from it. 0.25.0's rules.

const PUBLIC = { 'cache-control': 'public, max-age=300' }
const uuid = '4eb8bcc1-3b2e-4663-89cd-b8ca6d4d0cc9'
const page = `/jsonapi/node/page/${uuid}`

// Requests that reached Drupal, by URL path.
let sent: string[] = []
const fetches = (url = page) => sent.filter((s) => s === url).length

/** A Drupal answering every URL, with the headers and status given, and `pad` characters more in each document. */
const drupal = ({ headers = PUBLIC, status = 200, pad = 0 }: { headers?: Record<string, string>, status?: number, pad?: number } = {}): DruxtFetch => async (input) => {
  const url = new URL(String(input))
  sent.push(url.pathname)
  const data = url.pathname.endsWith('/jsonapi')
    ? { links: { 'node--page': { href: `${BASE_URL}/jsonapi/node/page` } } }
    : { data: { id: uuid, type: 'node--page', attributes: { title: 'Fresh', sent: sent.length, ...(pad ? { body: 'x'.repeat(pad) } : {}) } } }
  return json(data, status, headers)
}

const client = (fetch: DruxtFetch = drupal(), cache: Record<string, unknown> | false = { content: true }, options: Record<string, unknown> = {}) => new DruxtClient(BASE_URL, { fetch, cache: cache as never, ...options })

describe('the content cache', () => {
  beforeEach(() => {
    clearHttpCache()
    sent = []
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('is off unless cache.content is set', async () => {
    await client(drupal(), {}).get(page)
    await client(drupal(), {}).get(page)
    expect(fetches()).toBe(2)
    await client().get(page)
    await client().get(page)
    expect(fetches()).toBe(3)
  })

  it('is never used in a browser', async () => {
    vi.stubGlobal('window', {})
    await client().get(page)
    await client().get(page)
    expect(fetches()).toBe(2)
  })

  it('answers a second server request without Drupal, per backend', async () => {
    const first = await client().get(page)
    const second = await client().get(page)
    expect(fetches()).toBe(1)
    expect(second.status).toBe(200)
    expect(second.data).toStrictEqual(first.data)
    expect(second.headers.get('cache-control')).toBe('public, max-age=300')
    await new DruxtClient('https://other.example', { fetch: drupal(), cache: { content: true } }).get(page)
    expect(fetches()).toBe(2)
  })

  it('gives each caller its own copy, so no request can change what the next one reads', async () => {
    const first = await client().get<{ data: { attributes: { title: string } } }>(page)
    first.data.data.attributes.title = 'Changed by the first request'
    const second = await client().get<{ data: { attributes: { title: string } } }>(page)
    expect(second.data.data.attributes.title).toBe('Fresh')
  })

  it('reports what is left of a stored document\'s lifetime', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    await client().get(page)
    now.mockReturnValue(1000 + 100 * 1000)
    const reader = client()
    const { data } = await reader.get(page)
    expect(fetches()).toBe(1)
    expect(reader.cacheLifetime(data)).toBe(200)
    // Anything that is no document this client read has none.
    expect([{}, null, undefined, 'text'].map((other) => reader.cacheLifetime(other))).toEqual([0, 0, 0, 0])
    // Past Drupal's max-age the entry is gone.
    now.mockReturnValue(1000 + 301 * 1000)
    await client().get(page)
    expect(fetches()).toBe(2)
  })

  it('reports a fresh document\'s whole lifetime, and 0 for one Drupal sent with no Cache-Control', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const reader = client()
    expect(reader.cacheLifetime((await reader.get(page)).data)).toBe(300)
    const uncached = client(drupal({ headers: {} }))
    expect(uncached.cacheLifetime((await uncached.get(page, { bypassCache: true })).data)).toBe(0)
  })

  it('reports the time a stored document is kept for, when cache.ttl is less than Drupal\'s max-age', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const short = client(drupal(), { content: true, ttl: 60 })
    const { data } = await short.get(page)
    expect(short.cacheLifetime(data)).toBe(60)
    now.mockReturnValue(1000 + 20 * 1000)
    expect(short.cacheLifetime((await short.get(page)).data)).toBe(40)
    expect(fetches()).toBe(1)
    // A client that keeps nothing still reads Drupal's own headers.
    const plain = client(drupal(), false)
    expect(plain.cacheLifetime((await plain.get(page)).data)).toBe(300)
  })

  // The server cache is a shared cache: `s-maxage` is its limit, and the time a cache in front of Drupal held the
  // response, the `Age` header, has already gone by.
  it('keeps a response for its s-maxage before its max-age, less the Age it came with', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const aged = () => client(drupal({ headers: { 'cache-control': 'public, max-age=300, s-maxage=60', 'age': '50' } }))
    await aged().get(page)
    // Ten of the sixty seconds are left.
    now.mockReturnValue(1000 + 9 * 1000)
    await aged().get(page)
    expect(fetches()).toBe(1)
    now.mockReturnValue(1000 + 11 * 1000)
    await aged().get(page)
    expect(fetches()).toBe(2)
  })

  it('never keeps a response past Drupal\'s max-age, however long cache.ttl is', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const long = { content: true, ttl: 3600 }
    const { data } = await client(drupal(), long).get(page)
    expect(client(drupal(), long).cacheLifetime(data)).toBe(300)
    now.mockReturnValue(1000 + 299 * 1000)
    await client(drupal(), long).get(page)
    expect(fetches()).toBe(1)
    now.mockReturnValue(1000 + 301 * 1000)
    await client(drupal(), long).get(page)
    expect(fetches()).toBe(2)
  })

  it.each(['must-revalidate, no-cache, private', 'private, max-age=300', 'no-store', 'public, max-age=0', undefined])('does not keep a response with the Cache-Control %j', async (header) => {
    const answer = () => drupal({ headers: header ? { 'cache-control': header } : {} })
    await client(answer()).get(page)
    await client(answer()).get(page)
    expect(fetches()).toBe(2)
  })

  it('keeps nothing with a cache.ttl of 0, the index included', async () => {
    const off = { content: true, ttl: 0 }
    await client(drupal(), off).getResource('node--page', uuid)
    await client(drupal(), off).getResource('node--page', uuid)
    expect(fetches()).toBe(2)
    expect(fetches('/jsonapi')).toBe(2)
    // Nothing was kept for a client with the cache on to read either.
    await client().getResource('node--page', uuid)
    expect(fetches()).toBe(3)
    expect(fetches('/jsonapi')).toBe(3)
  })

  it('keeps a credentialed client out: a token, a session cookie, Druxt\'s own token cookie, or credentials on the request', async () => {
    await client(drupal(), { content: true }, { headers: { Authorization: 'Bearer token' } }).get(page)
    await client(drupal(), { content: true }, { headers: { cookie: 'SESS0123456789abcdef0123456789abcdef=abc' } }).get(page)
    await client(drupal(), { content: true }, { headers: { cookie: 'druxt.auth.access_token=abc' } }).get(page)
    await client().get(page, { headers: { Authorization: 'Bearer token' } })
    expect(fetches()).toBe(4)
    // None of those were stored, so an anonymous request goes to Drupal and is stored.
    await client().get(page)
    await client().get(page)
    expect(fetches()).toBe(5)
    // A request with its own credentials is never answered from the cache either.
    await client().get(page, { headers: { Authorization: 'Bearer token' } })
    expect(fetches()).toBe(6)
  })

  it('withholds the cache from a signed-in session-mode client', async () => {
    // Built on the server, as nothing stops a site doing: its requests carry the session a proxy adds.
    const session = () => client(drupal(), { content: true }, { auth: { clientId: 'druxt', session: true } })
    await client().get(page)
    // Signed out, it reads what an anonymous client stored.
    await session().get(page)
    expect(fetches()).toBe(1)
    const signedIn = session()
    signedIn.auth!.setTokens({ access_token: 'held by the site', expires_in: 300 })
    // It neither reads the stored answer nor stores its own.
    await signedIn.get(page, { bypassCache: true })
    await signedIn.get(page)
    expect(fetches()).toBe(3)
    expect((await client().get<{ data: { attributes: { sent: number } } }>(page)).data.data.attributes.sent).toBe(1)
  })

  // 0.25.2 (#1018) and 0.26.0 (#1064) kept a token that an interceptor added out of the cache. 2.x has no
  // interceptors: the client adds the token it holds, and a client that holds one is kept out the same way.
  it('withholds the cache from a signed-in token-mode client', async () => {
    const token = () => client(drupal(), { content: true }, { auth: { clientId: 'druxt' } })
    await client().get(page)
    // Signed out, it reads what an anonymous client stored.
    await token().get(page)
    expect(fetches()).toBe(1)
    const signedIn = token()
    signedIn.auth!.setTokens({ access_token: 'the visitor\'s token', expires_in: 300 })
    // It neither reads the stored answer nor stores its own.
    await signedIn.get(page)
    await signedIn.get(page)
    expect(fetches()).toBe(3)
    expect((await client().get<{ data: { attributes: { sent: number } } }>(page)).data.data.attributes.sent).toBe(1)
  })

  it('keeps Druxt\'s token cookie out under a custom session cookie pattern', async () => {
    const custom = { content: true, sessionCookie: 'site_session_[a-f0-9]+' }
    await client(drupal(), custom, { headers: { cookie: 'druxt.auth.access_token=abc' } }).get(page)
    await client(drupal(), custom).get(page, { headers: { cookie: 'druxt.auth.access_token=abc' } })
    expect(fetches()).toBe(2)
    // Neither was stored, so an anonymous request goes to Drupal.
    await client(drupal(), custom).get(page)
    expect(fetches()).toBe(3)
  })

  it('never reads or stores for a request whose options could change the response', async () => {
    await client().get(page)
    await client().get(page, { headers: { 'Accept-Language': 'es' } })
    await client().get(page, { method: 'GET', body: undefined })
    expect(fetches()).toBe(3)
    // Options that cannot change the response still use the entry.
    await client().get(page, { validateStatus: () => true })
    expect(fetches()).toBe(3)
    // A status check that refuses a 200 never gets the stored one.
    await client().get(page, { validateStatus: (status) => status !== 200 }).catch(() => {})
    expect(fetches()).toBe(4)
  })

  // 1.x handed `params` to Axios, which wrote them into the URL the cache keeps an answer under.
  it('keeps one answer for each URL a request\'s params make, and a bypass refreshes it', async () => {
    const asked: string[] = []
    const answer = drupal()
    const fetch: DruxtFetch = (input, init) => {
      const url = new URL(String(input))
      asked.push(`${url.pathname}${url.search}`)
      return answer(input, init)
    }
    for (const params of [{ include: 'uid' }, { include: 'uid' }, { include: 'field_image' }, undefined]) await client(fetch).get(page, params && { params })
    expect(asked).toEqual([`${page}?include=uid`, `${page}?include=field_image`, page])
    const fresh = await client(fetch).get<{ data: { attributes: { sent: number } } }>(page, { params: { include: 'uid' }, bypassCache: true })
    expect(asked).toHaveLength(4)
    const read = await client(fetch).get<{ data: { attributes: { sent: number } } }>(page, { params: { include: 'uid' } })
    expect(asked).toHaveLength(4)
    expect(read.data.data.attributes.sent).toBe(fresh.data.data.attributes.sent)
  })

  // 1.x kept a request with Axios's `auth` or a binary `responseType` out of the cache. The client reads neither
  // option, and such a request still goes to Drupal every time.
  it('never reads or stores for a request with an option the client does not read', async () => {
    const logger = { info: vi.fn(), warn: vi.fn() }
    await client().get(page)
    for (const options of [{ auth: { username: 'editor', password: 'secret' } }, { responseType: 'arraybuffer' }]) {
      await client(drupal(), { content: true }, { logger }).get(page, options as never)
      await client(drupal(), { content: true }, { logger }).get(page, options as never)
    }
    expect(fetches()).toBe(5)
    expect(logger.warn).toHaveBeenCalledTimes(2)
  })

  it('keeps a client\'s entries apart from a client with other headers', async () => {
    // A Drupal that answers in the language the request asks for, with no Vary to say so.
    const localized: DruxtFetch = async (input, init = {}) => {
      sent.push(new URL(String(input)).pathname)
      const lang = (init.headers as Record<string, string>)['Accept-Language'] || 'en'
      return json({ data: { id: uuid, type: 'node--page', attributes: { lang } } }, 200, PUBLIC)
    }
    const spanish = client(localized)
    spanish.addHeaders({ 'Accept-Language': 'es' })
    await spanish.get(page)
    const plain = await client(localized).get(page)
    expect(fetches()).toBe(2)
    expect(plain.data).toMatchObject({ data: { attributes: { lang: 'en' } } })
    const again = client(localized, { content: true }, { headers: { 'Accept-Language': 'es' } })
    expect((await again.get(page)).data).toMatchObject({ data: { attributes: { lang: 'es' } } })
    expect(fetches()).toBe(2)
  })

  // Drupal varies by Cookie. A request the cache reads has no session, and no other cookie changes Drupal's answer.
  it('shares an answer between clients whose Cookie headers hold no session, as 1.x did', async () => {
    const varied = () => drupal({ headers: { ...PUBLIC, vary: 'Cookie, X-Consumer-ID' } })
    const visitor = (cookie?: string, cache: Record<string, unknown> = { content: true }) => client(varied(), cache, cookie ? { headers: { Cookie: cookie } } : {})
    await visitor('_ga=1').get(page)
    await visitor('_ga=2').get(page)
    await visitor().get(page)
    expect(fetches()).toBe(1)
    // A session keeps a client out, with or without other cookies beside it.
    await visitor('_ga=3; SESSabc123=x').get(page)
    await visitor('SSESSabc123=x').get(page)
    expect(fetches()).toBe(3)
    // Under a proxy's own name for the session cookie, Drupal's name is one more cookie that parts nothing.
    const renamed = { content: true, sessionCookie: 'site_session' }
    await visitor('SESSabc123=x', renamed).get(page)
    expect(fetches()).toBe(3)
    await visitor('site_session=x', renamed).get(page)
    expect(fetches()).toBe(4)
  })

  it('keeps an answer for each Cookie header a client sends when cache.vary names Cookie', async () => {
    const cookies = { content: true, vary: ['Cookie'] }
    for (const language of ['en', 'es', 'en']) await client(drupal(), cookies, { headers: { cookie: `language=${language}` } }).get(page)
    expect(fetches()).toBe(2)
  })

  it('keeps a response under the headers it was sent with, whatever the client\'s headers become meanwhile', async () => {
    let answer = () => {}
    const fetch: DruxtFetch = async (input, init) => {
      sent.push(new URL(String(input)).pathname)
      const lang = (init?.headers as Record<string, string>)['Accept-Language']
      const response = json({ data: { id: uuid, type: 'node--page', attributes: { lang } } }, 200, PUBLIC)
      if (sent.length === 1) await new Promise<void>((resolve) => { answer = resolve })
      return response
    }
    const shared = client(fetch, { content: true }, { headers: { 'Accept-Language': 'en' } })
    const read = shared.get(page)
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    shared.addHeaders({ 'Accept-Language': 'es' })
    answer()
    await read
    // The cache reads the request as it was sent. So the answer is English's, and Spanish asks Drupal.
    const spanish = await client(fetch, { content: true }, { headers: { 'Accept-Language': 'es' } }).get<{ data: { attributes: { lang: string } } }>(page)
    expect(spanish.data.data.attributes.lang).toBe('es')
    const english = await client(fetch, { content: true }, { headers: { 'Accept-Language': 'en' } }).get<{ data: { attributes: { lang: string } } }>(page)
    expect(english.data.data.attributes.lang).toBe('en')
    expect(fetches()).toBe(2)
  })

  // A read can wait on a refresh before it is sent. A header added meanwhile goes out with it, and parts its answer.
  it('keeps a response under a header the client gained while the read waited to be sent', async () => {
    let refuse = () => {}
    const fetch: DruxtFetch = async (input, init) => {
      const url = new URL(String(input))
      sent.push(url.pathname)
      if (url.pathname === '/oauth/token') {
        await new Promise<void>((resolve) => { refuse = resolve })
        return json({ error: 'invalid_grant' }, 400)
      }
      const lang = (init?.headers as Record<string, string>)['Accept-Language'] || 'en'
      return json({ data: { id: uuid, type: 'node--page', attributes: { lang } } }, 200, PUBLIC)
    }
    const shared = client(fetch, { content: true }, { auth: { clientId: 'druxt' } })
    shared.auth!.setTokens({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 })
    shared.auth!.storage.set(AUTH_STORAGE_KEYS.expiresAt, String(Date.now() - 1000))
    const read = shared.get<{ data: { attributes: { lang: string } } }>(page)
    await vi.waitFor(() => expect(fetches('/oauth/token')).toBe(1))
    shared.addHeaders({ 'Accept-Language': 'es' })
    refuse()
    // Drupal refused the refresh, so the read went out as the anonymous visitor, in Spanish.
    expect((await read).data.data.attributes.lang).toBe('es')
    // A client with no such header asks Drupal, and is never given the Spanish answer.
    const plain = await client(fetch).get<{ data: { attributes: { lang: string } } }>(page)
    expect(plain.data.data.attributes.lang).toBe('en')
    expect(fetches()).toBe(2)
  })

  it('shares entries between clients with the same headers in any case', async () => {
    await client(drupal(), { content: true }, { headers: { 'Accept-Language': 'es', 'X-Site': 'a' } }).get(page)
    await client(drupal(), { content: true }, { headers: { 'x-site': 'a', 'accept-language': 'es' } }).get(page)
    expect(fetches()).toBe(1)
  })

  it('holds maxSize at most in each cache area, however many header sets and consumer ids clients send', async () => {
    // Room for a few answers: each counts its document, its URL, its headers and about a kilobyte for its record.
    const maxSize = 20_000
    // The bytes each area holds.
    const stored = () => Object.values(dumpHttpCache()).map((urls) => Object.values(urls).flat().reduce((sum, size) => sum + size, 0))
    for (let i = 0; i < 200; i++) {
      const headers = i % 2 ? { 'Accept-Language': `l${i}` } : { 'X-Consumer-ID': `c${i}` }
      await client(drupal({ pad: 300 }), { content: true, maxSize }, { headers }).get(`/jsonapi/node/page/${i % 7}`)
      for (const bytes of stored()) expect(bytes).toBeLessThanOrEqual(maxSize)
    }
    // The most recent header set still reads what it stored, and the first one's entries are gone.
    const before = sent.length
    await client(drupal({ pad: 300 }), { content: true, maxSize }, { headers: { 'Accept-Language': 'l199' } }).get(`/jsonapi/node/page/${199 % 7}`)
    expect(sent.length).toBe(before)
    await client(drupal({ pad: 300 }), { content: true, maxSize }, { headers: { 'X-Consumer-ID': 'c0' } }).get('/jsonapi/node/page/0')
    expect(sent.length).toBeGreaterThan(before)
  })

  it('stores only a 200', async () => {
    const options = { validateStatus: (status: number) => status < 500 }
    await client(drupal({ status: 404 })).get(page, options)
    await client(drupal({ status: 404 })).get(page, options)
    expect(fetches()).toBe(2)
  })

  it('a response Drupal will not let a shared cache keep replaces nothing and is not kept', async () => {
    await client().get(page)
    await client(drupal({ headers: { 'cache-control': 'max-age=0, no-cache, must-revalidate' } })).get(page, { bypassCache: true })
    await client().get(page)
    expect(fetches()).toBe(3)
  })

  it('drops the entry when a bypass is answered with a 404', async () => {
    await client().get(page)
    await expect(client(drupal({ status: 404 })).get(page, { bypassCache: true })).rejects.toMatchObject({ response: { status: 404 } })
    await client().get(page)
    expect(fetches()).toBe(3)
  })

  it('drops the entry when a bypass is answered with anything but a 200 its caller accepts', async () => {
    await client().get(page)
    const answered = await client(drupal({ status: 403 })).get(page, { bypassCache: true, validateStatus: () => true })
    expect(answered.status).toBe(403)
    await client().get(page)
    expect(fetches()).toBe(3)
  })

  it('keeps the entry when a bypass never reaches Drupal', async () => {
    await client().get(page)
    const down: DruxtFetch = async () => { throw new TypeError('fetch failed') }
    await expect(client(down).get(page, { bypassCache: true })).rejects.toThrow('fetch failed')
    await client().get(page)
    expect(fetches()).toBe(1)
  })

  it('a bypass goes to Drupal and stores the fresh document', async () => {
    await client().get(page)
    const fresh = await client().get<{ data: { attributes: { sent: number } } }>(page, { bypassCache: true })
    expect(fetches()).toBe(2)
    expect(fresh.data.data.attributes.sent).toBe(2)
    const read = await client().get<{ data: { attributes: { sent: number } } }>(page)
    expect(fetches()).toBe(2)
    expect(read.data.data.attributes.sent).toBe(2)
  })

  it('an older request that resolves after a bypass does not replace its fresher document', async () => {
    // An ordinary request and a bypass in flight at once, answered in the opposite order to the one they started in.
    const pending: Array<() => void> = []
    const deferred = (): DruxtFetch => {
      const answer = drupal()
      return (...args) => new Promise((resolve) => pending.push(() => resolve(answer(...args))))
    }
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const ordinary = client(deferred()).get<{ data: { attributes: { sent: number } } }>(page)
    const bypass = client(deferred()).get<{ data: { attributes: { sent: number } } }>(page, { bypassCache: true })
    // Both requests have reached the transport. The cache loads its libraries first, which can take longer than a tick.
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    pending[1]!()
    expect((await bypass).data.data.attributes.sent).toBe(1)
    pending[0]!()
    expect((await ordinary).data.data.attributes.sent).toBe(2)
    // The bypass started later, so its answer stays.
    expect((await client().get<{ data: { attributes: { sent: number } } }>(page)).data.data.attributes.sent).toBe(1)
  })

  it('an older request that resolves after a bypass answered with a 404 stores nothing', async () => {
    // As above, but the later bypass's answer removes the entry, and the older request's 200 comes after it.
    const pending: Array<() => void> = []
    const deferred = (status: number): DruxtFetch => {
      const answer = drupal({ status })
      return (...args) => new Promise((resolve) => pending.push(() => resolve(answer(...args))))
    }
    const ordinary = client(deferred(200)).get(page)
    const bypass = client(deferred(404)).get(page, { bypassCache: true })
    // Both requests have reached the transport. The cache loads its libraries first, which can take longer than a tick.
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    pending[1]!()
    await expect(bypass).rejects.toMatchObject({ response: { status: 404 } })
    pending[0]!()
    expect((await ordinary).status).toBe(200)
    // The 404 started later, so the older 200 is not kept: the next read goes to Drupal.
    await client(drupal({ status: 404 })).get(page).catch(() => {})
    expect(fetches()).toBe(3)
  })

  it('does not store an answer to a read that was in flight when its entry was forgotten', async () => {
    let answer = () => {}
    let version = 'old'
    const fetch: DruxtFetch = async (input) => {
      sent.push(new URL(String(input)).pathname)
      const body = { data: { id: uuid, type: 'node--page', attributes: { version } } }
      if (sent.length > 1) return json(body, 200, PUBLIC)
      return new Promise<Response>((resolve) => { answer = () => resolve(json(body, 200, PUBLIC)) })
    }
    const inflight = client(fetch).get(page)
    await vi.waitFor(() => expect(fetches()).toBe(1))
    // An editor's save lands, and the proxy forgets the resource, while the read is answered.
    forgetHttpCache('content', (key) => key.includes(page))
    answer()
    await inflight
    version = 'new'
    expect((await client(fetch).get(page)).data).toMatchObject({ data: { attributes: { version: 'new' } } })
    expect(fetches()).toBe(2)
  })

  it('a document fetched before a clear is not stored after it', async () => {
    const answer = drupal()
    const fetch: DruxtFetch = async (...args) => {
      const response = await answer(...args)
      clearHttpCache()
      return response
    }
    await client(fetch).get(page)
    await client().get(page)
    expect(fetches()).toBe(2)
  })

  it('clearCache() empties it', async () => {
    const first = client()
    await first.get(page)
    first.clearCache()
    await client().get(page)
    expect(fetches()).toBe(2)
  })

  it('keeps 50 MB of documents when cache.maxSize is not set', async () => {
    // About 1 MB each, and each read twice, so it is kept with the answers that have been read. Those have nine
    // tenths of the 50 MB, so the 51st pushes out the least recently used.
    const big = () => drupal({ pad: 1024 * 1024 - 2000 })
    const urls = Array.from({ length: 51 }, (_, i) => `/jsonapi/node/page/${i}`)
    for (const url of urls) {
      await client(big()).get(url)
      await client(big()).get(url)
    }
    await client(big()).get(urls[50]!)
    expect(fetches(urls[50])).toBe(1)
    await client(big()).get(urls[0]!)
    expect(fetches(urls[0])).toBe(2)
  }, 30_000)

  it('cache.maxSize bounds what is kept, by the size of the stored documents', async () => {
    // One small answer counts about 1,300 bytes: its document, its URL, its headers and a kilobyte for its record.
    // An answer nobody has read yet has a tenth of the limit, so one fits there and two do not.
    const bounded = { content: true, maxSize: 15_000 }
    await client(drupal(), bounded).get('/jsonapi/node/page/a')
    await client(drupal(), bounded).get('/jsonapi/node/page/b')
    await client(drupal(), bounded).get('/jsonapi/node/page/a')
    expect(fetches('/jsonapi/node/page/a')).toBe(2)
    // A document larger than the whole limit is never kept.
    await client(drupal({ pad: 20_000 }), bounded).get('/jsonapi/node/page/big')
    await client(drupal({ pad: 20_000 }), bounded).get('/jsonapi/node/page/big')
    expect(fetches('/jsonapi/node/page/big')).toBe(2)
  })

  it('getResource() and getCollection() read it, and pass a bypass through', async () => {
    await client().getResource('node--page', uuid)
    await client().getResource('node--page', uuid)
    expect(fetches()).toBe(1)
    await client().getResource('node--page', uuid, undefined, undefined, { bypassCache: true })
    expect(fetches()).toBe(2)
    const collection = '/jsonapi/node/page'
    await client().getCollection('node--page')
    await client().getCollection('node--page')
    expect(fetches(collection)).toBe(1)
    await client().getCollection('node--page', undefined, undefined, { bypassCache: true })
    expect(fetches(collection)).toBe(2)
    await client().getCollectionAll('node--page')
    expect(fetches(collection)).toBe(2)
    await client().getCollectionAll('node--page', undefined, undefined, { bypassCache: true })
    expect(fetches(collection)).toBe(3)
  })

  it('getRelated() reads it, and passes a bypass through, so a relationship read after a save is fresh', async () => {
    const related = `${page}/uid`
    await client().getRelated('node--page', uuid, 'uid')
    await client().getRelated('node--page', uuid, 'uid')
    expect(fetches(related)).toBe(1)
    await client().getRelated('node--page', uuid, 'uid', undefined, undefined, { bypassCache: true })
    expect(fetches(related)).toBe(2)
    // The bypass stored the fresh document for the next read.
    await client().getRelated('node--page', uuid, 'uid')
    expect(fetches(related)).toBe(2)
  })
})
