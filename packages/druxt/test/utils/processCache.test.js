/* global globalThis */
import { MAX_PARTITIONS, byteSize, configHasCredentials, hasCredentials, isProbe, parseCacheLifetime, processCache, requestVariant, resetProcessCache, runtime, sentVariant, watchCredentials } from '../../src/utils/processCache'

const axios = (common = {}) => ({ defaults: { headers: { common } } })

// An instance with request interceptors, kept as Axios keeps them. Axios runs
// the last one added first.
const intercepted = (...handlers) => {
  const list = handlers.map((h) => (typeof h === 'function' ? { fulfilled: h } : h))
  return {
    ...axios(),
    interceptors: { request: { handlers: list, forEach: (fn) => list.forEach((h) => h && fn(h)) } },
  }
}

describe('processCache', () => {
  const { isServer } = runtime
  beforeEach(() => {
    resetProcessCache()
    runtime.isServer = () => true
  })
  afterAll(() => { runtime.isServer = isServer })

  test('hasCredentials', () => {
    expect(hasCredentials(axios())).toBe(false)
    expect(hasCredentials(undefined)).toBe(false)
    expect(hasCredentials(axios({ Authorization: 'Bearer token' }))).toBe(true)
    expect(hasCredentials(axios({ authorization: 'Basic abc' }))).toBe(true)
    expect(hasCredentials(axios({ cookie: 'SESS0123456789abcdef0123456789abcdef=abc' }))).toBe(true)
    expect(hasCredentials(axios({ Cookie: '_ga=1; SSESS0123456789abcdef0123456789abcdef=abc' }))).toBe(true)
    // Analytics and consent cookies are not credentials.
    expect(hasCredentials(axios({ cookie: '_ga=GA1.2.3; cookie-agreed=2' }))).toBe(false)
    expect(hasCredentials({ defaults: { auth: { username: 'a', password: 'b' }, headers: { common: {} } } })).toBe(true)
    // A site can name its own session cookie.
    expect(hasCredentials(axios({ cookie: 'sid=abc' }), 'sid')).toBe(true)
  })

  test('hasCredentials - credentials a request interceptor adds count from the first call', () => {
    const bearer = (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } })
    const instance = intercepted(bearer)

    expect(hasCredentials(instance)).toBe(true)
    expect(processCache('index', { axios: instance })).toBeNull()
    // The probe runs on a copy: the instance's own defaults are left as they were.
    expect(instance.defaults.headers.common).toStrictEqual({})
  })

  test('hasCredentials - an interceptor that adds nothing leaves the cache on', () => {
    const seen = []
    const instance = intercepted((config) => { seen.push(isProbe(config)); config.headers['X-Trace'] = '1'; return config })

    expect(hasCredentials(instance)).toBe(false)
    expect(processCache('index', { axios: instance })).not.toBeNull()
    // The interceptor can tell a probe from a request.
    expect(seen).toStrictEqual([true, true])
    expect(instance.defaults.headers.common).toStrictEqual({})
  })

  test('hasCredentials - an interceptor the probe cannot run synchronously is left to the response', () => {
    let called = false
    const asyncInterceptor = async (config) => { called = true; return config }
    // An async function is not called at all, as running it may send requests.
    expect(hasCredentials(intercepted({ fulfilled: asyncInterceptor }))).toBe(false)
    // One that returns a promise is not waited for.
    expect(hasCredentials(intercepted((config) => Promise.resolve(config)))).toBe(false)
    // One that throws on the probe cannot say what it would add.
    expect(hasCredentials(intercepted(() => { throw new Error('no') }))).toBe(false)
    expect(called).toBe(false)
  })

  test('hasCredentials - the probe runs past an interceptor it skips', () => {
    const bearer = (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } })
    // Axios runs the last one added first: the async one, then bearer.
    expect(hasCredentials(intercepted(bearer, { fulfilled: async (config) => config }))).toBe(true)
  })

  // An instance with request interceptors, whose responses pass its watch.
  const watched = (...handlers) => {
    const instance = intercepted(...handlers)
    const responses = []
    instance.interceptors.response = { use: (ok, fail) => responses.push({ ok, fail }) }
    watchCredentials(instance)
    instance.respond = (headers = {}) => responses[0].ok({ config: { headers } })
    // A request Axios sent fails with `request`, and with `response` once Drupal answers.
    instance.fail = (headers = {}) => responses[0].fail({ config: { headers }, request: {} }).catch(() => {})
    // A request interceptor's rejection reaches the response handlers too, before anything is sent.
    instance.failBeforeSend = (headers = {}) => responses[0].fail({ config: { headers } }).catch(() => {})
    return instance
  }

  test('an @nuxtjs/auth-next refresh interceptor leaves the cache on once a response shows no credentials', () => {
    // auth-next adds an async request interceptor when $auth starts, on the
    // server too and whether or not anyone is signed in. Its token goes on the
    // defaults, which the cache reads already.
    const instance = watched(async (config) => config)
    expect(processCache('index', { axios: instance })).toBeNull()

    instance.respond()
    expect(processCache('index', { axios: instance })).not.toBeNull()

    instance.defaults.headers.common.Authorization = 'Bearer token'
    expect(processCache('index', { axios: instance })).toBeNull()
  })

  test('a token an async interceptor adds is never served a cached response', () => {
    // An anonymous request stores the page.
    processCache('content', { axios: axios() }).set('page', 'anonymous', 60)

    // The probe cannot run the interceptor, so the first request goes to Drupal, which shows the token.
    const instance = watched(async (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } }))
    expect(processCache('content', { axios: instance })).toBeNull()
    instance.respond({ Authorization: 'Bearer token' })
    expect(processCache('content', { axios: instance })).toBeNull()
  })

  test('an interceptor that returns a promise is treated as an async one', () => {
    const instance = watched((config) => Promise.resolve(config))
    expect(processCache('content', { axios: instance })).toBeNull()
    // A failed response shows the request as sent too.
    return instance.fail().then(() => {
      expect(processCache('content', { axios: instance })).not.toBeNull()
    })
  })

  test('an interceptor that fails before the request is sent leaves the cache withheld', async () => {
    // As an auth interceptor whose token refresh throws: the config it rejects with never went out.
    const instance = watched(async (config) => config)
    await instance.failBeforeSend()
    expect(processCache('content', { axios: instance })).toBeNull()

    // Credentials it shows still withhold the cache for good.
    const signed = watched(async (config) => config)
    await signed.failBeforeSend({ Authorization: 'Bearer token' })
    await signed.fail()
    expect(processCache('content', { axios: signed })).toBeNull()

    // A request that went out and failed shows the request as sent.
    await instance.fail()
    expect(processCache('content', { axios: instance })).not.toBeNull()
  })

  test('a session cookie pattern registered after a response withholds the cache until the next one', () => {
    // The interceptor adds a cookie only the second client's pattern names.
    const instance = watched(async (config) => ({ ...config, headers: { ...config.headers, Cookie: 'SITE_SESSION=abc' } }))
    instance.respond({ Cookie: 'SITE_SESSION=abc' })
    expect(processCache('content', { axios: instance })).not.toBeNull()

    // No response has been checked against the new pattern yet.
    watchCredentials(instance, 'SITE_SESSION')
    expect(processCache('content', { axios: instance, sessionCookie: 'SITE_SESSION' })).toBeNull()
    expect(processCache('content', { axios: instance })).toBeNull()

    instance.respond({ Cookie: 'SITE_SESSION=abc' })
    expect(processCache('content', { axios: instance, sessionCookie: 'SITE_SESSION' })).toBeNull()

    // A pattern the instance already watches changes nothing.
    const anonymous = watched(async (config) => config)
    anonymous.respond()
    watchCredentials(anonymous)
    expect(processCache('content', { axios: anonymous })).not.toBeNull()
    watchCredentials(anonymous, 'SITE_SESSION')
    expect(processCache('content', { axios: anonymous, sessionCookie: 'SITE_SESSION' })).toBeNull()
    anonymous.respond()
    expect(processCache('content', { axios: anonymous, sessionCookie: 'SITE_SESSION' })).not.toBeNull()
  })

  test('an interceptor the probe runs leaves the cache on from the first request', () => {
    expect(processCache('content', { axios: watched((config) => config) })).not.toBeNull()
  })

  test('an instance whose skipped interceptor has no watch never uses the cache', () => {
    expect(processCache('content', { axios: intercepted(async (config) => config) })).toBeNull()
  })

  test('hasCredentials - an interceptor whose runWhen declines is skipped', () => {
    const bearer = (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } })
    expect(hasCredentials(intercepted({ fulfilled: bearer, runWhen: () => false }))).toBe(false)
    expect(hasCredentials(intercepted({ fulfilled: bearer, runWhen: () => true }))).toBe(true)
  })

  test('hasCredentials - an interceptor setting headers as Axios 1 does', () => {
    // Axios 1 hands interceptors an AxiosHeaders object, with set() and friends.
    expect(hasCredentials(intercepted((config) => { config.headers.set('Authorization', 'Bearer token'); return config }))).toBe(true)
    expect(hasCredentials(intercepted((config) => { config.headers.setAuthorization('Bearer token'); return config }))).toBe(true)
    expect(hasCredentials(intercepted((config) => { config.headers.set({ Authorization: 'Bearer token' }); return config }))).toBe(true)
    const seen = []
    hasCredentials(intercepted((config) => { seen.push(config.headers.has('X-Trace'), config.headers.get('x-trace')); return config }))
    expect(seen).toStrictEqual([false, undefined])
  })

  test('hasCredentials - an interceptor reading and removing headers as Axios 1 does', () => {
    // A header an interceptor removes again is not sent, whatever its case.
    const removed = []
    expect(hasCredentials(intercepted((config) => {
      config.headers.setAuthorization('Bearer token')
      removed.push(config.headers.delete('authorization'), config.headers.delete('X-Missing'))
      return config
    }))).toBe(false)
    expect(removed).toStrictEqual([true, false])

    // One that only adds a token when none is set reads the probe's headers as a request's.
    const read = []
    expect(hasCredentials(intercepted((config) => {
      read.push(config.headers.hasAuthorization(), config.headers.getAuthorization())
      if (!config.headers.hasAuthorization()) config.headers.setAuthorization('Bearer token')
      read.push(config.headers.hasAuthorization(), config.headers.getAuthorization())
      return config
    }))).toBe(true)
    expect(read).toStrictEqual([false, undefined, true, 'Bearer token'])

    // toJSON() gives the headers alone, without the methods, as a logging interceptor would print them.
    const logged = []
    hasCredentials(intercepted((config) => {
      config.headers.setContentType('application/vnd.api+json')
      config.headers.setAccept('application/vnd.api+json')
      logged.push(config.headers.toJSON(), config.headers.getContentType(), config.headers.hasAccept(), config.headers.getAccept())
      logged.push(config.headers.toJSON() === config.headers)
      return config
    }))
    expect(logged[0]).toMatchObject({ 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json' })
    expect(Object.values(logged[0]).some((value) => typeof value === 'function')).toBe(false)
    // A copy, as Axios gives, so changing what it gives leaves the request alone.
    expect(logged.slice(1)).toStrictEqual(['application/vnd.api+json', true, 'application/vnd.api+json', false])
  })

  test('hasCredentials - the probe carries the request URL', () => {
    const jsonapiOnly = (config) => (config.url || '').startsWith('/jsonapi')
      ? { ...config, headers: { ...config.headers, Authorization: 'Bearer token' } }
      : config
    const instance = intercepted(jsonapiOnly)

    expect(hasCredentials(instance, undefined, '/jsonapi/node/page')).toBe(true)
    expect(hasCredentials(instance, undefined, '/elsewhere')).toBe(false)
    expect(processCache('content', { axios: instance, url: '/jsonapi/node/page' })).toBeNull()
  })

  test('hasCredentials - the probe leaves nested defaults alone', () => {
    const instance = intercepted((config) => {
      config.headers.Authorization = `Bearer ${config.params.access_token}`
      delete config.params.access_token
      return config
    })
    instance.defaults.params = { access_token: 'token' }

    expect(hasCredentials(instance)).toBe(true)
    expect(instance.defaults.params).toStrictEqual({ access_token: 'token' })
  })

  test('hasCredentials - runWhen is asked before any interceptor runs, in the order they were added', () => {
    const bearer = { fulfilled: (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } }), runWhen: (config) => !config.headers['X-Skip-Auth'] }
    const skip = (config) => ({ ...config, headers: { ...config.headers, 'X-Skip-Auth': '1' } })
    // Axios picks bearer on the config as it starts, then runs skip, then bearer.
    expect(hasCredentials(intercepted(bearer, skip))).toBe(true)
  })

  test('hasCredentials - only a runWhen of false skips an interceptor', () => {
    const bearer = (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } })
    expect(hasCredentials(intercepted({ fulfilled: bearer, runWhen: () => undefined }))).toBe(true)
  })

  test('hasCredentials - the probe flattens the default headers as Axios 1 does', () => {
    const bearer = { fulfilled: (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } }), runWhen: (config) => config.headers.get('Accept').includes('json') }
    const instance = intercepted(bearer)
    instance.defaults.headers = { common: { Accept: 'application/json, text/plain' }, get: { Accept: 'application/vnd.api+json' }, post: { 'Content-Type': 'text/plain' } }

    expect(hasCredentials(instance)).toBe(true)
    // A method's headers win over the common ones, and the instance's own win over both.
    let seen
    const flat = intercepted((config) => { seen = config.headers; return config })
    flat.defaults.headers = { common: { Accept: 'a', 'X-One': '1' }, get: { Accept: 'b' }, 'X-One': '2' }
    hasCredentials(flat)
    expect(seen.get('Accept')).toBe('b')
    expect(seen.get('X-One')).toBe('2')
    expect(seen.post).toBeUndefined()
    // Axios 0.x hands interceptors the common headers, and they stay for one that writes there.
    const older = intercepted((config) => { config.headers.common.Authorization = 'Bearer token'; return config })
    expect(hasCredentials(older)).toBe(true)
    expect(older.defaults.headers.common).toStrictEqual({})
  })

  test('hasCredentials - header names merge without regard to case, as Axios merges them', () => {
    const bearer = { fulfilled: (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } }), runWhen: (config) => config.headers.get('Accept') === 'application/json' }
    const instance = intercepted(bearer)
    instance.defaults.headers = { common: { Accept: 'text/plain' }, get: { accept: 'application/json' } }
    expect(hasCredentials(instance)).toBe(true)
    // With a warm entry, that instance is still refused the cache.
    processCache('index', { axios: axios() }).set('key', 'anonymous', 60)
    expect(processCache('index', { axios: instance })).toBeNull()
  })

  test('hasCredentials - a header keeps its first spelling, and a false value stays', () => {
    let seen
    const instance = intercepted((config) => { seen = config.headers; return config })
    instance.defaults.headers = { common: { Accept: 'text/plain', 'X-Public': false }, get: { accept: 'application/json', 'x-public': 'yes' } }
    hasCredentials(instance)
    // As AxiosHeaders sets them: the first name is kept with the later value, and false is not replaced.
    expect(seen.Accept).toBe('application/json')
    expect(seen.accept).toBeUndefined()
    expect(seen.get('X-Public')).toBe(false)
  })

  test('hasCredentials - a runWhen that throws on the probe never fails the request', () => {
    const bearer = (config) => ({ ...config, headers: { ...config.headers, Authorization: 'Bearer token' } })
    const instance = intercepted({ fulfilled: bearer, runWhen: () => { throw new Error('probe') } })
    expect(() => hasCredentials(instance)).not.toThrow()
    expect(hasCredentials(instance)).toBe(true)
  })

  test('parseCacheLifetime reads Cache-Control as a shared cache', () => {
    expect(parseCacheLifetime(undefined)).toBe(0)
    expect(parseCacheLifetime({})).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300' })).toBe(300)
    expect(parseCacheLifetime({ 'Cache-Control': 'public, max-age=300' })).toBe(300)
    // Drupal's default when the page cache max-age is 0.
    expect(parseCacheLifetime({ 'cache-control': 'max-age=0, no-cache, must-revalidate' })).toBe(0)
    // What Drupal forces on every response to a signed-in request, whatever the max-age.
    expect(parseCacheLifetime({ 'cache-control': 'no-cache, must-revalidate' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'no-cache' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300, no-store' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'private, max-age=300' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public' })).toBe(0)
    // A shared cache prefers s-maxage.
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300, s-maxage=60' })).toBe(60)
    // Time already spent in a cache in front of Drupal is taken off.
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', age: '100' })).toBe(200)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', age: '400' })).toBe(0)
    // The Date header is not an age: Drupal's page cache serves a stored
    // response with its original Date and no Age, for as long as it holds it.
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(Date.parse('Sun, 27 Sep 2026 10:00:00 GMT'))
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', date: 'Sun, 27 Sep 2026 09:00:00 GMT' })).toBe(300)
    now.mockRestore()
    // A value that is not all digits is not a lifetime, however it starts.
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300abc' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age="300"' })).toBe(0)
    // An s-maxage that is present but unusable makes the response stale for a shared cache.
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300, s-maxage=invalid' })).toBe(0)
    // Drupal varies every cacheable response on Cookie, which the credentials gate
    // already accounts for. A variation on anything else cannot be told apart.
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', vary: 'Cookie' })).toBe(300)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', Vary: 'Cookie, Accept-Encoding' })).toBe(300)
    // A Druxt backend's consumers module varies every response by X-Consumer-ID.
    expect(parseCacheLifetime({ 'cache-control': 'max-age=300, public', vary: 'Cookie, X-Consumer-ID' })).toBe(300)
    // Drupal's CORS adds Origin to every response while it is on; the site's server never sends one.
    expect(parseCacheLifetime({ 'cache-control': 'max-age=300, public', vary: 'Cookie, Accept-Encoding, Origin' })).toBe(300)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', vary: 'Accept-Language' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', vary: 'Cookie, Accept-Language' })).toBe(0)
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', vary: '*' })).toBe(0)
    // A header present under two spellings of its name is read as one list.
    expect(parseCacheLifetime({ 'cache-control': 'public, max-age=300', vary: 'Cookie', Vary: 'Accept-Language' })).toBe(0)
  })

  test('refused in a browser or with credentials', () => {
    expect(processCache('index', { axios: axios() })).not.toBe(null)
    expect(processCache('index', { axios: axios({ Authorization: 'Bearer token' }) })).toBe(null)
    runtime.isServer = () => false
    expect(processCache('index', { axios: axios() })).toBe(null)
  })

  test('refused to an instance that sends an Origin', async () => {
    // Drupal varies by Origin, and the key doesn't hold one, so a client sending one would share the no-origin entries.
    expect(processCache('index', { axios: axios({ Origin: 'https://example.com' }) })).toBe(null)
    expect(processCache('index', { axios: { defaults: { headers: { get: { origin: 'https://example.com' } } } } })).toBe(null)
    expect(configHasCredentials({ headers: { Origin: 'https://example.com' } })).toBe(true)
    // Axios takes an array for a header value too.
    expect(processCache('index', { axios: axios({ Origin: ['https://example.com'] }) })).toBe(null)
    expect(hasCredentials(axios({ Authorization: ['Bearer token'] }))).toBe(true)
    expect(hasCredentials(axios({ Cookie: ['_ga=1', 'SESS0123456789abcdef0123456789abcdef=abc'] }))).toBe(true)
    expect(hasCredentials(axios({ Origin: [] }))).toBe(false)

    // One added by an interceptor shows in the config as sent.
    const handlers = []
    const instance = { ...axios(), interceptors: { response: { use: (ok, fail) => handlers.push({ ok, fail }) } } }
    watchCredentials(instance)
    handlers[0].ok({ config: { headers: { Origin: 'https://example.com' } } })
    expect(processCache('index', { axios: instance })).toBe(null)
  })

  test('shares values between handles in the same scope only', () => {
    const one = processCache('index', { axios: axios() })
    const two = processCache('index', { axios: axios() })
    const menu = processCache('menu', { axios: axios() })
    one.set('key', { a: 1 }, 300)
    expect(two.get('key')).toStrictEqual({ a: 1 })
    expect(menu.get('key')).toBe(undefined)
  })

  test('a client sending X-Consumer-ID keeps entries of its own', () => {
    const one = processCache('index', { axios: axios({ 'X-Consumer-ID': 'one' }) })
    const same = processCache('index', { axios: axios({ 'x-consumer-id': 'one' }) })
    const two = processCache('index', { axios: axios({ 'X-Consumer-ID': 'two' }) })
    const none = processCache('index', { axios: axios() })
    one.set('key', 'for one', 300)
    expect(same.get('key')).toBe('for one')
    expect(two.get('key')).toBe(undefined)
    expect(none.get('key')).toBe(undefined)
    // A header set for GET requests alone counts the same way.
    processCache('index', { axios: { defaults: { headers: { get: { 'X-Consumer-ID': 'two' } } } } }).set('key', 'for two', 300)
    expect(two.get('key')).toBe('for two')
    // Emptying the scope empties every consumer's entries in it.
    resetProcessCache('index')
    expect(processCache('index', { axios: axios({ 'X-Consumer-ID': 'one' }) }).get('key')).toBe(undefined)
    expect(processCache('index', { axios: axios({ 'X-Consumer-ID': 'two' }) }).get('key')).toBe(undefined)
  })

  test('an entry lives for its own lifetime, and a lifetime of 0 stores nothing', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const cache = processCache('index', { axios: axios() })
    cache.set('long', 'value', 300)
    cache.set('short', 'value', 60)
    expect(cache.set('none', 'value', 0)).toBe('value')
    expect(cache.get('none')).toBe(undefined)
    // A response that may not be kept also removes what an earlier one stored.
    cache.set('replaced', 'earlier', 300)
    cache.set('replaced', 'later', 0)
    expect(cache.get('replaced')).toBe(undefined)
    now.mockReturnValue(1000 + 61 * 1000)
    expect(cache.get('short')).toBe(undefined)
    expect(cache.get('long')).toBe('value')
    now.mockReturnValue(1000 + 301 * 1000)
    expect(cache.get('long')).toBe(undefined)
    now.mockRestore()
  })

  test('a ttl that is not a number keeps nothing', () => {
    // `Number(undefined)`, as a site reading the ttl from an unset variable.
    processCache('index', { axios: axios(), ttl: NaN }).set('key', 'value', 300)
    expect(processCache('index', { axios: axios() }).get('key')).toBe(undefined)
  })

  test('a ttl of 0 keeps nothing and reads nothing', () => {
    processCache('index', { axios: axios(), ttl: 0 }).set('key', 'value', 300)
    expect(processCache('index', { axios: axios() }).get('key')).toBe(undefined)
    processCache('index', { axios: axios() }).set('key', 'value', 300)
    expect(processCache('index', { axios: axios(), ttl: 0 }).get('key')).toBe(undefined)
    expect(processCache('index', { axios: axios() }).get('key')).toBe('value')
  })

  test('the ttl caps an entry, for the writer and the reader, and never extends one', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    processCache('index', { axios: axios(), ttl: 60 }).set('capped', 'value', 300)
    processCache('index', { axios: axios(), ttl: 600 }).set('short', 'value', 30)
    processCache('index', { axios: axios() }).set('uncapped', 'value', 300)
    now.mockReturnValue(1000 + 61 * 1000)
    expect(processCache('index', { axios: axios() }).get('capped')).toBe(undefined)
    expect(processCache('index', { axios: axios() }).get('short')).toBe(undefined)
    expect(processCache('index', { axios: axios(), ttl: 60 }).get('uncapped')).toBe(undefined)
    expect(processCache('index', { axios: axios() }).get('uncapped')).toBe('value')
    now.mockRestore()
  })

  test('one cache per process, whichever copy of the module wrote it', () => {
    processCache('index', { axios: axios() }).set('key', 'value', 300)
    let copy
    jest.isolateModules(() => { copy = require('../../src/utils/processCache') })
    copy.runtime.isServer = () => true
    expect(copy.processCache('index', { axios: axios() }).get('key')).toBe('value')

    // The generation is shared, so a clear through the copy refuses an older handle's write.
    const before = processCache('index', { axios: axios() })
    copy.resetProcessCache()
    processCache('index', { axios: axios() }).set('later', 'fetched before the clear', 300, before.generation)
    expect(processCache('index', { axios: axios() }).get('later')).toBe(undefined)
  })

  test('configHasCredentials reads the config as sent', () => {
    expect(configHasCredentials(undefined)).toBe(false)
    expect(configHasCredentials({ headers: { Accept: 'application/json' } })).toBe(false)
    expect(configHasCredentials({ headers: { Authorization: 'Bearer token' } })).toBe(true)
    expect(configHasCredentials({ headers: { common: { Authorization: 'Bearer token' } } })).toBe(true)
    expect(configHasCredentials({ headers: { Cookie: 'SESS0123456789abcdef0123456789abcdef=abc' } })).toBe(true)
    expect(configHasCredentials({ auth: { username: 'a', password: 'b' }, headers: {} })).toBe(true)
  })

  test('an instance seen sending credentials is refused from then on', async () => {
    const handlers = []
    const instance = { ...axios(), interceptors: { response: { use: (ok, fail) => handlers.push({ ok, fail }) } } }
    watchCredentials(instance)
    watchCredentials(instance)
    expect(handlers.length).toBe(1)
    expect(processCache('menu', { axios: instance })).not.toBe(null)

    // A response whose request left without credentials changes nothing.
    const plain = { config: { headers: {} } }
    expect(handlers[0].ok(plain)).toBe(plain)
    expect(processCache('menu', { axios: instance })).not.toBe(null)

    // A token added by an interceptor shows in the config as sent, on success or failure.
    const failed = { config: { headers: { Authorization: 'Bearer token' } } }
    await expect(handlers[0].fail(failed)).rejects.toBe(failed)
    expect(processCache('menu', { axios: instance })).toBe(null)

    // An instance without interceptors is left alone.
    expect(() => watchCredentials({ defaults: {} })).not.toThrow()
  })

  test('a value fetched before a clear is not stored after it', () => {
    const before = processCache('menu')
    const since = before.generation

    // The clear lands while the request is in flight.
    resetProcessCache()
    const after = processCache('menu')
    expect(after.generation).not.toBe(since)

    after.set('key', 'fetched before the clear', 300, since)
    expect(after.get('key')).toBeUndefined()

    // A value fetched after it is stored, and a caller that reports no
    // generation is stored as before.
    after.set('key', 'fetched after the clear', 300, after.generation)
    expect(after.get('key')).toBe('fetched after the clear')
    after.set('other', 'no generation reported', 300)
    expect(after.get('other')).toBe('no generation reported')
  })

  test('a shared instance is watched for every session cookie registered on it', () => {
    const handlers = []
    const instance = { ...axios(), interceptors: { response: { use: (ok, fail) => handlers.push({ ok, fail }) } } }

    // Each client sharing the instance registers its own session cookie name.
    watchCredentials(instance, 'FIRST[0-9a-f]+')
    watchCredentials(instance, 'SECOND[0-9a-f]+')
    expect(handlers.length).toBe(1)
    expect(processCache('menu', { axios: instance })).not.toBe(null)

    // A cookie only the second client would recognise still refuses the cache.
    const response = { config: { headers: { cookie: 'SECOND0f=1' } } }
    expect(handlers[0].ok(response)).toBe(response)
    expect(processCache('menu', { axios: instance })).toBe(null)
  })

  // Each value below is a string, which counts as its length against maxSize.
  test('a scope keeps at most maxSize, dropping the least recently used', () => {
    const cache = processCache('bounded', { axios: axios(), maxSize: 8 })
    cache.set('a', 'aaaa', 60)
    cache.set('b', 'bbbb', 60)
    // Reading a makes b the oldest.
    expect(cache.get('a')).toBe('aaaa')
    cache.set('c', 'cccc', 60)
    expect(cache.get('b')).toBe(undefined)
    expect(cache.get('a')).toBe('aaaa')
    expect(cache.get('c')).toBe('cccc')

    // Writing a key again replaces its size rather than adding to it.
    cache.set('a', 'aa', 60)
    cache.set('d', 'dd', 60)
    expect(cache.get('a')).toBe('aa')
    expect(cache.get('c')).toBe('cccc')
    expect(cache.get('d')).toBe('dd')

    // One large value pushes out as many older ones as it needs.
    cache.set('e', 'eeeeeeee', 60)
    expect([cache.get('a'), cache.get('c'), cache.get('d')]).toStrictEqual([undefined, undefined, undefined])
    expect(cache.get('e')).toBe('eeeeeeee')
  })

  test('a value larger than maxSize is not stored and leaves the scope as it was', () => {
    const cache = processCache('bounded', { axios: axios(), maxSize: 4 })
    cache.set('a', 'aaaa', 60)
    cache.set('big', 'bbbbb', 60)
    expect(cache.get('big')).toBe(undefined)
    expect(cache.get('a')).toBe('aaaa')
  })

  test('values are measured by their JSON unless sizeOf is given', () => {
    const json = processCache('bounded', { axios: axios(), maxSize: 10 })
    // {"n":1} is 7 characters, so a second one does not fit beside it.
    json.set('a', { n: 1 }, 60)
    json.set('b', { n: 2 }, 60)
    expect(json.get('a')).toBe(undefined)
    expect(json.get('b')).toStrictEqual({ n: 2 })

    resetProcessCache()
    const measured = processCache('bounded', { axios: axios(), maxSize: 10, sizeOf: (value) => value.size })
    measured.set('a', { size: 5 }, 60)
    measured.set('b', { size: 5 }, 60)
    expect(measured.get('a')).toStrictEqual({ size: 5 })
    expect(measured.get('b')).toStrictEqual({ size: 5 })
  })

  test('expired entries go before live ones when a scope is full', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const cache = processCache('bounded', { axios: axios(), maxSize: 8 })
    cache.set('live', 'llll', 600)
    cache.set('short', 'ssss', 10)
    now.mockReturnValue(1000 + 20 * 1000)
    // The oldest entry is live, the newer one has expired, so the expired one goes.
    cache.set('new', 'nnnn', 600)
    expect(cache.get('live')).toBe('llll')
    expect(cache.get('new')).toBe('nnnn')
    now.mockRestore()
  })

  test('an entry that expires after a sweep still goes before a live one', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(0)
    const cache = processCache('bounded', { axios: axios(), maxSize: 12 })
    cache.set('first', 'dddd', 600)
    cache.set('live', 'llll', 600)
    cache.set('short', 'ssss', 1)
    // Over the limit: nothing has expired, so the least recently used goes.
    cache.set('third', 'tttt', 600)
    expect(cache.get('first')).toBe(undefined)

    // Over it again, one write later, with `short` expired by now.
    now.mockReturnValue(2000)
    cache.set('fourth', 'uuuu', 600)
    expect(cache.get('live')).toBe('llll')
    expect(cache.get('third')).toBe('tttt')
    expect(cache.get('fourth')).toBe('uuuu')
    now.mockRestore()
  })

  test('each overflow removes what has expired since the last one', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(0)
    const cache = processCache('bounded', { axios: axios(), maxSize: 12 })
    cache.set('live', 'llll', 600)
    cache.set('brief', 'bbbb', 1)
    cache.set('short', 'ssss', 5)

    // The first overflow sweeps `brief`, which leaves room, so nothing live goes.
    now.mockReturnValue(2000)
    cache.set('third', 'tttt', 600)
    expect(cache.get('brief')).toBe(undefined)
    expect(cache.get('short')).toBe('ssss')

    // The second, after that sweep, sweeps `short` rather than evict `live`, the least recently used.
    now.mockReturnValue(6000)
    cache.set('fourth', 'uuuu', 600)
    expect(cache.get('live')).toBe('llll')
    expect(cache.get('third')).toBe('tttt')
    expect(cache.get('fourth')).toBe('uuuu')
    now.mockRestore()
  })

  test('an expired entry is removed when it is read, and its size with it', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const cache = processCache('bounded', { axios: axios(), maxSize: 8 })
    cache.set('a', 'aaaa', 10)
    cache.set('b', 'bbbb', 600)
    now.mockReturnValue(1000 + 11 * 1000)
    expect(cache.get('a')).toBe(undefined)
    // The room a held is free again, so a later entry is stored without evicting b.
    cache.set('c', 'cccc', 600)
    expect(cache.get('b')).toBe('bbbb')
    expect(cache.get('c')).toBe('cccc')
    now.mockRestore()
  })

  test('sizes are UTF-8 bytes', () => {
    expect([byteSize(''), byteSize('a'), byteSize('é'), byteSize('€'), byteSize('😀')]).toStrictEqual([0, 1, 2, 3, 4])
    expect(byteSize('a€😀é')).toBe(Buffer.byteLength('a€😀é'))

    // 'éé' is four bytes, so it fills a limit of four, and 'ééé' does not fit.
    const cache = processCache('bounded', { axios: axios(), maxSize: 4 })
    cache.set('a', 'éé', 60)
    expect(cache.get('a')).toBe('éé')
    cache.set('b', 'ééé', 60)
    expect(cache.get('b')).toBe(undefined)
    expect(cache.get('a')).toBe('éé')
  })

  test('a value JSON cannot hold is kept and counts for nothing', () => {
    const cache = processCache('bounded', { axios: axios(), maxSize: 4 })
    const circular = {}
    circular.self = circular
    const handler = () => {}
    cache.set('circular', circular, 60)
    // JSON.stringify gives undefined for a function.
    cache.set('handler', handler, 60)
    cache.set('a', 'aaaa', 60)
    expect(cache.get('circular')).toBe(circular)
    expect(cache.get('handler')).toBe(handler)
    expect(cache.get('a')).toBe('aaaa')
  })

  test('without maxSize a scope is unbounded', () => {
    const cache = processCache('unbounded', { axios: axios() })
    for (let i = 0; i < 50; i++) cache.set(String(i), 'x'.repeat(1000), 60)
    expect(cache.get('0')).toBe('x'.repeat(1000))
    expect(cache.get('49')).toBe('x'.repeat(1000))
  })

  test('a clear empties the sizes with the entries', () => {
    const cache = () => processCache('bounded', { axios: axios(), maxSize: 8 })
    cache().set('a', 'aaaaaaaa', 60)
    resetProcessCache()
    cache().set('b', 'bbbbbbbb', 60)
    expect(cache().get('b')).toBe('bbbbbbbb')
  })
})

