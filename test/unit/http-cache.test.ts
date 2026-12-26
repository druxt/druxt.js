// The cache core on its own, with a function in place of the HTTP client. The client's own suite covers it under
// `fetch`.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_VARIANTS, byteSize, cachedRequest, clearHttpCache, derive, dumpHttpCache, forgetHttpCache, hasCredentials, httpCacheGeneration, httpCacheRuntime, lifetimeOf } from '../../packages/client/src/httpCache'
import type { HttpCacheEntry, HttpCacheHeaders, HttpCacheRequest, HttpCacheResponse } from '../../packages/client/src/httpCache'

const options = { maxSize: 1024 * 1024 }
const request = (headers: HttpCacheHeaders = {}, url = 'https://drupal.test/jsonapi/node/1'): HttpCacheRequest => ({ method: 'GET', url, headers })
// A sender that counts its calls, and answers with what the test gives it.
const sender = (answer: Record<string, unknown> = {}) => {
  const send = vi.fn(async () => ({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '{"n":1}', ...answer }) as HttpCacheResponse)
  return send
}

// What the content area holds, and the sizes of the answers kept for one URL.
const content = (): Record<string, number[]> => dumpHttpCache().content || {}
const kept = (url = 'https://drupal.test/jsonapi/node/1'): number[] => content()[url] || []

