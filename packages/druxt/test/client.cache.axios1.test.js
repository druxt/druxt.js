/**
 * @jest-environment node
 *
 * The server cache under Axios 1, which Druxt's range for Axios allows. Axios
 * 1 names its adapters and keeps headers in an AxiosHeaders object, so this
 * runs the scenarios that touch either. client.cache.test.js has the rest,
 * under the Axios this repository installs.
 */
const { drupalServer, cacheable } = require('./helpers/drupal')

// The client's own import, which it takes getAdapter() from.
jest.mock('axios', () => jest.requireActual('axios-1'))
const axios = require('axios')
const { DruxtClient } = require('../src')
const cache = require('../src/utils/httpCache')

const server = drupalServer()
let article

beforeAll(() => {
  article = server.drupal.handle(
    'GET',
    `${server.baseUrl}/jsonapi/node/article?page[limit]=1`,
  ).body.data[0].id
})
beforeEach(() => cache.clearHttpCache())

const render = ({ headers = {}, options = { content: true } } = {}) => {
  return new DruxtClient(server.baseUrl, {
    axios: server.instance(headers, axios),
    cache: options,
  })
}
const asked = () => server.requests().filter(({ path }) => path !== '/jsonapi')
const url = () => `/jsonapi/node/article/${article}`

describe('DruxtClient server cache, on Axios 1', () => {
  test('this is Axios 1', () => {
    expect(axios.VERSION).toMatch(/^1\./)
    expect(Array.isArray(axios.create().defaults.adapter)).toBe(true)
  })

  test('two renders, one request', async () => {
    const first = await render().getResource('node--article', article)
    const second = await render().getResource('node--article', article)
    expect(asked()).toHaveLength(1)
    expect(server.requests()).toHaveLength(2)
    expect(second).toStrictEqual(first)
  })

  test('a signed-in render never reads or writes the cache', async () => {
    const Authorization = `Bearer ${server.drupal.tokenFor('admin').access}`
    await render().getResource('node--article', article)
    await render({ headers: { Authorization } }).getResource(
      'node--article',
      article,
    )
    await render().getResource('node--article', article)
    expect(asked()).toHaveLength(2)
  })

  test('an interceptor that sets a header through AxiosHeaders picks the entry', async () => {
    server.answers.headers = { ...cacheable, Vary: 'Accept-Language' }
    const client = render()
    const values = ['en', 'es', false]
    let n = 0
    client.axios.interceptors.request.use(async (config) => {
      config.headers.set('Accept-Language', values[n++ % values.length])
      return config
    })
    // Three misses, the last without the header at all, then three hits.
    for (let i = 0; i < 6; i++) await client.get(url())
    expect(
      asked().map((request) => request.headers['accept-language']),
    ).toEqual(['en', 'es', undefined])
  })

  test('a session cookie and basic auth keep a request out', async () => {
    await render().get(url())
    await render({ headers: { Cookie: 'SESSabc123=x' } }).get(url())
    await render()
      .get(url(), { auth: { username: 'admin', password: 'admin' } })
      .catch(() => {})
    expect(asked()).toHaveLength(3)
  })

  test('params are part of the URL, and a bypass refreshes', async () => {
    const client = render()
    for (const params of [{ include: 'uid' }, { include: 'uid' }, undefined])
      await client.get(url(), params && { params })
    await client.get(url(), { bypassCache: true })
    await client.get(url())
    expect(asked()).toHaveLength(3)
  })

  test('an instance from another copy of Axios 1 is left uncached, with a warning', async () => {
    jest.resetModules()
    jest.doMock('axios', () => ({
      ...jest.requireActual('axios'),
      getAdapter: undefined,
    }))
    // The client's logger, which writes where a test cannot always read.
    const warn = jest.fn()
    jest.doMock('consola', () => ({
      create: () => ({ warn, info: () => {}, error: () => {} }),
    }))
    const { DruxtClient: Client } = require('../src/client')
    const client = new Client(server.baseUrl, {
      axios: server.instance({}, axios),
      cache: { content: true },
    })
    await client.get(url())
    await client.get(url())
    expect(asked()).toHaveLength(2)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('The server cache is off'),
    )
  })
})