describe('processCache - maxSize across a scope', () => {
  const { isServer } = runtime
  // A handle for a consumer of the test scope, measuring a value by its length.
  const handle = (consumer, maxSize = 100) => processCache('test', {
    axios: axios({ 'x-consumer-id': consumer }),
    maxSize,
    sizeOf: (value) => String(value).length,
  })
  // The bytes and partitions the test scope holds, read from the store the process keeps on globalThis.
  const stored = () => {
    const consumers = globalThis[Symbol.for('druxt.processCache')].get('test')
    const size = Symbol.for('druxt.processCacheSize')
    return {
      bytes: [...(consumers || new Map()).values()].reduce((sum, entries) => sum + (entries[size] || 0), 0),
      partitions: (consumers || new Map()).size,
    }
  }
  beforeEach(() => {
    resetProcessCache()
    runtime.isServer = () => true
  })
  afterAll(() => { runtime.isServer = isServer })

  test('never holds more than maxSize across the scope, however many consumers write to it', () => {
    for (let i = 0; i < MAX_PARTITIONS * 2; i++) {
      handle(`c${i % MAX_PARTITIONS}`).set(`k${i}`, 'x'.repeat(30), 300)
      expect(stored().bytes).toBeLessThanOrEqual(100)
    }
    // Only the last values written still fit, and everything older went, whichever consumer wrote it.
    const last = MAX_PARTITIONS * 2 - 1
    expect([last - 3, last - 2, last - 1, last].map((i) => !!handle(`c${i % MAX_PARTITIONS}`).get(`k${i}`)))
      .toStrictEqual([false, true, true, true])
  })

  test('evicts the least recently used entry of the scope, whichever partition holds it', () => {
    handle('c0').set('a', 'x'.repeat(40), 300)
    handle('c1').set('b', 'x'.repeat(40), 300)
    handle('c0').set('c', 'x'.repeat(10), 300)
    // b is read after a, so a is the scope's least recently used, though c1 makes the write that does not fit.
    expect(handle('c1').get('b')).toBeDefined()
    handle('c1').set('d', 'x'.repeat(40), 300)
    expect(handle('c0').get('a')).toBeUndefined()
    expect(handle('c0').get('c')).toBeDefined()
    expect(handle('c1').get('b')).toBeDefined()
    expect(handle('c1').get('d')).toBeDefined()
    expect(stored().bytes).toBe(90)
  })

  test('evicts an expired entry of any partition before a live one', () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    handle('c0').set('live', 'x'.repeat(40), 300)
    handle('c1').set('short', 'x'.repeat(40), 1)
    now.mockReturnValue(2500)
    // live is the least recently used, but short has expired, so short goes.
    handle('c2').set('new', 'x'.repeat(40), 300)
    expect(handle('c0').get('live')).toBeDefined()
    expect(handle('c2').get('new')).toBeDefined()
    expect(stored()).toStrictEqual({ bytes: 80, partitions: 2 })
    now.mockRestore()
  })

  test('drops a partition once eviction empties it, and it no longer counts towards MAX_PARTITIONS', () => {
    handle('c0').set('key', 'x'.repeat(60), 300)
    handle('c1').set('key', 'x'.repeat(60), 300)
    expect(stored().partitions).toBe(1)
    // A read of the emptied consumer doesn't make a partition, so it cannot push c1 out below.
    expect(handle('c0').get('key')).toBeUndefined()
    for (let i = 2; i <= MAX_PARTITIONS; i++) handle(`c${i}`).set('key', 'x', 300)
    expect(stored().partitions).toBe(MAX_PARTITIONS)
    expect(handle('c1').get('key')).toBeDefined()
  })

  test('past MAX_PARTITIONS, a new partition evicts the least recently used one, entries and all', () => {
    for (let i = 0; i < MAX_PARTITIONS; i++) handle(`c${i}`).set('key', 'x', 300)
    // A read of c0 makes c1 the least recently used.
    expect(handle('c0').get('key')).toBeDefined()
    handle('new').set('key', 'x', 300)
    expect(stored()).toStrictEqual({ bytes: MAX_PARTITIONS, partitions: MAX_PARTITIONS })
    expect(handle('c1').get('key')).toBeUndefined()
    expect(handle('c0').get('key')).toBeDefined()
    expect(handle('new').get('key')).toBeDefined()
  })

  test('drops a partition once a value that may not be kept empties it', () => {
    handle('c0').set('key', 'value', 300)
    handle('c1').set('key', 'value', 300)
    handle('c0').set('key', 'value', 0)
    expect(stored()).toStrictEqual({ bytes: 5, partitions: 1 })
  })

  test('stores no value larger than maxSize, evicts nothing for it, and makes no partition', () => {
    const small = (consumer) => handle(consumer, 10)
    small('c0').set('a', 'aaaaa', 300)
    small('c1').set('big', 'x'.repeat(11), 300)
    expect(small('c0').get('a')).toBe('aaaaa')
    expect(stored()).toStrictEqual({ bytes: 5, partitions: 1 })
    // The earlier answer under the key still goes, so the cache follows Drupal's latest answer.
    small('c0').set('a', 'x'.repeat(11), 300)
    expect(small('c0').get('a')).toBeUndefined()
    expect(stored()).toStrictEqual({ bytes: 0, partitions: 0 })
  })

  test('applies each scope\'s limit separately', () => {
    handle('c0').set('a', 'x'.repeat(60), 300)
    processCache('other', { axios: axios({ 'x-consumer-id': 'c0' }), maxSize: 100, sizeOf: (value) => String(value).length }).set('a', 'x'.repeat(60), 300)
    expect(handle('c0').get('a')).toBeDefined()
    expect(processCache('other', { axios: axios({ 'x-consumer-id': 'c0' }) }).get('a')).toBeDefined()
  })
})

