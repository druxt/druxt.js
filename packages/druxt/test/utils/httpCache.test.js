/**
 * @jest-environment node
 *
 * The cache core on its own, with a function in place of the HTTP client.
 * The client's end-to-end suite covers it under Axios.
 */
import {
  MAX_VARIANTS,
  byteSize,
  cacheAxios,
  cachedRequest,
  clearHttpCache,
  derive,
  dumpHttpCache,
  hasCredentials,
  lifetimeOf,
  runtime,
} from '../../src/utils/httpCache'

const options = { maxSize: 1024 * 1024 }
const request = (headers = {}, url = 'https://drupal.test/jsonapi/node/1') => ({
  method: 'GET',
  url,
  headers,
})
// A sender that counts its calls, and answers with what the test gives it.
const sender = (answer = {}) => {
  const send = jest.fn(async () => ({
    status: 200,
    headers: { 'cache-control': 'public, max-age=300' },
    body: '{"n":1}',
    ...answer,
  }))
  return send
}

describe('cachedRequest', () => {
  beforeEach(() => clearHttpCache())

  test('answers the second request from the first response', async () => {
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

  test('each area is its own store', async () => {
    const send = sender()
    await cachedRequest({ ...options, area: 'index' }, request(), send)
    await cachedRequest({ ...options, area: 'menu' }, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(3)
    expect(Object.keys(dumpHttpCache())).toEqual(['index', 'menu', 'content'])
    expect(Object.keys(dumpHttpCache().content)).toEqual([
      'https://drupal.test/jsonapi/node/1',
    ])
  })

  test('sends anything but a GET, and keeps nothing of it', async () => {
    const send = sender()
    await cachedRequest(options, { ...request(), method: 'POST' }, send)
    await cachedRequest(options, { ...request(), method: 'HEAD' }, send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(dumpHttpCache()).toEqual({})
  })

  test('never used in a browser', async () => {
    const { isServer } = runtime
    runtime.isServer = () => false
    const send = sender()
    try {
      await cachedRequest(options, request(), send)
      await cachedRequest(options, request(), send)
    } finally {
      runtime.isServer = isServer
    }
    expect(send).toHaveBeenCalledTimes(2)
  })

  test.each([
    ['a status other than 200', { status: 404 }],
    ['a body that is not text', { body: Buffer.from('{}') }],
    [
      'a response that sets a cookie',
      {
        headers: {
          'Cache-Control': 'public, max-age=300',
          'Set-Cookie': 'a=1',
        },
      },
    ],
    ['no Cache-Control', { headers: {} }],
    ['no headers', { headers: undefined }],
    ['no response', null],
  ])('does not keep %s', async (_, answer) => {
    const send =
      answer === null ? jest.fn(async () => undefined) : sender(answer)
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  test('a bypass sends the request and replaces what is kept', async () => {
    await cachedRequest(options, request(), sender({ body: '"old"' }))
    const fresh = await cachedRequest(
      options,
      request(),
      sender({ body: '"new"' }),
      { bypass: true },
    )
    expect(fresh.body).toBe('"new"')
    expect((await cachedRequest(options, request(), sender())).body).toBe(
      '"new"',
    )
    expect(
      dumpHttpCache().content['https://drupal.test/jsonapi/node/1'],
    ).toHaveLength(1)
  })

  test('an older request that resolves after a bypass does not replace its fresher answer', async () => {
    let release
    const slow = jest.fn(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              status: 200,
              headers: { 'cache-control': 'public, max-age=300' },
              body: '"old"',
            })
        }),
    )
    const older = cachedRequest(options, request(), slow)
    // The older request is out before the bypass starts.
    while (!release) await new Promise((resolve) => setImmediate(resolve))
    await cachedRequest(options, request(), sender({ body: '"new"' }), {
      bypass: true,
    })
    release()
    expect((await older).body).toBe('"old"')
    expect((await cachedRequest(options, request(), sender())).body).toBe(
      '"new"',
    )
  })

  test('a clear while a request is in flight keeps its answer out', async () => {
    let release
    const slow = jest.fn(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              status: 200,
              headers: { 'cache-control': 'public, max-age=300' },
              body: '{}',
            })
        }),
    )
    const inFlight = cachedRequest(options, request(), slow)
    while (!release) await new Promise((resolve) => setImmediate(resolve))
    clearHttpCache()
    release()
    expect((await inFlight).entry).toBeUndefined()
    expect(dumpHttpCache()).toEqual({})
  })

  test('keeps one answer for each value of the headers a response varies by', async () => {
    const send = sender({
      headers: {
        'Cache-Control': 'public, max-age=300',
        Vary: 'Accept-Language',
      },
    })
    for (const lang of ['en', 'es', 'en', 'es'])
      await cachedRequest(options, request({ 'accept-language': lang }), send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(
      dumpHttpCache().content['https://drupal.test/jsonapi/node/1'],
    ).toHaveLength(2)
  })

  test('the vary option adds headers, and the consumer always counts', async () => {
    const send = sender()
    const varied = { ...options, vary: ['X-Site'] }
    for (const site of ['a', 'b', 'a'])
      await cachedRequest(varied, request({ 'x-site': site }), send)
    expect(send).toHaveBeenCalledTimes(2)
    for (const id of ['1', '2', '1'])
      await cachedRequest(
        varied,
        request({ 'x-site': 'a', 'x-consumer-id': id }),
        send,
      )
    expect(send).toHaveBeenCalledTimes(4)
  })

  test('a response that varies by everything is not kept', async () => {
    const send = sender({
      headers: { 'Cache-Control': 'public, max-age=300', Vary: '*' },
    })
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
    // It could never answer a request, so it takes no room either.
    expect(dumpHttpCache().content || {}).toEqual({})
  })

  test.each([
    ['Cache-Control: no-cache', { 'cache-control': 'no-cache' }],
    ['Cache-Control: max-age=0', { 'cache-control': 'max-age=0' }],
    ['Pragma: no-cache', { pragma: 'no-cache' }],
  ])(
    'a visitor reloading the page, with %s, is answered from the cache',
    async (_, reload) => {
      const send = sender()
      await cachedRequest(options, request(), send)
      for (let n = 0; n < 3; n++)
        await cachedRequest(options, request(reload), send)
      expect(send).toHaveBeenCalledTimes(1)
      expect(
        dumpHttpCache().content['https://drupal.test/jsonapi/node/1'],
      ).toHaveLength(1)
    },
  )

  test('an answer to a reload is kept for the next visitor', async () => {
    const send = sender()
    await cachedRequest(options, request({ 'cache-control': 'no-cache' }), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('an answer counts its URL, its headers and a fixed cost against the limit', async () => {
    const url = `https://drupal.test/jsonapi/node/article?filter[title]=${'x'.repeat(500)}`
    await cachedRequest(
      options,
      request({ 'x-consumer-id': 'y'.repeat(300) }, url),
      sender(),
    )
    const [size] = dumpHttpCache().content[url]
    expect(size).toBeGreaterThan(byteSize('{"n":1}') + 500 + 300 + 1000)
  })

  test('small answers fill an area by what they take in memory', async () => {
    const tight = { maxSize: 100 * 1000 }
    const send = sender({ body: '{"data":[]}' })
    for (let n = 0; n < 1000; n++) {
      const page = request(
        {},
        `https://drupal.test/jsonapi/node/article?filter[title]=${n}`,
      )
      await cachedRequest(tight, page, send)
      await cachedRequest(tight, page, send)
    }
    // Each takes about a kilobyte, though its body is eleven bytes.
    expect(Object.keys(dumpHttpCache().content).length).toBeLessThan(100)
  })

  test('answers for one URL that outgrow the area lose the one read least recently, not all', async () => {
    const send = sender({ body: 'x'.repeat(200 * 1000) })
    const held = []
    for (const id of ['1', '2', '3', '4', '5', '6']) {
      await cachedRequest(options, request({ 'x-consumer-id': id }), send)
      await cachedRequest(options, request({ 'x-consumer-id': id }), send)
      held.push(
        dumpHttpCache().content['https://drupal.test/jsonapi/node/1'].length,
      )
    }
    expect(held).toEqual([1, 2, 3, 4, 4, 4])
    await cachedRequest(options, request({ 'x-consumer-id': '6' }), send)
    await cachedRequest(options, request({ 'x-consumer-id': '3' }), send)
    expect(send).toHaveBeenCalledTimes(6)
  })

  test('an expired language variant is fetched again while a fresher variant still answers', async () => {
    jest.useFakeTimers()
    try {
      const english = request({ 'accept-language': 'en' })
      const spanish = request({ 'accept-language': 'es' })
      const vary = 'Accept-Language'
      const short = sender({
        body: 'old English',
        headers: { 'cache-control': 'public, max-age=1', vary },
      })
      const long = sender({
        body: 'Spanish',
        headers: { 'cache-control': 'public, max-age=60', vary },
      })
      await cachedRequest(options, english, short)
      await cachedRequest(options, spanish, long)
      // Read both so expiration is tested with the variants in the same store.
      expect((await cachedRequest(options, english, short)).body).toBe(
        'old English',
      )
      expect((await cachedRequest(options, spanish, long)).body).toBe('Spanish')
      expect(short).toHaveBeenCalledTimes(1)
      expect(long).toHaveBeenCalledTimes(1)

      jest.advanceTimersByTime(1000)
      const fresh = sender({
        body: 'fresh English',
        headers: { 'cache-control': 'public, max-age=60', vary },
      })
      expect((await cachedRequest(options, english, fresh)).body).toBe(
        'fresh English',
      )
      expect((await cachedRequest(options, spanish, fresh)).body).toBe(
        'Spanish',
      )
      expect((await cachedRequest(options, english, fresh)).body).toBe(
        'fresh English',
      )
      expect(fresh).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })

  test('a reader with a shorter ttl is not answered with an answer older than it', async () => {
    jest.useFakeTimers()
    try {
      const send = sender()
      await cachedRequest({ ...options, ttl: 300 }, request(), send)
      jest.advanceTimersByTime(2000)
      await cachedRequest({ ...options, ttl: 300 }, request(), send)
      expect(send).toHaveBeenCalledTimes(1)
      await cachedRequest({ ...options, ttl: 1 }, request(), send)
      expect(send).toHaveBeenCalledTimes(2)
    } finally {
      jest.useRealTimers()
    }
  })

  test('a reader whose vary option names a header is not answered with an answer stored without it', async () => {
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

  test('a reader that varies by Cookie is not answered with an answer stored with its cookies ignored', async () => {
    const send = sender({
      headers: { 'cache-control': 'public, max-age=300', vary: 'Cookie' },
    })
    await cachedRequest(options, request({ cookie: 'language=en' }), send)
    // It has no cookie of its own, as the stored request had none once its cookie was dropped.
    await cachedRequest({ ...options, vary: ['Cookie'] }, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  test('a fresh answer that may not be kept takes the old one out', async () => {
    await cachedRequest(options, request(), sender({ body: '"old"' }))
    const closed = sender({
      body: '"new"',
      headers: { 'cache-control': 'no-store' },
    })
    expect(
      (await cachedRequest(options, request(), closed, { bypass: true })).entry,
    ).toBeUndefined()
    expect(dumpHttpCache().content || {}).toEqual({})
    // The other answers for the URL are left.
    const varied = {
      'cache-control': 'public, max-age=300',
      vary: 'Accept-Language',
    }
    await cachedRequest(
      options,
      request({ 'accept-language': 'en' }),
      sender({ headers: varied }),
    )
    await cachedRequest(
      options,
      request({ 'accept-language': 'es' }),
      sender({ headers: varied }),
    )
    await cachedRequest(
      options,
      request({ 'accept-language': 'es' }),
      sender({ headers: { ...varied, 'set-cookie': 'a=1' } }),
      { bypass: true },
    )
    const send = sender()
    await cachedRequest(options, request({ 'accept-language': 'en' }), send)
    expect(send).not.toHaveBeenCalled()
    await cachedRequest(options, request({ 'accept-language': 'es' }), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('a failed refresh leaves the answer that is kept', async () => {
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest(options, request(), sender({ status: 503 }), {
      bypass: true,
    })
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('an answer larger than the area is not said to be kept', async () => {
    const answer = await cachedRequest(
      { maxSize: 2000 },
      request(),
      sender({ body: 'x'.repeat(5000) }),
    )
    expect(answer.entry).toBeUndefined()
    expect(lifetimeOf(answer)).toBe(0)
  })

  test('cookies part visitors when the vary option names Cookie', async () => {
    const send = sender()
    const varied = { ...options, vary: ['Cookie'] }
    for (const language of ['en', 'es', 'en'])
      await cachedRequest(
        varied,
        request({ cookie: `language=${language}` }),
        send,
      )
    expect(send).toHaveBeenCalledTimes(2)
  })

  test(`a URL has ${MAX_VARIANTS} answers at most, read or not`, async () => {
    const send = sender({
      headers: { 'Cache-Control': 'public, max-age=300', Vary: 'X-N' },
    })
    for (let n = 0; n < MAX_VARIANTS; n++) {
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
    }
    for (let n = 0; n < 5; n++)
      await cachedRequest(options, request({ 'x-n': `new${n}` }), send)
    expect(
      dumpHttpCache().content['https://drupal.test/jsonapi/node/1'],
    ).toHaveLength(MAX_VARIANTS)
    // Of the answers read, all but one are still there.
    send.mockClear()
    for (let n = 1; n < MAX_VARIANTS; n++)
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
    expect(send).not.toHaveBeenCalled()
  })

  test(`keeps ${MAX_VARIANTS} answers for a URL at most, the newest`, async () => {
    const send = sender({
      headers: { 'Cache-Control': 'public, max-age=300', Vary: 'X-N' },
    })
    for (let n = 0; n <= MAX_VARIANTS; n++)
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
    expect(
      dumpHttpCache().content['https://drupal.test/jsonapi/node/1'],
    ).toHaveLength(MAX_VARIANTS)
    await cachedRequest(options, request({ 'x-n': String(MAX_VARIANTS) }), send)
    expect(send).toHaveBeenCalledTimes(MAX_VARIANTS + 1)
    await cachedRequest(options, request({ 'x-n': '0' }), send)
    expect(send).toHaveBeenCalledTimes(MAX_VARIANTS + 2)
  })

  test('the cap drops the answers read least recently', async () => {
    const send = sender({
      headers: { 'Cache-Control': 'public, max-age=300', Vary: 'X-N' },
    })
    await cachedRequest(options, request({ 'x-n': 'site' }), send)
    for (let n = 0; n < MAX_VARIANTS * 2; n++) {
      await cachedRequest(options, request({ 'x-n': String(n) }), send)
      // The site's own answer is read between the others, so it is never the oldest.
      await cachedRequest(options, request({ 'x-n': 'site' }), send)
    }
    expect(send).toHaveBeenCalledTimes(MAX_VARIANTS * 2 + 1)
  })

  test('other cookies do not part visitors, though Drupal varies by Cookie', async () => {
    const send = sender({
      headers: { 'Cache-Control': 'public, max-age=300', Vary: 'Cookie' },
    })
    await cachedRequest(options, request({ cookie: '_ga=1' }), send)
    await cachedRequest(options, request({ cookie: '_ga=2' }), send)
    await cachedRequest(options, request(), send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('a request with credentials is sent, and neither reads nor fills the cache', async () => {
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest(
      options,
      request({ authorization: 'Bearer token' }),
      send,
    )
    await cachedRequest(options, request({ cookie: 'SESS0123abc=1' }), send)
    expect(send).toHaveBeenCalledTimes(3)
    expect(
      dumpHttpCache().content['https://drupal.test/jsonapi/node/1'],
    ).toHaveLength(1)
  })

  describe('probation', () => {
    // An answer of 50 bytes takes about 1,200 with its URL, headers and fixed
    // cost: room for one unread, and for many that have been read.
    const small = { maxSize: 20 * 1000 }
    const page = (n) => request({}, `https://drupal.test/jsonapi/node/${n}`)
    const send = sender({ body: 'x'.repeat(50) })
    const sent = async (target) => {
      const calls = send.mock.calls.length
      await cachedRequest(small, target, send)
      return send.mock.calls.length > calls
    }
    beforeEach(() => send.mockClear())

    test('an answer nobody has read is the first to go', async () => {
      await sent(page(1))
      await sent(page(2))
      expect(await sent(page(1))).toBe(true)
    })

    test('an answer that has been read outlasts a flood of requests made once', async () => {
      await sent(page(1))
      expect(await sent(page(1))).toBe(false)
      for (let n = 2; n < 200; n++) await sent(page(n))
      expect(await sent(page(1))).toBe(false)
      // The area as a whole is still within its limit.
      const held = Object.values(dumpHttpCache().content)
        .flat()
        .reduce((sum, size) => sum + size, 0)
      expect(held).toBeLessThanOrEqual(small.maxSize)
    })

    test('a fresh answer for one that has been read takes its place', async () => {
      await sent(page(1))
      await sent(page(1))
      await cachedRequest(small, page(1), sender({ body: 'y'.repeat(50) }), {
        bypass: true,
      })
      for (let n = 2; n < 20; n++) await sent(page(n))
      expect((await cachedRequest(small, page(1), send)).body).toBe(
        'y'.repeat(50),
      )
      expect(dumpHttpCache().content[page(1).url]).toHaveLength(1)
    })

    test('an answer too large for probation is kept, when the area has room for it', async () => {
      const large = sender({ body: 'x'.repeat(5000) })
      await cachedRequest(small, page(1), large)
      await sent(page(2))
      await sent(page(3))
      await cachedRequest(small, page(1), large)
      expect(large).toHaveBeenCalledTimes(1)
    })
  })

  test('an area starts again when its size limit changes', async () => {
    const send = sender()
    await cachedRequest(options, request(), send)
    await cachedRequest({ maxSize: 2048 }, request(), send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  test('works without options, and keeps nothing', async () => {
    const send = sender()
    // No size limit is no room: lru-cache needs one.
    await expect(cachedRequest(undefined, request(), send)).rejects.toThrow()
  })
})

describe('hasCredentials', () => {
  test.each([
    [{ authorization: 'Bearer token' }, undefined, true],
    [{ cookie: 'SESS0123abc=1' }, undefined, true],
    [{ cookie: '_ga=1; SSESS0123abc=1' }, undefined, true],
    [{ cookie: '_ga=1; OTHER0123abc=1' }, undefined, false],
    [{ cookie: 'site=1' }, 'site', true],
    [{ cookie: 'SESS0123abc=1' }, 'site', false],
    [{}, undefined, false],
  ])('%j with the pattern %s: %s', (headers, pattern, expected) => {
    expect(hasCredentials(headers, pattern)).toBe(expected)
  })
})

describe('byteSize', () => {
  test('counts UTF-8 bytes', () => {
    expect(byteSize('')).toBe(0)
    expect(byteSize('a\u00e9\u20ac\ud83d\ude00')).toBe(1 + 2 + 3 + 4)
    // A surrogate with no partner is three bytes, as an encoder writes it.
    expect(byteSize('\ud83d')).toBe(3)
  })

  test('does not need Buffer, which webpack would add to a browser bundle', () => {
    const { Buffer } = global
    delete global.Buffer
    try {
      expect(byteSize('a\u00e9')).toBe(3)
    } finally {
      global.Buffer = Buffer
    }
  })
})

describe('lifetimeOf', () => {
  test('is 0 for anything that is not a response from the cache', () => {
    for (const response of [undefined, null, {}, { entry: undefined }])
      expect(lifetimeOf(response)).toBe(0)
    expect(lifetimeOf({ entry: { expires: Date.now() - 1000 } })).toBe(0)
  })
})

describe('derive', () => {
  test('builds once for the same cache entries, and again for any other', () => {
    const [a, b, c] = [{}, {}, {}]
    const build = jest.fn(() => ({}))
    const first = derive('index', [a, b], build)
    expect(derive('index', [a, b], build)).toBe(first)
    expect(build).toHaveBeenCalledTimes(1)
    expect(derive('index', [a, c], build)).not.toBe(first)
    expect(derive('index', [a], build)).not.toBe(first)
    expect(derive('other', [a], build)).not.toBe(first)
    expect(build).toHaveBeenCalledTimes(4)
    // One entry keeps a value for each name.
    derive('other', [a], build)
    expect(build).toHaveBeenCalledTimes(4)
  })

  test('builds every time when a response is not from the cache', () => {
    const build = jest.fn(() => ({}))
    derive('index', [], build)
    derive('index', [{}, undefined], build)
    derive('index', [{}, undefined], build)
    expect(build).toHaveBeenCalledTimes(3)
  })
})

describe('cacheAxios', () => {
  beforeEach(() => clearHttpCache())
  // What the client puts on each of its requests.
  const druxtCache = { options: { ...options, content: true } }
  // An instance with an adapter of its own, as Axios 0.x has.
  const instance = (answer = {}) => {
    const adapter = jest.fn(async (config) => ({
      status: 200,
      headers: { 'cache-control': 'public, max-age=300' },
      data: '{}',
      config,
      ...answer,
    }))
    return { adapter, defaults: { adapter }, getUri: ({ url }) => url }
  }
  const get = (axios, config = {}) =>
    axios.defaults.adapter({
      method: 'get',
      url: '/jsonapi/node/1',
      baseURL: 'https://drupal.test/',
      headers: {},
      druxtCache,
      ...config,
    })

  test('wraps the adapter once', () => {
    const axios = instance()
    expect(cacheAxios(axios)).toBe(true)
    const wrapped = axios.defaults.adapter
    expect(cacheAxios(axios)).toBe(true)
    expect(axios.defaults.adapter).toBe(wrapped)
  })

  test('an instance with no adapter is left alone', () => {
    expect(cacheAxios({ defaults: {} })).toBe(null)
    expect(cacheAxios({})).toBe(null)
  })

  test('adapters Axios 1 names are resolved by its getAdapter()', async () => {
    const inner = instance()
    const axios = {
      defaults: { adapter: ['xhr', 'http', 'fetch'] },
      getUri: ({ url }) => url,
    }
    expect(cacheAxios({ defaults: { adapter: ['http'] } })).toBe(false)
    const getAdapter = jest.fn(() => inner.adapter)
    expect(cacheAxios(axios, getAdapter)).toBe(true)
    await get(axios)
    await get(axios)
    expect(getAdapter).toHaveBeenCalledWith(['xhr', 'http', 'fetch'])
    expect(inner.adapter).toHaveBeenCalledTimes(1)
  })

  test('joins the base URL when getUri() leaves it out, and reads AxiosHeaders', async () => {
    const axios = instance()
    cacheAxios(axios)
    await get(axios, {
      headers: {
        toJSON: () => ({
          Accept: 'application/json',
          'X-Off': false,
          'X-None': null,
        }),
      },
    })
    await get(axios, { url: 'https://other.test/jsonapi/node/1' })
    expect(Object.keys(dumpHttpCache().content).sort()).toEqual([
      'https://drupal.test/jsonapi/node/1',
      'https://other.test/jsonapi/node/1',
    ])
  })

  test.each([
    [
      'the request is not one of a client with the cache on',
      { druxtCache: undefined },
    ],
    [
      'cache.content is off and the request names no area',
      { druxtCache: { options } },
    ],
    ['the method is not GET', { method: 'post' }],
    ['the response is not text', { responseType: 'arraybuffer' }],
    ['validateStatus refuses a 200', { validateStatus: () => false }],
    ['the request has basic auth', { auth: { username: 'a', password: 'b' } }],
  ])('goes to Drupal every time when %s', async (_, config) => {
    const axios = instance()
    cacheAxios(axios)
    await get(axios, config)
    await get(axios, config)
    expect(axios.adapter).toHaveBeenCalledTimes(2)
  })

  test('a binary request to a cached URL reads and writes no cached answer', async () => {
    const axios = instance()
    const bytes = Buffer.from([0, 1, 255])
    axios.adapter
      .mockResolvedValueOnce({
        status: 200,
        headers: { 'cache-control': 'public, max-age=300' },
        data: 'cached text',
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: { 'cache-control': 'public, max-age=300' },
        data: bytes,
      })
    cacheAxios(axios)

    expect((await get(axios, { responseType: 'text' })).data).toBe(
      'cached text',
    )
    expect((await get(axios, { responseType: 'arraybuffer' })).data).toBe(bytes)
    expect((await get(axios, { responseType: 'text' })).data).toBe(
      'cached text',
    )
    expect(axios.adapter).toHaveBeenCalledTimes(2)
  })

  test('an area keeps the response without cache.content', async () => {
    const axios = instance()
    cacheAxios(axios)
    await get(axios, { druxtCache: { options, area: 'menu' } })
    await get(axios, { druxtCache: { options, area: 'menu' } })
    expect(axios.adapter).toHaveBeenCalledTimes(1)
  })

  test("a request with a base URL of its own is not answered with the instance's", async () => {
    const axios = instance()
    // A newer Axios fills in the instance's base URL when getUri() gets none.
    axios.getUri = ({ url, baseURL = 'https://drupal.test' }) =>
      `${baseURL}${url}`
    cacheAxios(axios)
    await get(axios, { baseURL: 'https://drupal.test' })
    await get(axios, { baseURL: 'https://other.test' })
    expect(axios.adapter).toHaveBeenCalledTimes(2)
    expect(Object.keys(dumpHttpCache().content).sort()).toEqual([
      'https://drupal.test/jsonapi/node/1',
      'https://other.test/jsonapi/node/1',
    ])
  })

  test.each([
    ['a session cookie in a list', { cookie: ['_ga=1', 'SESS0123abc=1'] }],
    ['an Authorization header in a list', { authorization: ['Bearer token'] }],
  ])('%s is credentials', async (_, headers) => {
    const axios = instance()
    cacheAxios(axios)
    await get(axios)
    await get(axios, { headers })
    await get(axios, { headers })
    expect(axios.adapter).toHaveBeenCalledTimes(3)
  })

  test('a header with a list of values is read as one value', async () => {
    const axios = instance({
      headers: {
        'cache-control': 'public, max-age=300',
        vary: 'Accept-Language',
      },
    })
    cacheAxios(axios)
    await get(axios, { headers: { 'accept-language': ['en', 'es'] } })
    await get(axios, { headers: { 'accept-language': ['en', 'es'] } })
    await get(axios, { headers: { 'accept-language': ['es'] } })
    expect(axios.adapter).toHaveBeenCalledTimes(2)
  })

  test('a hit is a response Axios can settle', async () => {
    const axios = instance()
    cacheAxios(axios)
    const sent = await get(axios)
    const config = {
      method: 'get',
      url: '/jsonapi/node/1',
      baseURL: 'https://drupal.test/',
      headers: {},
      druxtCache,
    }
    const hit = await axios.defaults.adapter(config)
    expect(hit).toEqual({
      data: '{}',
      status: 200,
      statusText: 'OK',
      headers: expect.any(Object),
      config,
      entry: sent.entry,
    })
    // The headers Drupal sent, and how old the answer is.
    expect(hit.headers).toEqual({
      'cache-control': 'public, max-age=300',
      age: '0',
      date: expect.any(String),
    })
  })

  test('a hit has the Vary header Drupal sent', async () => {
    const axios = instance({
      headers: { 'cache-control': 'public, max-age=300', vary: 'Cookie' },
    })
    cacheAxios(axios)
    await get(axios)
    expect((await get(axios)).headers.vary).toBe('Cookie')
  })
})
