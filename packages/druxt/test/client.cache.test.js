/**
 * @jest-environment node
 *
 * The server cache, end to end: the real DruxtClient and the real Axios,
 * sending requests over HTTP to the Decoupled Drupal mock. Nothing of Druxt's
 * is mocked, so a breakpoint in packages/druxt/src stops where a server
 * render would.
 *
 * To step through one scenario, see "Debugging a test" in CONTRIBUTING.md.
 * While paused, `dump()` in the debug console shows what is in the cache.
 */
const { DruxtClient } = require('../src')
const cache = require('../src/utils/httpCache')
const { cacheable, drupalServer } = require('./helpers/drupal')

const server = drupalServer()
let article

beforeAll(() => {
  article = server.drupal.handle(
    'GET',
    `${server.baseUrl}/jsonapi/node/article?page[limit]=1`,
  ).body.data[0].id
})
beforeEach(() => {
  cache.clearHttpCache()
})

// Each server render gets a new Axios instance for the visitor's request, and
// a new DruxtClient on it.
const render = ({
  headers = {},
  options = { content: true },
  baseUrl = server.baseUrl,
} = {}) => {
  const instance = server.axios.create({
    baseURL: baseUrl,
    headers: { common: headers },
  })
  return new DruxtClient(baseUrl, { axios: instance, cache: options })
}

const isIndex = ({ path }) => path === '/jsonapi'
// What Drupal was asked for, without the index.
const asked = () => server.requests().filter((request) => !isIndex(request))
const indexes = () => server.requests().filter(isIndex)
const langs = () => asked().map((request) => request.headers['accept-language'])
const url = () => `/jsonapi/node/article/${article}`

global.dump = cache.dumpHttpCache