describe('cachedRequest', () => {
  beforeEach(() => clearHttpCache())

  it('answers the second request from the first response', async () => {
    const send = sender()
    const first = await cachedRequest(options, request(), send)
    const second = await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
    expect(second.body).toBe(first.body)
    expect(second.status).toBe(200)
    expect(second.headers['cache-control']).toBe('public, max-age=300')
    expect(second.entry).toBe(first.entry)
    expect(lifetimeOf(second)).toBeGreaterThanOrEqual(299)
  })

  it('each area is its own store', async () => {
    const send = sender()
    await cachedRequest({ ...options, area: 'index' }, request(), send)
    await cachedRequest({ ...options, area: 'menu' }, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(3)
    expect(Object.keys(dumpHttpCache())).toEqual(['index', 'menu', 'content'])
    expect(Object.keys(content())).toEqual(['https://drupal.test/jsonapi/node/1'])
  })

  it('sends anything but a GET, and keeps nothing of it', async () => {
    const send = sender()
    await cachedRequest(options, { ...request(), method: 'POST' }, send)
    await cachedRequest(options, { ...request(), method: 'HEAD' }, send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(dumpHttpCache()).toEqual({})
  })

  it('never used in a browser', async () => {
    const { isServer } = httpCacheRuntime
    httpCacheRuntime.isServer = () => false
    const send = sender()
    try {
      await cachedRequest(options, request(), send)
      await cachedRequest(options, request(), send)
    } finally {
      httpCacheRuntime.isServer = isServer
    }
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['a status other than 200', { status: 404 }],
    ['a body that is not text', { body: Buffer.from('{}') }],
    ['a response that sets a cookie', { headers: { 'Cache-Control': 'public, max-age=300', 'Set-Cookie': 'a=1' } }],
    ['no Cache-Control', { headers: {} }],
    ['no headers', { headers: undefined }],
    ['no response', null],
  ])('does not keep %s', async (_, answer) => {
    const send = answer === null ? vi.fn(async () => undefined as unknown as HttpCacheResponse) : sender(answer as Record<string, unknown>)
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a bypass sends the request and replaces what is kept', async () => {
    await cachedRequest(options, request(), sender({ body: '"old"' }))
    const fresh = await cachedRequest(options, request(), sender({ body: '"new"' }), { bypass: true })
    expect(fresh.body).toBe('"new"')
    expect((await cachedRequest(options, request(), sender())).body).toBe('"new"')
    expect(kept()).toHaveLength(1)
  })

  it('an older request that resolves after a bypass does not replace its fresher answer', async () => {
    let release: (() => void) | undefined
    const slow = vi.fn(() => new Promise<HttpCacheResponse>((resolve) => {
      release = () => resolve({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '"old"' })
    }))
    const older = cachedRequest(options, request(), slow)
    // The older request is out before the bypass starts.
    while (!release) await new Promise((resolve) => setImmediate(resolve))
    await cachedRequest(options, request(), sender({ body: '"new"' }), { bypass: true })
    release!()
    expect((await older).body).toBe('"old"')
    expect((await cachedRequest(options, request(), sender())).body).toBe('"new"')
  })

  it('a clear while a request is in flight keeps its answer out', async () => {
    let release: (() => void) | undefined
    const slow = vi.fn(() => new Promise<HttpCacheResponse>((resolve) => {
      release = () => resolve({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '{}' })
    }))
    const inFlight = cachedRequest(options, request(), slow)
    while (!release) await new Promise((resolve) => setImmediate(resolve))
    clearHttpCache()
    release!()
    expect((await inFlight).entry).toBeUndefined()
    expect(dumpHttpCache()).toEqual({})
  })

  it('keeps one answer for each value of the headers a response varies by', async () => {
    const send = sender({ headers: { 'Cache-Control': 'public, max-age=300', Vary: 'Accept-Language' } })
    for (const lang of ['en', 'es', 'en', 'es']) await cachedRequest(options, request({ 'accept-language': lang }), send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(kept()).toHaveLength(2)
  })

  it('the vary option adds headers, and the consumer always counts', async () => {
    const send = sender()
    const varied = { ...options, vary: ['X-Site'] }
    for (const site of ['a', 'b', 'a']) await cachedRequest(varied, request({ 'x-site': site }), send)
    expect(send).toHaveBeenCalledTimes(2)
    for (const id of ['1', '2', '1']) await cachedRequest(varied, request({ 'x-site': 'a', 'x-consumer-id': id }), send)
    expect(send).toHaveBeenCalledTimes(4)
  })

  it('a response that varies by everything is not kept', async () => {
    const send = sender({ headers: { 'Cache-Control': 'public, max-age=300', Vary: '*' } })
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
    // It could never answer a request, so it takes no room either.
    expect(dumpHttpCache().content || {}).toEqual({})
  })

  it.each([
    ['Cache-Control: no-cache', { 'cache-control': 'no-cache' }],
    ['Cache-Control: max-age=0', { 'cache-control': 'max-age=0' }],
    ['Pragma: no-cache', { pragma: 'no-cache' }],
  ])('a visitor reloading the page, with %s, is answered from the cache', async (_, reload) => {
    const send = sender()
    await cachedRequest(options, request(), send)
    for (let n = 0; n < 3; n++) await cachedRequest(options, request(reload), send)
    expect(send).toHaveBeenCalledTimes(1)
    expect(kept()).toHaveLength(1)
  })

  it('an answer to a reload is kept for the next visitor', async () => {
    const send = sender()
    await cachedRequest(options, request({ 'cache-control': 'no-cache' }), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('an answer counts its URL, its headers and a fixed cost against the limit', async () => {
    const url = `https://drupal.test/jsonapi/node/article?filter[title]=${'x'.repeat(500)}`
    await cachedRequest(options, request({ 'x-consumer-id': 'y'.repeat(300) }, url), sender())
    const [size] = kept(url)
    expect(size).toBeGreaterThan(byteSize('{"n":1}') + 500 + 300 + 1000)
  })

  it('small answers fill an area by what they take in memory', async () => {
    const tight = { maxSize: 100 * 1000 }
    const send = sender({ body: '{"data":[]}' })
    for (let n = 0; n < 1000; n++) {
      const page = request({}, `https://drupal.test/jsonapi/node/article?filter[title]=${n}`)
      await cachedRequest(tight, page, send)
      await cachedRequest(tight, page, send)
    }
    // Each takes about a kilobyte, though its body is eleven bytes.
    expect(Object.keys(content()).length).toBeLessThan(100)
  })

  it('answers for one URL that outgrow the area lose the one read least recently, not all', async () => {
    const send = sender({ body: 'x'.repeat(200 * 1000) })
    const held = []
    for (const id of ['1', '2', '3', '4', '5', '6']) {
      await cachedRequest(options, request({ 'x-consumer-id': id }), send)
      await cachedRequest(options, request({ 'x-consumer-id': id }), send)
      held.push(kept().length)
    }
    expect(held).toEqual([1, 2, 3, 4, 4, 4])
    await cachedRequest(options, request({ 'x-consumer-id': '6' }), send)
    await cachedRequest(options, request({ 'x-consumer-id': '3' }), send)
    expect(send).toHaveBeenCalledTimes(6)
  })

  it('an expired language variant is fetched again while a fresher variant still answers', async () => {
    vi.useFakeTimers()
    try {
      const english = request({ 'accept-language': 'en' })
      const spanish = request({ 'accept-language': 'es' })
      const vary = 'Accept-Language'
      const short = sender({ body: 'old English', headers: { 'cache-control': 'public, max-age=1', vary } })
      const long = sender({ body: 'Spanish', headers: { 'cache-control': 'public, max-age=60', vary } })
      await cachedRequest(options, english, short)
      await cachedRequest(options, spanish, long)
      // Read both so expiration is tested with the variants in the same store.
      expect((await cachedRequest(options, english, short)).body).toBe('old English')
      expect((await cachedRequest(options, spanish, long)).body).toBe('Spanish')
      expect(short).toHaveBeenCalledTimes(1)
      expect(long).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(1000)
      const fresh = sender({ body: 'fresh English', headers: { 'cache-control': 'public, max-age=60', vary } })
      expect((await cachedRequest(options, english, fresh)).body).toBe('fresh English')
      expect((await cachedRequest(options, spanish, fresh)).body).toBe('Spanish')
      expect((await cachedRequest(options, english, fresh)).body).toBe('fresh English')
      expect(fresh).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a reader with a shorter ttl is not answered with an answer older than it', async () => {
    vi.useFakeTimers()
    try {
      const send = sender()
      await cachedRequest({ ...options, ttl: 300 }, request(), send)
      vi.advanceTimersByTime(2000)
      await cachedRequest({ ...options, ttl: 300 }, request(), send)
      expect(send).toHaveBeenCalledTimes(1)
      await cachedRequest({ ...options, ttl: 1 }, request(), send)
      expect(send).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a reader whose vary option names a header is not answered with an answer stored without it', async () => {
    const send = sender()
    const varied = { ...options, vary: ['Accept-Language'] }
    await cachedRequest(options, request({ 'accept-language': 'en' }), send)
    // Stored by a client that does not vary by language, so it may be in any.
    await cachedRequest(varied, request({ 'accept-language': 'es' }), send)
    expect(send).toHaveBeenCalledTimes(2)
    // Its own answer is kept for each language, and serves the other client too.
    await cachedRequest(varied, request({ 'accept-language': 'es' }), send)
    await cachedRequest(options, request({ 'accept-language': 'es' }), send)
    expect(send).toHaveBeenCalledTimes(2)
    await cachedRequest(varied, request({ 'accept-language': 'en' }), send)
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('a reader that varies by Cookie is not answered with an answer stored with its cookies ignored', async () => {
    const send = sender({ headers: { 'cache-control': 'public, max-age=300', vary: 'Cookie' } })
    await cachedRequest(options, request({ cookie: 'language=en' }), send)
    // It has no cookie of its own, as the stored request had none once its cookie was dropped.
    await cachedRequest({ ...options, vary: ['Cookie'] }, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a fresh answer that may not be kept takes the old one out', async () => {
    await cachedRequest(options, request(), sender({ body: '"old"' }))
    const closed = sender({ body: '"new"', headers: { 'cache-control': 'no-store' } })
    expect((await cachedRequest(options, request(), closed, { bypass: true })).entry).toBeUndefined()
    expect(dumpHttpCache().content || {}).toEqual({})
    // The other answers for the URL are left.
    const varied = { 'cache-control': 'public, max-age=300', vary: 'Accept-Language' }
    await cachedRequest(options, request({ 'accept-language': 'en' }), sender({ headers: varied }))
    await cachedRequest(options, request({ 'accept-language': 'es' }), sender({ headers: varied }))
    await cachedRequest(options, request({ 'accept-language': 'es' }), sender({ headers: { ...varied, 'set-cookie': 'a=1' } }), { bypass: true })
    const send = sender()
    await cachedRequest(options, request({ 'accept-language': 'en' }), send)
    expect(send).not.toHaveBeenCalled()
    await cachedRequest(options, request({ 'accept-language': 'es' }), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('a failed refresh leaves the answer that is kept', async () => {
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), sender({ status: 503 }), { bypass: true })
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('an answer larger than the area is not said to be kept', async () => {
    const answer = await cachedRequest({ maxSize: 2000 }, request(), sender({ body: 'x'.repeat(5000) }))
    expect(answer.entry).toBeUndefined()
    expect(lifetimeOf(answer)).toBe(0)
  })

  it('cookies part visitors when the vary option names Cookie', async () => {
    const send = sender()
    const varied = { ...options, vary: ['Cookie'] }
    for (const language of ['en', 'es', 'en']) await cachedRequest(varied, request({ cookie: `language=${language}` }), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a URL has MAX_VARIANTS answers at most, read or not', async () => {
    const send = sender({ headers: { 'Cache-Control': 'public, max-age=300', Vary: 'X-N' } })
    for (let n = 0; n < MAX_VARIANTS; n++) {
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
    }
    for (let n = 0; n < 5; n++) await cachedRequest(options, request({ 'x-n': `new${n}` }), send)
    expect(kept()).toHaveLength(MAX_VARIANTS)
    // All but one of the answers that were read are still there.
    send.mockClear()
    for (let n = 1; n < MAX_VARIANTS; n++) await cachedRequest(options, request({ 'x-n': String(n) }), send)
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps MAX_VARIANTS answers for a URL at most, the newest', async () => {
    const send = sender({ headers: { 'Cache-Control': 'public, max-age=300', Vary: 'X-N' } })
    for (let n = 0; n <= MAX_VARIANTS; n++) await cachedRequest(options, request({ 'x-n': String(n) }), send)
    expect(kept()).toHaveLength(MAX_VARIANTS)
    await cachedRequest(options, request({ 'x-n': String(MAX_VARIANTS) }), send)
    expect(send).toHaveBeenCalledTimes(MAX_VARIANTS + 1)
    await cachedRequest(options, request({ 'x-n': '0' }), send)
    expect(send).toHaveBeenCalledTimes(MAX_VARIANTS + 2)
  })

  it('the cap drops the answers read least recently', async () => {
    const send = sender({ headers: { 'Cache-Control': 'public, max-age=300', Vary: 'X-N' } })
    await cachedRequest(options, request({ 'x-n': 'site' }), send)
    for (let n = 0; n < MAX_VARIANTS * 2; n++) {
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
      // The site's own answer is read between the others, so it is never the oldest.
      await cachedRequest(options, request({ 'x-n': 'site' }), send)
    }
    expect(send).toHaveBeenCalledTimes(MAX_VARIANTS * 2 + 1)
  })

  it('other cookies do not part visitors, though Drupal varies by Cookie', async () => {
    const send = sender({ headers: { 'Cache-Control': 'public, max-age=300', Vary: 'Cookie' } })
    await cachedRequest(options, request({ cookie: '_ga=1' }), send)
    await cachedRequest(options, request({ cookie: '_ga=2' }), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('a request with credentials is sent, and neither reads nor fills the cache', async () => {
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request({ authorization: 'Bearer token' }), send)
    await cachedRequest(options, request({ cookie: 'SESS0123abc=1' }), send)
    expect(send).toHaveBeenCalledTimes(3)
    expect(kept()).toHaveLength(1)
  })

  // The cookies a site's server sets when it holds the session. They are credentials whatever the session cookie is named.
  it('a request with one of Druxt\'s token cookies is sent, and neither reads nor fills the cache', async () => {
    const send = sender()
    await cachedRequest(options, request({ cookie: 'druxt.auth.access_token=abc' }), send)
    await cachedRequest(options, request({ cookie: 'theme=dark; druxt.auth.refresh_token=def' }), send)
    await cachedRequest({ ...options, sessionCookie: 'site_session' }, request({ cookie: 'druxt.auth.access_token=abc' }), send)
    expect(send).toHaveBeenCalledTimes(3)
    expect(kept()).toHaveLength(0)
  })

  describe('probation', () => {
    // An answer of 50 bytes takes about 1,200 with its URL, headers and fixed
    // cost: room for one unread, and for many that have been read.
    const small = { maxSize: 20 * 1000 }
    const page = (n: number) => request({}, `https://drupal.test/jsonapi/node/${n}`)
    const send = sender({ body: 'x'.repeat(50) })
    const sent = async (target: HttpCacheRequest) => {
      const calls = send.mock.calls.length
      await cachedRequest(small, target, send)
      return send.mock.calls.length > calls
    }
    beforeEach(() => send.mockClear())

    it('an answer nobody has read is the first to go', async () => {
      await sent(page(1))
      await sent(page(2))
      expect(await sent(page(1))).toBe(true)
    })

    it('an answer that has been read outlasts a flood of requests made once', async () => {
      await sent(page(1))
      expect(await sent(page(1))).toBe(false)
      for (let n = 2; n < 200; n++) await sent(page(n))
      expect(await sent(page(1))).toBe(false)
      // The area as a whole is still within its limit.
      const held = Object.values(content()).flat().reduce((sum, size) => sum + size, 0)
      expect(held).toBeLessThanOrEqual(small.maxSize)
    })

    it('a fresh answer for one that has been read takes its place', async () => {
      await sent(page(1))
      await sent(page(1))
      await cachedRequest(small, page(1), sender({ body: 'y'.repeat(50) }), { bypass: true })
      for (let n = 2; n < 20; n++) await sent(page(n))
      expect((await cachedRequest(small, page(1), send)).body).toBe('y'.repeat(50))
      expect(kept(page(1).url)).toHaveLength(1)
    })

    it('an answer too large for probation is kept, when the area has room for it', async () => {
      const large = sender({ body: 'x'.repeat(5000) })
      await cachedRequest(small, page(1), large)
      await sent(page(2))
      await sent(page(3))
      await cachedRequest(small, page(1), large)
      expect(large).toHaveBeenCalledTimes(1)
    })
  })

  it('an area starts again when its size limit changes', async () => {
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest({ maxSize: 2048 }, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('works without options, and keeps nothing', async () => {
    const send = sender()
    // No size limit is no room.
    await cachedRequest(undefined, request(), send)
    expect((await cachedRequest(undefined, request(), send)).entry).toBeUndefined()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a hit does not say its plain text is compressed, as a client that decodes the body would leave it', async () => {
    const send = sender({ headers: { 'cache-control': 'public, max-age=300', 'content-encoding': 'gzip', 'content-length': '12' } })
    await cachedRequest(options, request(), send)
    const hit = await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
    expect(hit.headers['content-encoding']).toBeUndefined()
    expect(hit.headers['content-length']).toBeUndefined()
  })

  it('a hit has the status text Drupal sent', async () => {
    const send = sender({ statusText: 'OK' })
    await cachedRequest(options, request(), send)
    expect((await cachedRequest(options, request(), send)).statusText).toBe('OK')
  })

  // An entry is matched by more headers than Drupal named, the consumer's among them. A hit names Drupal's alone.
  it('a hit has the Vary header Drupal sent, and none when Drupal sent none', async () => {
    const send = sender({ headers: { 'cache-control': 'public, max-age=300', 'vary': 'Cookie' } })
    await cachedRequest(options, request(), send)
    expect((await cachedRequest(options, request(), send)).headers.vary).toBe('Cookie')
    const other = request({}, 'https://drupal.test/jsonapi/node/2')
    const plain = sender()
    await cachedRequest({ ...options, vary: ['Accept-Language'] }, other, plain)
    const hit = await cachedRequest({ ...options, vary: ['Accept-Language'] }, other, plain)
    expect(plain).toHaveBeenCalledTimes(1)
    expect(hit.headers).not.toHaveProperty('vary')
  })
})

describe('an answer that is not a 200', () => {
  beforeEach(() => clearHttpCache())

  it('takes out the answer it replaces when Drupal says the page is gone or refused, and is not kept itself', async () => {
    await cachedRequest(options, request(), sender())
    const gone = await cachedRequest(options, request(), sender({ status: 404, body: '{"errors":[]}' }), { bypass: true })
    expect(gone.status).toBe(404)
    expect(gone.entry).toBeUndefined()
    const send = sender()
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('keeps out the answer of an older request that resolves after it', async () => {
    let release: (() => void) | undefined
    const slow = vi.fn(() => new Promise<HttpCacheResponse>((resolve) => {
      release = () => resolve({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '"before it was unpublished"' })
    }))
    const older = cachedRequest(options, request(), slow)
    while (!release) await new Promise((resolve) => setImmediate(resolve))
    await cachedRequest(options, request(), sender({ status: 404 }), { bypass: true })
    release!()
    expect((await older).entry).toBeUndefined()
    // A request that starts after the 404 is kept as usual.
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('leaves the answer that is kept when the request fails before Drupal answers', async () => {
    await cachedRequest(options, request(), sender())
    const failing = vi.fn(async (): Promise<HttpCacheResponse> => { throw new Error('socket hang up') })
    await expect(cachedRequest(options, request(), failing, { bypass: true })).rejects.toThrow('socket hang up')
    const send = sender()
    await cachedRequest(options, request(), send)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('forgetHttpCache', () => {
  beforeEach(() => clearHttpCache())

  it('removes the answers for the URLs the test names, read or not, and leaves the others', async () => {
    const send = sender()
    const one = request({}, 'https://drupal.test/jsonapi/node/1')
    const two = request({}, 'https://drupal.test/jsonapi/node/2')
    const three = request({}, 'https://drupal.test/jsonapi/node/3')
    // The first is read, so it is in the main store. The second is still on probation.
    await cachedRequest(options, one, send)
    await cachedRequest(options, one, send)
    await cachedRequest(options, two, send)
    await cachedRequest(options, three, send)
    expect(send).toHaveBeenCalledTimes(3)

    expect(forgetHttpCache('content', (url) => !url.endsWith('/3'))).toBe(2)
    expect(Object.keys(content())).toEqual(['https://drupal.test/jsonapi/node/3'])
    await cachedRequest(options, one, send)
    await cachedRequest(options, three, send)
    expect(send).toHaveBeenCalledTimes(4)
  })

  it('keeps out the answer to a request that was in flight when its URL was removed, and keeps a later one', async () => {
    let release: (() => void) | undefined
    const slow = vi.fn(() => new Promise<HttpCacheResponse>((resolve) => {
      release = () => resolve({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '"before the write"' })
    }))
    const inFlight = cachedRequest(options, request(), slow)
    while (!release) await new Promise((resolve) => setImmediate(resolve))
    forgetHttpCache('content', () => true)
    release!()
    expect((await inFlight).entry).toBeUndefined()

    const send = sender({ body: '"after the write"' })
    await cachedRequest(options, request(), send)
    expect((await cachedRequest(options, request(), send)).body).toBe('"after the write"')
    expect(send).toHaveBeenCalledTimes(1)
  })

  // A removal is remembered for five minutes. A read that takes longer can't tell whether one happened meanwhile.
  it('keeps out the answer to a request still in flight once a removal of its URL is no longer remembered', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      let release: (() => void) | undefined
      const slow = vi.fn(() => new Promise<HttpCacheResponse>((resolve) => {
        release = () => resolve({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '"before the write"' })
      }))
      const inFlight = cachedRequest(options, request(), slow)
      while (!release) await new Promise((resolve) => setImmediate(resolve))
      forgetHttpCache('content', () => true)
      vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1)
      release!()
      expect((await inFlight).entry).toBeUndefined()

      const send = sender({ body: '"after the write"' })
      expect((await cachedRequest(options, request(), send)).body).toBe('"after the write"')
      expect(send).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('removes nothing from an area that does not exist', () => {
    expect(forgetHttpCache('menu', () => true)).toBe(0)
  })
})

describe('httpCacheGeneration', () => {
  it('moves on with each clear', () => {
    const before = httpCacheGeneration()
    clearHttpCache()
    expect(httpCacheGeneration()).toBe(before + 1)
  })
})

describe('hasCredentials', () => {
  it.each([
    [{ authorization: 'Bearer token' }, undefined, true],
    [{ cookie: 'SESS0123abc=1' }, undefined, true],
    [{ cookie: '_ga=1; SSESS0123abc=1' }, undefined, true],
    [{ cookie: '_ga=1; OTHER0123abc=1' }, undefined, false],
    [{ cookie: 'site=1' }, 'site', true],
    [{ cookie: 'SESS0123abc=1' }, 'site', false],
    [{ cookie: 'druxt.auth.access_token=abc' }, undefined, true],
    [{ cookie: 'theme=dark; druxt.auth.refresh_token=def' }, 'site', true],
    [{ cookie: 'druxt_auth_access_token=abc' }, undefined, false],
    [{}, undefined, false],
  ])('%j with the pattern %s: %s', (headers, pattern, expected) => {
    expect(hasCredentials(headers, pattern)).toBe(expected)
  })
})

describe('byteSize', () => {
  it('counts UTF-8 bytes', () => {
    expect(byteSize('')).toBe(0)
    expect(byteSize('a\u00E9\u20AC\uD83D\uDE00')).toBe(1 + 2 + 3 + 4)
    // A surrogate with no partner is three bytes, as an encoder writes it.
    expect(byteSize('\uD83D')).toBe(3)
  })

  it('does not need Buffer, which webpack would add to a browser bundle', () => {
    const { Buffer } = global
    delete (global as { Buffer?: unknown }).Buffer
    try {
      expect(byteSize('a\u00E9')).toBe(3)
    } finally {
      global.Buffer = Buffer
    }
  })
})

describe('lifetimeOf', () => {
  it('is 0 for anything that is not a response from the cache', () => {
    for (const response of [undefined, null, {}, { entry: undefined }]) expect(lifetimeOf(response)).toBe(0)
    expect(lifetimeOf({ entry: { expires: Date.now() - 1000 } as HttpCacheEntry })).toBe(0)
  })
})

describe('derive', () => {
  it.each(['toString', 'constructor', '__proto__', 'hasOwnProperty'])('builds a value named %s once, as any other name', (name) => {
    const entry = {} as HttpCacheEntry
    const build = vi.fn(() => ({}))
    const first = derive(name, [entry], build)
    expect(derive(name, [entry], build)).toBe(first)
    expect(build).toHaveBeenCalledTimes(1)
    // Another name's value is another value, built from the same entry.
    expect(derive('index', [entry], build)).not.toBe(first)
    expect(derive(name, [entry], build)).toBe(first)
  })

  it('builds once for the same cache entries, and again for any other', () => {
    const [a, b, c] = [{}, {}, {}] as [HttpCacheEntry, HttpCacheEntry, HttpCacheEntry]
    const build = vi.fn(() => ({}))
    const first = derive('index', [a, b], build)
    expect(derive('index', [a, b], build)).toBe(first)
    expect(build).toHaveBeenCalledTimes(1)
    expect(derive('index', [a, c], build)).not.toBe(first)
    expect(derive('index', [a], build)).not.toBe(first)
    expect(derive('other', [a], build)).not.toBe(first)
    expect(build).toHaveBeenCalledTimes(4)
    // A name's value stays beside another's on the same entry.
    derive('other', [a], build)
    expect(build).toHaveBeenCalledTimes(4)
  })

  it('builds every time when a response is not from the cache', () => {
    const build = vi.fn(() => ({}))
    derive('index', [], build)
    derive('index', [{} as HttpCacheEntry, undefined], build)
    derive('index', [{} as HttpCacheEntry, undefined], build)
    expect(build).toHaveBeenCalledTimes(3)
  })
})

// The built declarations import the policy's type from http-cache-semantics, which has no types of its own. A site
// that checks its dependencies' types needs them installed with the client.
describe('the types the client\'s declarations import', () => {
  it('are a dependency of the client, as the library they describe is', async () => {
    const { readFileSync } = await import('node:fs')
    const text = (path: string) => readFileSync(new URL(`../../packages/client/${path}`, import.meta.url), 'utf8')
    expect(text('src/httpCache.ts')).toMatch(/^import type \w+ from 'http-cache-semantics'$/m)
    const manifest = JSON.parse(text('package.json')) as { dependencies: Record<string, string>, devDependencies: Record<string, string> }
    expect(Object.keys(manifest.dependencies)).toEqual(expect.arrayContaining(['http-cache-semantics', '@types/http-cache-semantics']))
    expect(Object.keys(manifest.devDependencies)).not.toContain('@types/http-cache-semantics')
  })
})