describe('processCache - vary', () => {
  const { isServer } = runtime
  const language = (value, vary = ['Accept-Language']) => processCache('vary', {
    axios: axios(value === undefined ? {} : { 'Accept-Language': value }),
    vary,
  })
  beforeEach(() => {
    resetProcessCache()
    runtime.isServer = () => true
  })
  afterAll(() => { runtime.isServer = isServer })

  test('keeps entries apart for clients that send a listed header differently', () => {
    language('es').set('key', 'es', 60)
    expect(language('en').get('key')).toBe(undefined)
    expect(language('es').get('key')).toBe('es')
  })

  test('shares entries for a header the site does not list', () => {
    language('es', []).set('key', 'es', 60)
    expect(language('en', []).get('key')).toBe('es')
  })

  test('shares entries for values that differ only in case and spacing', () => {
    language('es-ES,  es;q=0.9').set('key', 'es', 60)
    expect(language('ES-es, es;Q=0.9').get('key')).toBe('es')
  })

  test('a listed header the client does not send adds nothing', () => {
    language(undefined).set('key', 'none', 60)
    expect(processCache('vary', { axios: axios() }).get('key')).toBe('none')
  })

  test('names a header in any case, wherever Axios holds it', () => {
    processCache('vary', { axios: { defaults: { headers: { get: { 'accept-language': 'es' } } } }, vary: ['ACCEPT-LANGUAGE'] }).set('key', 'es', 60)
    expect(language('es').get('key')).toBe('es')
    expect(language('en').get('key')).toBe(undefined)
  })

  test('keeps a consumer\'s entries apart as before', () => {
    processCache('vary', { axios: axios({ 'X-Consumer-ID': 'one', 'Accept-Language': 'es' }), vary: ['Accept-Language'] }).set('key', 'one', 60)
    expect(language('es').get('key')).toBe(undefined)
  })

  test('a header a request interceptor sets keeps entries apart too', () => {
    const sets = (value) => processCache('vary', {
      axios: intercepted((config) => ({ ...config, headers: { ...config.headers, 'Accept-Language': value } })),
      vary: ['Accept-Language'],
    })
    sets('es').set('key', 'es', 60)
    expect(sets('en').get('key')).toBe(undefined)
    expect(sets('es').get('key')).toBe('es')
    // The same partition as a client whose defaults send it.
    expect(language('es').get('key')).toBe('es')
  })

  test('a header an interceptor sets among the common ones keeps entries apart too', () => {
    // Axios 0.x hands interceptors the headers with their `common` map, and merges it in as the request leaves.
    const sets = (value) => processCache('vary', {
      axios: intercepted((config) => { config.headers.common['Accept-Language'] = value; return config }),
      vary: ['Accept-Language'],
    })
    sets('es').set('key', 'es', 60)
    expect(sets('en').get('key')).toBe(undefined)
    expect(sets('es').get('key')).toBe('es')
    expect(language('es').get('key')).toBe('es')
  })

  test('a default an interceptor changes among the common ones turns the cache off, as either may be sent', () => {
    // Axios 0.x sends the changed common value, unless the interceptor also set the header on the request to the
    // value it had, which the probe can't tell from the copy it started with. Axios 1 sends the default.
    const changes = (also) => ({
      ...intercepted((config) => {
        config.headers.common['Accept-Language'] = 'es'
        if (also) config.headers['Accept-Language'] = also
        return config
      }),
      defaults: { headers: { common: { 'Accept-Language': 'en' } } },
    })
    expect(processCache('vary', { axios: changes(), vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: changes('en'), vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: changes() })).not.toBeNull()

    // A default held as an array is compared by its values.
    const listed = {
      ...intercepted((config) => { config.headers.common['Accept-Language'] = 'es'; return config }),
      defaults: { headers: { common: { 'Accept-Language': ['en'] } } },
    }
    expect(processCache('vary', { axios: listed, vary: ['Accept-Language'] })).toBeNull()
    const untouched = { ...intercepted((config) => config), defaults: { headers: { common: { 'Accept-Language': ['en'] } } } }
    expect(processCache('vary', { axios: untouched, vary: ['Accept-Language'] })).not.toBeNull()

    // A header set on the request to another value is the one sent, whatever the common one became.
    processCache('vary', { axios: changes('de'), vary: ['Accept-Language'] }).set('key', 'de', 60)
    expect(language('de').get('key')).toBe('de')
    expect(language('es').get('key')).toBe(undefined)
  })

  test('a listed header an interceptor adds under a second spelling turns the cache off', () => {
    // Axios 1 sends the later spelling, and the browser adapter of Axios 0.x sends both values.
    const again = (value) => ({
      ...intercepted((config) => { config.headers['accept-language'] = value; return config }),
      defaults: { headers: { common: { 'Accept-Language': 'en' } } },
    })
    expect(processCache('vary', { axios: again('es'), vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: again('es') })).not.toBeNull()

    // The same value under both spellings is that value.
    processCache('vary', { axios: again('en'), vary: ['Accept-Language'] }).set('key', 'en', 60)
    expect(language('en').get('key')).toBe('en')
  })

  test('a default an interceptor deletes from the request alone turns the cache off, as it may still be sent', () => {
    // Axios 0.x merges the common map in after the interceptors, so the default is sent. Axios 1 sends none.
    const deletes = (common) => ({
      ...intercepted((config) => {
        delete config.headers['Accept-Language']
        if (common) delete config.headers.common['Accept-Language']
        return config
      }),
      defaults: { headers: { common: { 'Accept-Language': 'en' } } },
    })
    expect(processCache('vary', { axios: deletes(), vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: deletes() })).not.toBeNull()

    // Deleted from both, it is sent by neither version.
    processCache('vary', { axios: deletes(true), vary: ['Accept-Language'] }).set('key', 'none', 60)
    expect(language().get('key')).toBe('none')
    expect(language('en').get('key')).toBe(undefined)
  })

  test('an interceptor the probe cannot run turns the cache off for a site that lists headers', () => {
    const instance = intercepted({ fulfilled: async (config) => config })
    const responses = []
    instance.interceptors.response = { use: (ok) => responses.push(ok) }
    watchCredentials(instance)
    // Until a response shows the request went out without credentials, the cache is off whatever the site lists.
    expect(processCache('vary', { axios: instance })).toBeNull()

    // After it, the interceptor may still set a listed header, and the probe can't say to what.
    responses[0]({ config: { headers: {} } })
    expect(processCache('vary', { axios: instance, vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: instance, vary: [] })).not.toBeNull()
    expect(processCache('vary', { axios: instance })).not.toBeNull()
  })

  test('a header sent as an array is a value, not an absent header', () => {
    const list = (value) => processCache('vary', { axios: axios({ 'Accept-Language': value }), vary: ['Accept-Language'] })
    list(['es']).set('key', 'es', 60)
    expect(list(['en']).get('key')).toBe(undefined)
    expect(processCache('vary', { axios: axios(), vary: ['Accept-Language'] }).get('key')).toBe(undefined)
    expect(list(['es']).get('key')).toBe('es')
    // One value in an array is the value alone.
    expect(language('es').get('key')).toBe('es')
  })

  test('a header a GET override turns off is not sent, so it adds nothing', () => {
    const off = (value) => processCache('vary', {
      axios: { defaults: { headers: { common: { 'Accept-Language': 'es' }, get: { 'Accept-Language': value } } } },
      vary: ['Accept-Language'],
    })
    for (const value of [false, null]) {
      resetProcessCache()
      off(value).set('key', 'none', 60)
      expect(language('es').get('key')).toBe(undefined)
      expect(language(undefined).get('key')).toBe('none')
    }
  })

  test('a value keeps its case, apart from a header whose values HTTP compares without it', () => {
    const variant = (value) => processCache('vary', { axios: axios({ 'X-Variant': value }), vary: ['X-Variant'] })
    variant('Blue').set('key', 'Blue', 60)
    expect(variant('blue').get('key')).toBe(undefined)
    expect(variant(' Blue ').get('key')).toBe('Blue')

    // A language range is compared without regard to case.
    language('es-ES').set('key', 'es', 60)
    expect(language('ES-es').get('key')).toBe('es')

    // A media type's parameter may not be, nor the spacing inside a quoted one.
    const accept = (value) => processCache('vary', { axios: axios({ Accept: value }), vary: ['Accept'] })
    accept('application/example;variant=Blue').set('key', 'Blue', 60)
    expect(accept('application/example;variant=blue').get('key')).toBe(undefined)
    accept('application/example;title="a  b"').set('key', 'two spaces', 60)
    expect(accept('application/example;title="a b"').get('key')).toBe(undefined)
  })

  test('a header a request transform sets is the one that counts', () => {
    // Axios runs request transforms after the interceptors, with the headers to change. A site's own may have any
    // name, Axios's included.
    function transformRequest (data, headers) { headers['Accept-Language'] = 'es'; return data }
    const transformed = { defaults: { headers: { common: { 'Accept-Language': 'en' } }, transformRequest: [transformRequest] } }
    processCache('vary', { axios: transformed, vary: ['Accept-Language'] }).set('key', 'es', 60)
    expect(language('en').get('key')).toBe(undefined)
    expect(language('es').get('key')).toBe('es')

    // One a request interceptor adds counts too.
    const added = {
      ...intercepted((config) => ({ ...config, transformRequest: [transformRequest] })),
      defaults: { headers: { common: { 'Accept-Language': 'en' } } },
    }
    expect(processCache('vary', { axios: added, vary: ['Accept-Language'] }).get('key')).toBe('es')
  })

  test('an Axios instance with its own request transform is cached', () => {
    const real = jest.requireActual('axios').create({ headers: { common: { 'Accept-Language': 'es' } } })
    expect(real.defaults.transformRequest.length).toBeGreaterThan(0)
    processCache('vary', { axios: real, vary: ['Accept-Language'] }).set('key', 'es', 60)
    expect(language('es').get('key')).toBe('es')
  })

  test('a request transform is given what the one before it returned', () => {
    const real = jest.requireActual('axios').create({
      headers: { common: { 'Accept-Language': 'en' } },
      transformRequest: [() => 'es', (data, headers) => { headers['Accept-Language'] = data || 'en'; return data }],
    })
    processCache('vary', { axios: real, vary: ['Accept-Language'] }).set('key', 'es', 60)
    expect(language('es').get('key')).toBe('es')
    expect(language('en').get('key')).toBe(undefined)
  })

  test('a request transform that fails on the probe turns the cache off for a site that lists headers', () => {
    const instance = { defaults: { headers: { common: {} }, transformRequest: [() => { throw new Error('no') }] } }
    expect(processCache('vary', { axios: instance, vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: instance })).not.toBeNull()
  })

  test('an option of the request that an interceptor reads is part of the probe', () => {
    const byTimeout = () => intercepted((config) => {
      config.headers['Accept-Language'] = config.timeout > 1000 ? 'en' : 'es'
      return config
    })
    processCache('vary', { axios: byTimeout(), vary: ['Accept-Language'], request: { timeout: 5000 } }).set('key', 'en', 60)
    expect(language('en').get('key')).toBe('en')
    expect(processCache('vary', { axios: byTimeout(), vary: ['Accept-Language'] }).get('key')).toBe(undefined)
  })

  test('a header that an interceptor sets to false on the headers class is not sent', () => {
    // Axios 1 doesn't send a header whose value was set to `false`.
    const off = { ...intercepted((config) => { config.headers.set('Accept-Language', false); return config }), defaults: { headers: { common: { 'Accept-Language': 'en' } } } }
    processCache('vary', { axios: off, vary: ['Accept-Language'] }).set('key', 'none', 60)
    expect(language(undefined).get('key')).toBe('none')
    expect(language('en').get('key')).toBe(undefined)
  })

  test('a GET default an interceptor deletes from the request alone turns the cache off, as it may still be sent', () => {
    // Axios 0.x merges the GET map in after the interceptors, as it does the common one.
    const deletes = { ...intercepted((config) => { delete config.headers['Accept-Language']; return config }), defaults: { headers: { get: { 'Accept-Language': 'en' } } } }
    expect(processCache('vary', { axios: deletes, vary: ['Accept-Language'] })).toBeNull()
    expect(processCache('vary', { axios: deletes })).not.toBeNull()
  })

  test('sentVariant reads what a request left with, in the form its partition is named in', () => {
    const vary = ['Accept-Language']
    const instance = axios({ 'Accept-Language': 'es-ES,  es;q=0.9' })
    expect(sentVariant({ headers: { 'accept-language': 'ES-es, es;Q=0.9' } }, vary)).toBe(requestVariant(instance, vary))
    expect(sentVariant({ headers: { 'Accept-Language': ['en'] } }, vary)).toBe(requestVariant(axios({ 'Accept-Language': 'en' }), vary))
    // Axios 1 holds a request's headers in a class.
    expect(sentVariant({ headers: { toJSON: () => ({ 'Accept-Language': 'en' }) } }, vary)).toBe('\naccept-language: en')
    // A request that sent none shares the partition of a client that sends none.
    expect(sentVariant({ headers: {} }, vary)).toBe(requestVariant(axios(), vary))

    // With no config to read, or a header spelt two ways with two values, it can't be told.
    expect(sentVariant(undefined, vary)).toBeNull()
    expect(sentVariant({ headers: { 'Accept-Language': 'en', 'accept-language': 'es' } }, vary)).toBeNull()

    // Nothing is listed, or the code runs in a browser, where nothing is stored.
    expect(sentVariant(undefined, [])).toBe('')
    runtime.isServer = () => false
    expect(sentVariant(undefined, vary)).toBe('')
    expect(requestVariant(instance, vary)).toBe('')
  })

  test('parseCacheLifetime stores a response that varies by a listed header', () => {
    const headers = { 'cache-control': 'max-age=60', vary: 'Accept-Encoding, Accept-Language' }
    expect(parseCacheLifetime(headers)).toBe(0)
    expect(parseCacheLifetime(headers, ['accept-language'])).toBe(60)
    expect(parseCacheLifetime({ ...headers, vary: 'Accept-Language, User-Agent' }, ['Accept-Language'])).toBe(0)
  })

  test('parseCacheLifetime never stores a response that varies by everything, even with `*` listed', () => {
    const headers = { 'cache-control': 'max-age=60', vary: '*' }
    expect(parseCacheLifetime(headers, ['*'])).toBe(0)
    expect(parseCacheLifetime({ ...headers, vary: 'Accept-Language, *' }, ['Accept-Language', '*'])).toBe(0)
  })
})
