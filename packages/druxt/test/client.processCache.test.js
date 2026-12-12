import mockAxios from 'jest-mock-axios'
import { DruxtClient } from '../src'
import { resetProcessCache, runtime } from '../src/utils/processCache'

const baseUrl = 'https://api.umami.demo.druxtjs.org'
jest.mock('axios')

// Each server request gets its own Axios instance from @nuxtjs/axios.
let calls = 0
// `sent` is what a request interceptor adds on the way out, which the defaults never show.
const requestAxios = (common = {}, sent = {}, headers = { 'cache-control': 'public, max-age=300' }) => {
  const instance = jest.fn()
  const handlers = []
  instance.defaults = { headers: { common } }
  instance.interceptors = { response: { use: (ok) => handlers.push(ok) } }
  instance.get = jest.fn(async () => {
    calls += 1
    const response = { config: { headers: { ...common, ...sent } }, headers, data: { links: { 'node--page': { href: `${baseUrl}/jsonapi/node/page` } } } }
    return handlers.reduce((result, handler) => handler(result), response)
  })
  return instance
}
const indexCalls = () => calls

describe('DruxtClient process cache', () => {
  const { isServer } = runtime
  beforeEach(() => {
    mockAxios.reset()
    resetProcessCache()
    calls = 0
    runtime.isServer = () => true
  })
  afterAll(() => { runtime.isServer = isServer })

  test('cache.vary keeps the answers to a listed header apart, and stores those that vary by it', async () => {
    const headers = { 'cache-control': 'public, max-age=300', vary: 'Accept-Language' }
    const client = (language, cache = { vary: ['Accept-Language'] }) => new DruxtClient(baseUrl, { axios: requestAxios({ 'Accept-Language': language }, {}, headers), cache })

    // Without the option, a response that varies by the header is never stored.
    await client('es', {}).getIndex()
    await client('es', {}).getIndex()
    expect(indexCalls()).toBe(2)

    await client('es').getIndex()
    await client('es').getIndex()
    expect(indexCalls()).toBe(3)
    await client('en').getIndex()
    expect(indexCalls()).toBe(4)
  })

  test('a response is stored for the headers its request was sent with', async () => {
    const headers = { 'cache-control': 'public, max-age=300', vary: 'Accept-Language' }
    const cache = { vary: ['Accept-Language'] }
    const axios = requestAxios({ 'Accept-Language': 'es' }, {}, headers)
    const inFlight = axios.get
    // The instance's language changes while the Spanish request is in flight.
    axios.get = jest.fn(async (...args) => {
      const response = await inFlight(...args)
      axios.defaults.headers.common['Accept-Language'] = 'en'
      return response
    })
    await new DruxtClient(baseUrl, { axios, cache }).getIndex()
    expect(indexCalls()).toBe(1)

    // An English client doesn't read the Spanish answer, and a Spanish one does.
    await new DruxtClient(baseUrl, { axios: requestAxios({ 'Accept-Language': 'en' }, {}, headers), cache }).getIndex()
    expect(indexCalls()).toBe(2)
    await new DruxtClient(baseUrl, { axios: requestAxios({ 'Accept-Language': 'es' }, {}, headers), cache }).getIndex()
    expect(indexCalls()).toBe(2)
  })

  test('a token an async interceptor adds is never served the anonymous copy', async () => {
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(1)

    // The interceptor adds the token as the request leaves, where the probe can't see it.
    const bearer = { Authorization: 'Bearer token' }
    const signedIn = () => {
      const instance = requestAxios({}, bearer)
      const handlers = [{ fulfilled: async (config) => ({ ...config, headers: { ...config.headers, ...bearer } }) }]
      instance.interceptors.request = { handlers, forEach: (fn) => handlers.forEach(fn) }
      return instance
    }
    const instance = signedIn()
    const client = new DruxtClient(baseUrl, { axios: instance, cache: {} })
    await client.getIndex()
    expect(indexCalls()).toBe(2)
    // Once a response shows the token, the instance keeps away from the cache.
    client.clearCache()
    await client.getIndex()
    expect(indexCalls()).toBe(3)
  })

  test('never used in a browser', async () => {
    runtime.isServer = () => false
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)
  })

  test('the index survives between requests without credentials', async () => {
    const first = new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} })
    await first.getIndex()
    expect(indexCalls()).toBe(1)

    const second = new DruxtClient(baseUrl, { axios: requestAxios({ cookie: '_ga=GA1.2.3' }), cache: {} })
    const index = await second.getIndex()
    expect(indexCalls()).toBe(1)
    expect(Object.keys(index).length).toBeGreaterThan(0)
  })

  test('a request with credentials neither reads nor fills the shared index', async () => {
    const user = new DruxtClient(baseUrl, { axios: requestAxios({ Authorization: 'Bearer token' }), cache: {} })
    await user.getIndex()
    expect(indexCalls()).toBe(1)

    const anonymous = new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} })
    await anonymous.getIndex()
    expect(indexCalls()).toBe(2)

    // A cookie shaped like Drupal's session cookie is withheld by the gate, whatever Drupal answers.
    const session = new DruxtClient(baseUrl, { axios: requestAxios({ cookie: 'SESS0123456789abcdef0123456789abcdef=abc' }), cache: {} })
    expect(session.processCache('index')).toBe(null)
    await session.getIndex()
    expect(indexCalls()).toBe(3)
  })

  test('credentials added by an interceptor keep the response out of the cache', async () => {
    const user = new DruxtClient(baseUrl, { axios: requestAxios({}, { Authorization: 'Bearer token' }), cache: {} })
    await user.getIndex()
    expect(indexCalls()).toBe(1)

    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)

    // The anonymous response above was stored, so the next one is served from it.
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)
  })

  test('off by default, and per backend', async () => {
    await new DruxtClient(baseUrl, { axios: requestAxios() }).getIndex()
    await new DruxtClient(baseUrl, { axios: requestAxios() }).getIndex()
    expect(indexCalls()).toBe(2)

    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    await new DruxtClient('https://other.example', { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(4)
  })

  test('follows the Cache-Control Drupal sent', async () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)

    // Drupal's default, and a response with no header, are never stored.
    for (const headers of [{ 'cache-control': 'max-age=0, no-cache, must-revalidate' }, {}]) {
      resetProcessCache()
      calls = 0
      await new DruxtClient(baseUrl, { axios: requestAxios({}, {}, headers), cache: {} }).getIndex()
      await new DruxtClient(baseUrl, { axios: requestAxios({}, {}, headers), cache: {} }).getIndex()
      expect(indexCalls()).toBe(2)
    }

    // A max-age is honoured, and a ttl only shortens it.
    resetProcessCache()
    calls = 0
    const allowed = { 'cache-control': 'public, max-age=60' }
    await new DruxtClient(baseUrl, { axios: requestAxios({}, {}, allowed), cache: { ttl: 600 } }).getIndex()
    now.mockReturnValue(1000 + 59 * 1000)
    await new DruxtClient(baseUrl, { axios: requestAxios({}, {}, allowed), cache: { ttl: 600 } }).getIndex()
    expect(indexCalls()).toBe(1)
    now.mockReturnValue(1000 + 61 * 1000)
    await new DruxtClient(baseUrl, { axios: requestAxios({}, {}, allowed), cache: { ttl: 600 } }).getIndex()
    expect(indexCalls()).toBe(2)

    now.mockRestore()
  })

  test('the lifetime read later is what is left of it', async () => {
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    const client = new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} })
    const { data } = await client.get('/jsonapi')
    expect(client.cacheLifetime(data)).toBe(300)
    now.mockReturnValue(1000 + 100 * 1000)
    expect(client.cacheLifetime(data)).toBe(200)
    now.mockReturnValue(1000 + 400 * 1000)
    expect(client.cacheLifetime(data)).toBe(0)
    now.mockRestore()
  })

  test('the merged index lives no longer than the resource config response allows', async () => {
    // The index says 300 seconds, the resource config it is decorated with says no-store.
    // The client strips its base URL from the link before it fetches it.
    const configPath = '/jsonapi/jsonapi_resource_config/jsonapi_resource_config'
    const configHref = `${baseUrl}${configPath}`
    const configured = () => {
      const instance = requestAxios()
      const get = instance.get
      instance.get = jest.fn(async (url, options) => {
        if (url === configPath) {
          calls += 1
          return { config: { headers: {} }, headers: { 'cache-control': 'no-store' }, data: { data: [{ attributes: { drupal_internal__id: 'node--page', resourceType: 'node--page', resourceFields: {} } }] } }
        }
        const response = await get(url, options)
        response.data.links['jsonapi_resource_config--jsonapi_resource_config'] = { href: configHref }
        return response
      })
      return instance
    }
    await new DruxtClient(baseUrl, { axios: configured(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)

    // Nothing was stored, so the next request fetches both again.
    await new DruxtClient(baseUrl, { axios: configured(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(4)
  })

  test('cacheLifetime reads the lifetime of a document the client fetched', async () => {
    const client = new DruxtClient(baseUrl, { axios: requestAxios({}, {}, { 'cache-control': 'public, max-age=120' }) })
    const { data } = await client.get('/jsonapi')
    expect(client.cacheLifetime(data)).toBe(120)
    expect(client.cacheLifetime({})).toBe(0)
    expect(client.cacheLifetime(false)).toBe(0)
  })

  test('a response Drupal marks no-cache is never stored, even when the request gate passes', async () => {
    // An unknown cookie passes the gate, and Drupal's no-cache keeps the response out.
    const cookie = { cookie: 'proxy_session=0123456789abcdef' }
    const signedIn = new DruxtClient(baseUrl, { axios: requestAxios(cookie, {}, { 'cache-control': 'no-cache, must-revalidate' }), cache: {} })
    expect(signedIn.processCache('index')).not.toBe(null)
    await signedIn.getIndex()
    expect(indexCalls()).toBe(1)

    // An anonymous client fetches again rather than reading the signed-in response.
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)
  })

  test('an index fetched before a clear is not stored after it', async () => {
    // The cache is cleared while the index request is in flight, as it is when
    // Drupal calls the clear endpoint because the content changed.
    const axios = requestAxios()
    const inFlight = axios.get
    axios.get = jest.fn(async (...args) => {
      const response = await inFlight(...args)
      resetProcessCache()
      return response
    })
    await new DruxtClient(baseUrl, { axios, cache: {} }).getIndex()
    expect(indexCalls()).toBe(1)

    // The pre-clear index must not be readable, so the next request fetches.
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)
  })

  test('an index fetched before a clear is not stored after it, on an instance first seen by that request', async () => {
    // An async interceptor keeps the instance off the cache until a response is seen, so the
    // request starts without a cache handle and only has one once it returns.
    const axios = requestAxios()
    const handlers = [{ fulfilled: async (config) => config }]
    axios.interceptors.request = { handlers, forEach: (fn) => handlers.forEach(fn) }
    const inFlight = axios.get
    axios.get = jest.fn(async (...args) => {
      const response = await inFlight(...args)
      resetProcessCache()
      return response
    })
    await new DruxtClient(baseUrl, { axios, cache: {} }).getIndex()
    expect(indexCalls()).toBe(1)

    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(2)
  })

  test('clearCache empties the index and the process cache', async () => {
    const client = new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} })
    await client.getIndex()
    expect(indexCalls()).toBe(1)
    expect(client.cacheGeneration).toBe(0)

    client.clearCache()
    expect(client.cacheGeneration).toBe(1)
    await client.getIndex()
    expect(indexCalls()).toBe(2)

    // Another request's client finds the process cache empty too.
    client.clearCache()
    await new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).getIndex()
    expect(indexCalls()).toBe(3)
  })

  test('an index fetched before a clear answers its caller and is kept nowhere', async () => {
    const axios = requestAxios()
    const resolvers = []
    const links = (name) => ({ headers: { 'cache-control': 'public, max-age=300' }, data: { links: { [name]: { href: `${baseUrl}/jsonapi/${name}` } } } })
    axios.get = jest.fn(() => new Promise((resolve) => resolvers.push(resolve)))
    const client = new DruxtClient(baseUrl, { axios, cache: {} })

    const before = client.getIndex()
    await Promise.resolve()
    client.clearCache()
    // A call after the clear starts its own request rather than joining the stale one.
    const after = client.getIndex()
    await Promise.resolve()
    expect(axios.get).toHaveBeenCalledTimes(2)

    resolvers[0](links('stale'))
    expect(Object.keys(await before)).toStrictEqual(['stale'])
    expect(client.index[undefined]).toBe(undefined)
    expect(new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).processCache('index').get(`${client.indexKey}:`)).toBe(undefined)

    resolvers[1](links('fresh'))
    expect(Object.keys(await after)).toStrictEqual(['fresh'])
    expect(Object.keys(client.index[undefined])).toStrictEqual(['fresh'])
  })

  test('a call that joins an index request across a clear does not store its result', async () => {
    const axios = requestAxios()
    const resolvers = []
    const links = (name) => ({ headers: { 'cache-control': 'public, max-age=300' }, data: { links: { [name]: { href: `${baseUrl}/jsonapi/${name}` } } } })
    axios.get = jest.fn(() => new Promise((resolve) => resolvers.push(resolve)))
    const client = new DruxtClient(baseUrl, { axios, cache: {} })

    const before = client.getIndex()
    await Promise.resolve()
    // Drupal's clear empties the process cache and leaves the client's request running.
    resetProcessCache()
    const joined = client.getIndex()
    await Promise.resolve()
    expect(axios.get).toHaveBeenCalledTimes(1)

    resolvers[0](links('stale'))
    await Promise.all([before, joined])
    // The request started before the clear, whichever call waits on it.
    expect(new DruxtClient(baseUrl, { axios: requestAxios(), cache: {} }).processCache('index').get(`${client.indexKey}:`)).toBe(undefined)
  })
})