describe('DruxtClient server cache', () => {
  describe('what is kept', () => {
    test('two renders, one request', async () => {
      const first = await render().getResource('node--article', article)
      const second = await render().getResource('node--article', article)
      expect(asked()).toHaveLength(1)
      expect(indexes()).toHaveLength(1)
      expect(second).toStrictEqual(first)
    })

    test('off without the cache option', async () => {
      await render({ options: false }).getResource('node--article', article)
      await render({ options: false }).getResource('node--article', article)
      expect(asked()).toHaveLength(2)
      expect(indexes()).toHaveLength(2)
    })

    test('a client with the cache off does not use that of another on the same Axios instance', async () => {
      const instance = server.instance()
      const on = new DruxtClient(server.baseUrl, {
        axios: instance,
        cache: { content: true },
      })
      const off = new DruxtClient(server.baseUrl, {
        axios: instance,
        cache: false,
      })
      await on.get(url())
      await off.get(url())
      await off.get(url())
      expect(asked()).toHaveLength(3)
      await on.get(url())
      expect(asked()).toHaveLength(3)
    })

    test('a request the site makes on the Axios instance itself is left alone', async () => {
      const client = render()
      await client.get(url())
      await client.axios.get(url())
      await client.axios.get(url())
      expect(asked()).toHaveLength(3)
    })

    test('a visitor reloading the page is answered from the cache', async () => {
      await render().get(url())
      await render({
        headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
      }).get(url())
      await render().get(url())
      expect(asked()).toHaveLength(1)
    })

    test('off without cache.content, apart from the index', async () => {
      await render({ options: {} }).getResource('node--article', article)
      await render({ options: {} }).getResource('node--article', article)
      expect(asked()).toHaveLength(2)
      expect(indexes()).toHaveLength(1)
    })

    test('a cache area keeps a response without cache.content', async () => {
      await render({ options: {} }).get(url(), { cacheArea: 'menu' })
      await render({ options: {} }).get(url(), { cacheArea: 'menu' })
      await render({ options: {} }).get(url())
      expect(asked()).toHaveLength(2)
      expect(Object.keys(cache.dumpHttpCache())).toEqual(['menu'])
    })

    test('never used in a browser', async () => {
      const { isServer } = cache.runtime
      cache.runtime.isServer = () => false
      try {
        await render().getResource('node--article', article)
        await render().getResource('node--article', article)
      } finally {
        cache.runtime.isServer = isServer
      }
      expect(asked()).toHaveLength(2)
    })

    test('each backend has its own entries', async () => {
      const other = server.baseUrl.replace('127.0.0.1', 'localhost')
      await render().getResource('node--article', article)
      await render({ baseUrl: other }).getResource('node--article', article)
      await render({ baseUrl: other }).getResource('node--article', article)
      expect(asked()).toHaveLength(2)
    })

    test('each caller gets its own copy', async () => {
      const first = await render().getResource('node--article', article)
      first.data.attributes.title = 'Changed by the first render'
      const second = await render().getResource('node--article', article)
      expect(second.data.attributes.title).not.toBe(
        'Changed by the first render',
      )
    })

    test('the index is built once from the cached responses', async () => {
      const first = await render().getIndex()
      const second = await render().getIndex()
      expect(second).toBe(first)
      cache.clearHttpCache()
      expect(await render().getIndex()).not.toBe(first)
    })

    describe('with the JSON:API resource config', () => {
      const resource = 'jsonapi_resource_config--jsonapi_resource_config'
      const path = '/jsonapi/jsonapi_resource_config/jsonapi_resource_config'
      const config = {
        data: [
          {
            attributes: {
              drupal_internal__id: 'node--article',
              resourceType: 'node--article',
              resourceFields: { title: {} },
            },
          },
        ],
      }
      // The mock has no resource config. An extension adds the link and the collection.
      const withConfig = (status = 200) =>
        server.drupal.use({
          name: 'resource-config',
          answer: (request, next) => {
            const answer = next()
            if (request.path === '/jsonapi') {
              return {
                ...answer,
                body: {
                  ...answer.body,
                  links: {
                    ...answer.body.links,
                    [resource]: { href: `${server.baseUrl}${path}` },
                  },
                },
              }
            }
            if (request.path === path)
              return {
                status,
                headers: { ...answer.headers, ...server.answers.headers },
                body: status === 200 ? config : { errors: [] },
              }
            return answer
          },
        })
      const configs = () =>
        server.requests().filter((request) => request.path === path)

      test('the index is built from both, once', async () => {
        withConfig()
        const first = await render({ options: {} }).getIndex('node--article')
        expect(first).toMatchObject({
          href: '/en/jsonapi/node/article',
          entityType: 'node',
          bundle: 'article',
          resourceFields: { title: {} },
        })
        expect(await render({ options: {} }).getIndex('node--article')).toBe(
          first,
        )
        expect(configs()).toHaveLength(1)
        expect(indexes()).toHaveLength(1)
      })

      test('an index without it is built when Drupal refuses the resource config', async () => {
        withConfig(403)
        const index = await render({ options: {} }).getIndex('node--article')
        expect(index).toEqual({ href: '/en/jsonapi/node/article' })
        // The refusal is not kept. The next render requests it again.
        await render({ options: {} }).getIndex()
        expect(configs()).toHaveLength(2)
      })
    })

    test('processCache() is deprecated and withholds the cache', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      expect(render().processCache('menu')).toBe(null)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('`DruxtClient.processCache()` is deprecated'),
      )
      warn.mockRestore()
    })

    test('only a 200 is kept', async () => {
      server.answers.fail = { '/jsonapi/node/article/': 404 }
      await expect(
        render().getResource('node--article', article),
      ).rejects.toThrow('404')
      await expect(
        render().getResource('node--article', article),
      ).rejects.toThrow('404')
      expect(asked()).toHaveLength(2)
    })

    test('params are part of the URL', async () => {
      const client = render()
      for (const params of [
        { include: 'uid' },
        { include: 'uid' },
        { include: 'field_image' },
        undefined,
      ]) {
        await client.get(url(), params && { params })
      }
      expect(asked()).toHaveLength(3)
    })

    test('a caller whose validateStatus refuses a 200 goes to Drupal', async () => {
      await render().get(url())
      await expect(
        render().get(url(), { validateStatus: (status) => status === 404 }),
      ).rejects.toThrow()
      expect(asked()).toHaveLength(2)
    })
  })

  describe('Drupal decides how long', () => {
    test.each([
      ['must-revalidate, no-cache, private'],
      ['no-store'],
      ['public, max-age=0'],
      [undefined],
    ])('a response with Cache-Control "%s" is not kept', async (header) => {
      server.answers.headers = header ? { 'Cache-Control': header } : {}
      await render().getResource('node--article', article)
      await render().getResource('node--article', article)
      expect(asked()).toHaveLength(2)
    })

    test('a response that sets a cookie is not kept', async () => {
      server.answers.headers = { ...cacheable, 'Set-Cookie': 'SESSabc=1' }
      await render().getResource('node--article', article)
      await render().getResource('node--article', article)
      expect(asked()).toHaveLength(2)
    })

    describe('over time', () => {
      beforeEach(() =>
        jest.useFakeTimers({
          doNotFake: ['setTimeout', 'setImmediate', 'nextTick'],
        }),
      )
      afterEach(() => jest.useRealTimers())
      const later = (seconds) => jest.setSystemTime(Date.now() + seconds * 1000)

      test('a response is kept for its max-age', async () => {
        await render().getResource('node--article', article)
        later(299)
        await render().getResource('node--article', article)
        expect(asked()).toHaveLength(1)
        later(2)
        await render().getResource('node--article', article)
        expect(asked()).toHaveLength(2)
      })

      test('s-maxage is used before max-age, and Age is taken off', async () => {
        server.answers.headers = {
          'Cache-Control': 'public, max-age=300, s-maxage=60',
          Age: '50',
        }
        await render().getResource('node--article', article)
        later(9)
        await render().getResource('node--article', article)
        expect(asked()).toHaveLength(1)
        later(2)
        await render().getResource('node--article', article)
        expect(asked()).toHaveLength(2)
      })

      test('cache.ttl shortens the lifetime and never extends it', async () => {
        const short = { content: true, ttl: 10 }
        await render({ options: short }).getResource('node--article', article)
        later(11)
        await render({ options: short }).getResource('node--article', article)
        expect(asked()).toHaveLength(2)

        const long = { content: true, ttl: 3600 }
        later(301)
        await render({ options: long }).getResource('node--article', article)
        expect(asked()).toHaveLength(3)
      })

      test('cache.ttl of 0 keeps nothing', async () => {
        await render({ options: { content: true, ttl: 0 } }).getResource(
          'node--article',
          article,
        )
        await render({ options: { content: true, ttl: 0 } }).getResource(
          'node--article',
          article,
        )
        expect(asked()).toHaveLength(2)
        expect(indexes()).toHaveLength(2)
      })

      test('cacheLifetime is what is left of a document, and 0 when it is not kept', async () => {
        const client = render()
        const fresh = await client.getResource('node--article', article)
        expect(client.cacheLifetime(fresh)).toBe(300)
        later(100)
        const again = render()
        expect(
          again.cacheLifetime(
            await again.getResource('node--article', article),
          ),
        ).toBe(200)
        expect(again.cacheLifetime({})).toBe(0)
        expect(again.cacheLifetime(null)).toBe(0)

        server.answers.headers = {}
        const uncached = render()
        expect(
          uncached.cacheLifetime(
            await uncached.getResource(
              'node--article',
              article,
              undefined,
              undefined,
              { bypassCache: true },
            ),
          ),
        ).toBe(0)
      })
    })
  })

  describe('credentials', () => {
    const signedIn = () => `Bearer ${server.drupal.tokenFor('admin').access}`

    test('a signed-in render never reads or writes the cache', async () => {
      const Authorization = signedIn()
      await render().getResource('node--article', article)
      await render({ headers: { Authorization } }).getResource(
        'node--article',
        article,
      )
      await render({ headers: { Authorization } }).getResource(
        'node--article',
        article,
      )
      await render().getResource('node--article', article)
      // The anonymous copy was served to the last render, and never to the signed-in ones.
      expect(asked()).toHaveLength(3)
      expect(asked()[1].headers.authorization).toBe(Authorization)
      // A signed-in render fetches its own index too.
      expect(indexes()).toHaveLength(3)
    })

    test('a token on one request alone', async () => {
      const client = render()
      await client.get(url())
      await client.get(url(), { headers: { Authorization: signedIn() } })
      await client.get(url())
      expect(asked()).toHaveLength(2)
    })

    test.each([[false], [true]])(
      'a token an interceptor adds, async %s',
      async (wait) => {
        const Authorization = signedIn()
        await render().get(url())
        const client = render()
        client.axios.interceptors.request.use(
          wait
            ? async (config) => {
                await null
                config.headers.Authorization = Authorization
                return config
              }
            : (config) => {
                config.headers.Authorization = Authorization
                return config
              },
        )
        await client.get(url())
        await client.get(url())
        expect(asked()).toHaveLength(3)
        // Its responses were not kept for the next anonymous render either.
        await render().get(url())
        expect(asked()).toHaveLength(3)
      },
    )

    test('an interceptor that signs some URLs only', async () => {
      const Authorization = signedIn()
      const client = render()
      client.axios.interceptors.request.use((config) => {
        if (config.url.includes('/node/article/'))
          config.headers.Authorization = Authorization
        return config
      })
      const collection = '/jsonapi/node/article?page[limit]=1'
      for (const path of [url(), url(), collection, collection])
        await client.get(path)
      expect(asked().map((request) => request.path)).toEqual([
        url(),
        url(),
        '/jsonapi/node/article',
      ])
    })

    test('basic auth', async () => {
      await render().get(url())
      await render()
        .get(url(), { auth: { username: 'admin', password: 'admin' } })
        .catch(() => {})
      expect(asked()).toHaveLength(2)
    })

    test('Drupal varies by Cookie: visitors with other cookies share, a session does not', async () => {
      server.answers.headers = { ...cacheable, Vary: 'Cookie, X-Consumer-ID' }
      await render({ headers: { Cookie: '_ga=1' } }).getResource(
        'node--article',
        article,
      )
      await render({ headers: { Cookie: '_ga=2' } }).getResource(
        'node--article',
        article,
      )
      await render({ headers: { Cookie: '_ga=3; SESSabc123=x' } }).getResource(
        'node--article',
        article,
      )
      await render({ headers: { Cookie: 'SSESSabc123=x' } }).getResource(
        'node--article',
        article,
      )
      await render().getResource('node--article', article)
      expect(asked()).toHaveLength(3)
    })

    test('cache.sessionCookie names a session cookie a proxy renamed', async () => {
      const options = { content: true, sessionCookie: 'site_session' }
      await render({ options }).getResource('node--article', article)
      await render({
        options,
        headers: { Cookie: 'SESSabc123=x' },
      }).getResource('node--article', article)
      await render({
        options,
        headers: { Cookie: 'site_session=x' },
      }).getResource('node--article', article)
      expect(asked()).toHaveLength(2)
    })
  })

  describe('requests that get different answers', () => {
    const flipping = (values, wait) => {
      const client = render()
      let n = 0
      const set = (config) => {
        config.headers['Accept-Language'] = values[n++ % values.length]
        return config
      }
      client.axios.interceptors.request.use(
        wait
          ? async (config) => {
              await null
              return set(config)
            }
          : set,
      )
      return client
    }

    test('a response Drupal varies by Accept-Language is kept for each language', async () => {
      server.answers.headers = { ...cacheable, Vary: 'Accept-Language' }
      for (const lang of ['en', 'en', 'es', 'es', 'en']) {
        await render({ headers: { 'Accept-Language': lang } }).getResource(
          'node--article',
          article,
        )
      }
      expect(langs()).toEqual(['en', 'es'])
    })

    test('cache.vary names a header Drupal does not', async () => {
      const options = { content: true, vary: ['Accept-Language'] }
      for (const lang of ['en', 'en', 'es', 'es']) {
        await render({
          headers: { 'Accept-Language': lang },
          options,
        }).getResource('node--article', article)
      }
      expect(langs()).toEqual(['en', 'es'])
      // The index is kept for each language too.
      expect(indexes()).toHaveLength(2)
    })

    test('without either, languages share one entry', async () => {
      for (const lang of ['en', 'es'])
        await render({ headers: { 'Accept-Language': lang } }).getResource(
          'node--article',
          article,
        )
      expect(langs()).toEqual(['en'])
    })

    test.each([[false], [true]])(
      'an interceptor that changes the header on every request, async %s',
      async (wait) => {
        server.answers.headers = { ...cacheable, Vary: 'Accept-Language' }
        const client = flipping(['en', 'es', 'de'], wait)
        // Three misses, then three hits.
        for (let i = 0; i < 6; i++) await client.get(url())
        expect(langs()).toEqual(['en', 'es', 'de'])
      },
    )

    test('a header on one request alone picks its own entry', async () => {
      server.answers.headers = { ...cacheable, Vary: 'Accept-Language' }
      const client = render({ headers: { 'Accept-Language': 'en' } })
      await client.get(url())
      await client.get(url(), { headers: { 'Accept-Language': 'es' } })
      await client.get(url(), { headers: { 'Accept-Language': 'es' } })
      await client.get(url())
      expect(langs()).toEqual(['en', 'es'])
    })

    test('consumers are kept apart', async () => {
      for (const id of ['a', 'b', 'a', 'b'])
        await render({ headers: { 'X-Consumer-ID': id } }).getResource(
          'node--article',
          article,
        )
      expect(asked()).toHaveLength(2)
    })
  })

  describe('bypass and clear', () => {
    test('bypassCache asks Drupal and stores the answer', async () => {
      await render().getResource('node--article', article)
      await render().getResource(
        'node--article',
        article,
        undefined,
        undefined,
        { bypassCache: true },
      )
      await render().getResource('node--article', article)
      expect(asked()).toHaveLength(2)
    })

    test('getCollection passes a bypass through', async () => {
      await render().getCollection('node--article', 'page[limit]=1')
      await render().getCollection('node--article', 'page[limit]=1')
      await render().getCollection(
        'node--article',
        'page[limit]=1',
        undefined,
        { bypassCache: true },
      )
      expect(asked()).toHaveLength(2)
    })

    test('clearCache empties it, the index included', async () => {
      const client = render()
      await client.getResource('node--article', article)
      client.clearCache()
      expect(cache.dumpHttpCache()).toEqual({})
      await render().getResource('node--article', article)
      expect(asked()).toHaveLength(2)
      expect(indexes()).toHaveLength(2)
    })

    test('a request in flight at a clear is not stored', async () => {
      const client = render()
      await client.getIndex()
      server.answers.delay = 50
      const inFlight = client.getResource('node--article', article)
      await new Promise((resolve) => setTimeout(resolve, 20))
      client.clearCache()
      await inFlight
      expect(cache.dumpHttpCache().content || {}).toEqual({})
    })

    test('an index in flight at a clear answers its caller and is kept nowhere', async () => {
      const client = render()
      server.answers.delay = 50
      const inFlight = client.getIndex('node--article')
      await new Promise((resolve) => setTimeout(resolve, 20))
      client.clearCache()
      expect(await inFlight).toHaveProperty('href')
      expect(client.index).toEqual({})
      expect(cache.dumpHttpCache()).toEqual({})
    })
  })

  describe('size', () => {
    const titles = (id) =>
      `/jsonapi/node/article/${id}?fields[node--article]=title`

    test('cache.maxSize bounds an area, and the least recently used go', async () => {
      const ids = server.drupal
        .handle('GET', `${server.baseUrl}/jsonapi/node/article?page[limit]=4`)
        .body.data.map((item) => item.id)
      // What one answer takes, with its URL, its headers and its fixed cost.
      await render().get(titles(ids[0]))
      const [[one]] = Object.values(cache.dumpHttpCache().content)
      cache.clearHttpCache()
      // Each is read twice, so it leaves probation for the main store.
      const options = { content: true, maxSize: Math.round((one * 2.5) / 0.9) }
      for (const id of ids) {
        await render({ options }).get(titles(id))
        await render({ options }).get(titles(id))
      }
      const held = Object.keys(cache.dumpHttpCache().content)
      expect(held).toHaveLength(2)
      expect(
        held.every((key) => ids.slice(2).some((id) => key.includes(id))),
      ).toBe(true)
    })

    test('a response larger than the limit is not kept', async () => {
      const options = { content: true, maxSize: 10 }
      await render({ options }).get(url())
      expect(cache.dumpHttpCache().content || {}).toEqual({})
    })
  })
})
