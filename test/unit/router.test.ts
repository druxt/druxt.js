import axios from 'axios'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import mockAxios from 'jest-mock-axios'

import { baseUrl, getMockResource, getMockRoute } from '../../test-utils/src'
import { DruxtRouter } from '../src'

let router

jest.mock('axios')

describe('DruxtRouter', () => {
  beforeEach(() => {
    mockAxios.reset()
    router = new DruxtRouter(baseUrl, { axios })
    // Reset the shared JSON:API index cache.
    Object.keys(router.druxt.index).forEach(
      (key) => delete router.druxt.index[key],
    )
  })

  test('constructor', () => {
    // Throw error if 'baseUrl' not provided.
    expect(() => {
      return new DruxtRouter()
    }).toThrow("The 'baseUrl' parameter is required.")

    // Ensure class type.
    expect(new DruxtRouter(baseUrl)).toBeInstanceOf(DruxtRouter)
  })

  test('constructor - druxtClient', () => {
    // Use an injected DruxtClient instance.
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl)
    const mockRouter = new DruxtRouter(baseUrl, { druxtClient })
    expect(mockRouter.druxt).toStrictEqual(druxtClient)
  })

  // @deprecated
  test('constructor - axiosSettings', () => {
    const headers = { 'X-DruxtRouter': true }
    const mockRouter = new DruxtRouter(baseUrl, {
      axios: { headers },
    })
    expect(mockRouter).toBeInstanceOf(DruxtRouter)

    // TODO : Headers are being sent to axios, but test not working.
    // expect(mockAxios.create).toHaveBeenCalledWith({ baseUrl, headers })
  })

  // @deprecated
  test('addHeaders', () => {
    expect(router.addHeaders()).toBe(false)

    router.addHeaders({ 'X-DruxtRouter': true })
    expect(router.axios.defaults.headers.common['X-DruxtRouter']).toBe(true)
  })

  // @deprecated
  test('buildQueryUrl', () => {
    expect(router.buildQueryUrl('url', 'query')).toBe('url?query')
    expect(router.buildQueryUrl('url', '?query')).toBe('url?query')
    expect(router.buildQueryUrl('url', { getQueryString: () => 'query' })).toBe(
      'url?query',
    )
    expect(router.buildQueryUrl('url', { query: 'string' })).toBe(
      'url?query=string',
    )

    expect(router.buildQueryUrl('url', {})).toBe('url')
    expect(router.buildQueryUrl('url', [])).toBe('url')
    expect(router.buildQueryUrl('url', Boolean)).toBe('url')
    expect(router.buildQueryUrl('url')).toBe('url')
  })

  // @deprecated
  test('checkPermissions', () => {
    const res = {
      data: {
        meta: {
          omitted: {
            detail:
              'Some resources have been omitted because of insufficient authorization.',
            links: {
              help: null,
              item: {
                meta: {
                  detail:
                    "The current user is not allowed to GET the selected resource. The 'administer node fields' permission is required.",
                },
              },
            },
          },
        },
      },
    }
    try {
      router.checkPermissions(res)
    } catch (err) {
      expect(err.response.data.errors[0]).toMatchSnapshot()
    }
  })

  test('get - entity', async () => {
    const { route } = await router.get('/node/1')

    expect(route.component).toBe('druxt-entity')
    expect(route.type).toBe('entity')
    expect(route.props).toHaveProperty('type')
    expect(route.props).toHaveProperty('uuid')
  })

  test('get - views', async () => {
    const { route } = await router.get('/')

    expect(route.component).toBe('druxt-view')
    expect(route.type).toBe('views')
    expect(route.props).toHaveProperty('displayId')
    expect(route.props).toHaveProperty('type')
    expect(route.props).toHaveProperty('uuid')
    expect(route.props).toHaveProperty('viewId')
  })

  test('get - error', async () => {
    try {
      await router.get('/error')
    } catch (err) {
      expect(err.response.status).toBe(404)
      expect(err.response.data.message).toBe('Unable to resolve path /error.')
    }
  })

  // @deprecated
  test('getIndex', async () => {
    const index = await router.getIndex()
    expect(mockAxios.get).toHaveBeenCalledTimes(1)
    expect(mockAxios.get).toHaveBeenLastCalledWith('/jsonapi', undefined)

    // Not a total: the index is the endpoint's own links, so compare the keys
    // with the source the client already fetched. A shape check alone would
    // pass a truncated index.
    const { data } = await mockAxios.get.mock.results[0].value
    expect(Object.keys(index)).toStrictEqual(Object.keys(data.links))
    expect(
      Object.values(index).filter((entry) => typeof entry.href !== 'string'),
    ).toStrictEqual([])

    // The cached call hands back the stored object itself, so take the keys
    // before it runs. Comparing the two returned values afterwards reads one
    // object twice.
    const keys = Object.keys(index)

    const cachedIndex = await router.getIndex()
    expect(mockAxios.get).toHaveBeenCalledTimes(1)

    expect(Object.keys(cachedIndex)).toStrictEqual(keys)
  })

  // @deprecated
  test('getIndex - resource', async () => {
    const resourceIndex = await router.getIndex('node--page')
    expect(mockAxios.get).toHaveBeenCalledTimes(1)
    expect(mockAxios.get).toHaveBeenLastCalledWith('/jsonapi', undefined)

    expect(resourceIndex).toHaveProperty('href')

    const cachedResourceIndex = await router.getIndex('node--page')
    expect(mockAxios.get).toHaveBeenCalledTimes(1)

    expect(cachedResourceIndex).toHaveProperty('href')
  })

  test('getRedirect', () => {
    let redirect

    // Route provided redirect.
    redirect = router.getRedirect(null, {
      redirect: [{ to: '/' }],
    })
    expect(redirect).toBe('/')

    // Root redirect.
    redirect = router.getRedirect('/', {
      isHomePath: true,
    })
    expect(redirect).toBe(false)

    redirect = router.getRedirect('/node/1', {
      isHomePath: true,
    })
    expect(redirect).toBe('/')

    // The backend reports the default langcode for an unprefixed path, so "/"
    // is the home path and must not bounce to "/en".
    redirect = router.getRedirect('/', {
      isHomePath: true,
      props: { langcode: 'en' },
    })
    expect(redirect).toBe(false)

    // A prefixed home path still resolves to itself.
    redirect = router.getRedirect('/es', {
      isHomePath: true,
      props: { langcode: 'es' },
    })
    expect(redirect).toBe(false)

    // Anything else still redirects to the prefixed home path.
    redirect = router.getRedirect('/node/1', {
      isHomePath: true,
      props: { langcode: 'es' },
    })
    expect(redirect).toBe('/es')

    // Clean url redirect.
    redirect = router.getRedirect('/node/2', {
      canonical: 'https://example.com/clean-url',
    })
    expect(redirect).toBe('/clean-url')

    // A null path does not redirect.
    redirect = router.getRedirect(null, {})
    expect(redirect).toBe(false)

    // Querystring.
    redirect = router.getRedirect('/?querystring', {
      isHomePath: true,
    })
    expect(redirect).toBe(false)

    redirect = router.getRedirect('/clean-url?querystring', {
      canonical: 'https://example.com/clean-url',
    })
    expect(redirect).toBe(false)

    // A redirect to the clean URL keeps the query and the hash.
    redirect = router.getRedirect('/node/2?page=2#comments', {
      canonical: 'https://example.com/clean-url',
    })
    expect(redirect).toBe('/clean-url?page=2#comments')

    // So does one to the home path.
    redirect = router.getRedirect('/node?page=2', {
      isHomePath: true,
    })
    expect(redirect).toBe('/?page=2')
    redirect = router.getRedirect('/es/node?page=2', {
      isHomePath: true,
      props: { langcode: 'es' },
    })
    expect(redirect).toBe('/es?page=2')
  })

  test("getRoute - asks Decoupled Router under the path's language prefix", async () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl, {
      prefixes: { en: '', es: 'spanish' },
    })
    const prefixed = new DruxtRouter(baseUrl, { druxtClient })
    const asked = []
    druxtClient.get = jest.fn(async (url) => {
      asked.push(url)
      return { status: 200, data: { resolved: `${baseUrl}/` } }
    })

    for (const path of [
      '/spanish/recipes',
      '/spanish',
      '/spanish/',
      '/recipes',
      '/',
      '/spanish-rice',
      '/es/recipes',
    ])
      await prefixed.getRoute(path)
    expect(asked).toStrictEqual([
      '/spanish/router/translate-path?path=/spanish/recipes',
      '/spanish/router/translate-path?path=/spanish',
      '/spanish/router/translate-path?path=/spanish/',
      '/router/translate-path?path=/recipes',
      '/router/translate-path?path=/',
      '/router/translate-path?path=/spanish-rice',
      // On this site es is only a langcode. Spanish is served under /spanish.
      '/router/translate-path?path=/es/recipes',
    ])
  })

  test('getRoute - a prefix with a character a URL reserves is asked as one path segment', async () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl, {
      prefixes: { en: '', fr: 'a%23b' },
    })
    const prefixed = new DruxtRouter(baseUrl, { druxtClient })
    const asked = []
    druxtClient.get = jest.fn(async (url) => {
      asked.push(url)
      return { status: 200, data: { resolved: `${baseUrl}/` } }
    })

    await prefixed.getRoute('/a%23b/recipes')
    // A `#` written out would end the request's path before the endpoint.
    expect(asked).toStrictEqual([
      '/a%23b/router/translate-path?path=/a%23b/recipes',
    ])
  })

  test("getRoute - a prefix the URL writes percent-encoded is still the path's prefix", async () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl, {
      prefixes: { en: '', fr: 'français' },
    })
    const prefixed = new DruxtRouter(baseUrl, { druxtClient })
    const asked = []
    druxtClient.get = jest.fn(async (url) => {
      asked.push(url)
      return { status: 200, data: { resolved: `${baseUrl}/` } }
    })

    for (const path of [
      '/fran%C3%A7ais/recipes',
      '/français/recipes',
      '/fran%c3%a7ais/recipes',
      '/fran%C3%A7ais',
      '/fran%E7ais/recipes',
    ])
      await prefixed.getRoute(path)
    // The endpoint's prefix is written one way, the one the API proxy forwards and a server can send, whichever way
    // the path writes it. The path itself goes to Drupal as it came.
    expect(asked).toStrictEqual([
      '/fran%C3%A7ais/router/translate-path?path=/fran%C3%A7ais/recipes',
      '/fran%C3%A7ais/router/translate-path?path=/français/recipes',
      '/fran%C3%A7ais/router/translate-path?path=/fran%c3%a7ais/recipes',
      '/fran%C3%A7ais/router/translate-path?path=/fran%C3%A7ais',
      // Not valid UTF-8, so it is no known prefix.
      '/router/translate-path?path=/fran%E7ais/recipes',
    ])
    expect(
      prefixed.getRedirect('/fran%C3%A7ais', { isHomePath: true, props: {} }),
    ).toBe(false)
    // The same when the route reports its langcode, whose prefix is written unencoded in the options.
    expect(
      prefixed.getRedirect('/fran%C3%A7ais', {
        isHomePath: true,
        props: { langcode: 'fr' },
      }),
    ).toBe(false)
    expect(
      prefixed.getRedirect('/fran%C3%A7ais/', {
        isHomePath: true,
        props: { langcode: 'fr' },
      }),
    ).toBe(false)
    expect(
      prefixed.getRedirect('/fran%C3%A7ais/node', {
        isHomePath: true,
        props: { langcode: 'fr' },
      }),
    ).toBe('/français')
  })

  test('getRoute - without prefixes, asks Decoupled Router unprefixed', async () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl)
    const plain = new DruxtRouter(baseUrl, { druxtClient })
    druxtClient.get = jest.fn(async () => ({
      status: 200,
      data: { resolved: `${baseUrl}/` },
    }))
    await plain.getRoute('/es/recipes')
    expect(druxtClient.get.mock.calls[0][0]).toBe(
      '/router/translate-path?path=/es/recipes',
    )
  })

  test("getRedirect - the home path under each language's prefix", () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl, {
      prefixes: { en: '', es: 'spanish' },
    })
    const prefixed = new DruxtRouter(baseUrl, { druxtClient })
    const home = (langcode) => ({ isHomePath: true, props: { langcode } })

    expect(prefixed.getRedirect('/', home('en'))).toBe(false)
    expect(prefixed.getRedirect('/node/1', home('en'))).toBe('/')
    expect(prefixed.getRedirect('/spanish', home('es'))).toBe(false)
    expect(prefixed.getRedirect('/spanish/', home('es'))).toBe(false)
    expect(prefixed.getRedirect('/es', home('es'))).toBe('/spanish')
  })

  test("getRedirect - the home path under the path's own prefix when the route has no langcode", () => {
    // A released Decoupled Router doesn't report an entity langcode. The prefix the path was asked under decides.
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl, {
      prefixes: { en: '', es: 'spanish' },
    })
    const prefixed = new DruxtRouter(baseUrl, { druxtClient })
    const home = { isHomePath: true, props: {} }

    expect(prefixed.getRedirect('/spanish', home)).toBe(false)
    expect(prefixed.getRedirect('/spanish/', home)).toBe(false)
    expect(prefixed.getRedirect('/spanish/node/1', home)).toBe('/spanish')
    expect(prefixed.getRedirect('/', home)).toBe(false)
    expect(prefixed.getRedirect('/node/1', home)).toBe('/')
  })

  // @deprecated
  test('getResource', async () => {
    const mockPage = await getMockResource('node--page')
    const entity = await router.getResource({
      type: mockPage.data.type,
      id: mockPage.data.id,
    })
    expect(entity).toHaveProperty('type', mockPage.data.type)

    try {
      await router.getResource({ id: 'test', type: 'missing' })
    } catch (err) {
      expect(err.response.status).toBe(404)
      expect(err.response.statusText).toBe('Not Found')
    }
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      '/jsonapi/missing/test',
      undefined,
    )

    const empty = await router.getResource()
    expect(empty).toBe(false)
  })

  // @deprecated
  test('getResources', async () => {
    const resources = await router.getResources('node--page')
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      `/en/jsonapi/node/page`,
      undefined,
    )
    expect(resources.length).toBe(1)

    await router.getResources('node--page', { 'filter[status]': 1 })
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      `/en/jsonapi/node/page?filter%5Bstatus%5D=1`,
      undefined,
    )

    const noResource = await router.getResources()
    expect(noResource).toBe(false)

    const query = new DrupalJsonApiParams()
      .addFields('node--recipe', [])
      .addPageLimit(5)
    await router.getResources('node--recipe', query, { all: true })
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      `/en/jsonapi/node/recipe?page%5Boffset%5D=5&page%5Blimit%5D=5&fields%5Bnode--recipe%5D=`,
      undefined,
    )
  })

  test('getResourceByRoute', async () => {
    const mockPage = await getMockResource('node--page')
    const mockRoute = await getMockRoute(
      `/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    const entity = await router.getResourceByRoute(mockRoute.data)

    expect(entity).toHaveProperty('id', mockPage.data.id)
    expect(entity).toHaveProperty('type', mockPage.data.type)
  })

  test('getResourceByRoute requests a translated route under its language prefix', async () => {
    const mockPage = await getMockResource('node--page')
    const mockRoute = await getMockRoute(
      `/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    mockAxios.get.mockClear()
    await router
      .getResourceByRoute({ ...mockRoute.data, prefix: 'es' })
      .catch(() => {})

    const urls = mockAxios.get.mock.calls.map(([url]) => url)
    expect(urls).toContain(`/es/jsonapi/node/page/${mockPage.data.id}`)
    expect(urls.some((url) => url.includes('?es'))).toBe(false)
  })

  test('getResourceByRoute requests the route getRoute returns under its language', async () => {
    const mockPage = await getMockResource('node--page')
    const mockRoute = await getMockRoute(
      `/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    // Decoupled Router reports the langcode of a path with a language prefix.
    const translated = {
      ...mockRoute.data,
      entity: { ...mockRoute.data.entity, langcode: 'es' },
    }
    const get = router.druxt.get.bind(router.druxt)
    jest
      .spyOn(router.druxt, 'get')
      .mockImplementation((url, options) =>
        String(url).includes('/router/translate-path')
          ? Promise.resolve({ status: 200, data: translated })
          : get(url, options),
      )

    const route = await router.getRoute(
      `/es/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    expect(route.prefix).toBe('es')
    mockAxios.get.mockClear()
    await router.getResourceByRoute(route).catch(() => {})
    expect(mockAxios.get.mock.calls.map(([url]) => url)).toContain(
      `/es/jsonapi/node/page/${mockPage.data.id}`,
    )
  })

  test("getRoute - a path under a prefix that isn't the langcode has its resource requested under that language", async () => {
    const druxtClient = new (require('druxt').DruxtClient)(baseUrl, {
      prefixes: { en: '', es: 'spanish', fr: 'français' },
    })
    const prefixed = new DruxtRouter(baseUrl, { druxtClient })
    const answer = (langcode) => ({
      status: 200,
      data: {
        resolved: `${baseUrl}/recipes/1`,
        entity: {
          canonical: `${baseUrl}/recipes/1`,
          type: 'node',
          bundle: 'recipe',
          id: '1',
          uuid: 'uuid',
          langcode,
        },
        jsonapi: { resourceName: 'node--recipe' },
      },
    })

    druxtClient.get = jest.fn(async () => answer('es'))
    const spanish = await prefixed.getRoute('/spanish/recipes/1')
    expect(spanish.props.langcode).toBe('es')
    expect(spanish.prefix).toBe('es')
    // The langcode is no prefix on this site, so a path that only starts with it isn't given one.
    expect(await prefixed.getRoute('/es/recipes/1')).not.toHaveProperty(
      'prefix',
    )

    // A URL writes the prefix percent-encoded.
    druxtClient.get = jest.fn(async () => answer('fr'))
    expect((await prefixed.getRoute('/fran%C3%A7ais/recipes/1')).prefix).toBe(
      'fr',
    )

    // An unprefixed path reports the unprefixed language, and isn't given a prefix.
    druxtClient.get = jest.fn(async () => answer('en'))
    expect(await prefixed.getRoute('/recipes/1')).not.toHaveProperty('prefix')
    // A path under one language's prefix that reports another isn't given one either.
    expect(await prefixed.getRoute('/spanish/recipes/1')).not.toHaveProperty(
      'prefix',
    )
  })

  test('getRoute leaves an unprefixed route without a prefix', async () => {
    // From Decoupled Router 2.1.0, the route for an unprefixed path doesn't include a langcode.
    const mockPage = await getMockResource('node--page')
    const route = await router.getRoute(
      `/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    expect(route.props.langcode).toBeUndefined()
    expect(route).not.toHaveProperty('prefix')
  })

  test('getRoute leaves an unprefixed route that names the default langcode without a prefix', async () => {
    // Before Decoupled Router 2.1.0, an unprefixed path also reports the
    // default langcode.
    const mockPage = await getMockResource('node--page')
    const mockRoute = await getMockRoute(
      `/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    const named = {
      ...mockRoute.data,
      entity: { ...mockRoute.data.entity, langcode: 'en' },
    }
    jest
      .spyOn(router.druxt, 'get')
      .mockResolvedValue({ status: 200, data: named })

    const route = await router.getRoute(
      `/node/${mockPage.data.attributes.drupal_internal__nid}`,
    )
    expect(route.props.langcode).toBe('en')
    expect(route).not.toHaveProperty('prefix')
  })

  test('getRoute translates the path without its query or hash', async () => {
    const route = await router.getRoute('/node/1?page=2&filter[type]=a#top')
    expect(route).toHaveProperty('isHomePath', false)
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      '/router/translate-path?path=/node/1',
      expect.anything(),
    )

    await router.getRoute('/?backend=drupal')
    expect(mockAxios.get).toHaveBeenLastCalledWith(
      '/router/translate-path?path=/',
      expect.anything(),
    )
  })

  test('getRoute', async () => {
    // Get the route of the homepage.
    let route = await router.getRoute('/')

    expect(route).toHaveProperty('canonical')
    expect(route).toHaveProperty('component')
    expect(route).toHaveProperty('error')
    expect(route).toHaveProperty('isHomePath', true)
    expect(route).toHaveProperty('jsonapi')
    expect(route).toHaveProperty('label')
    expect(route).toHaveProperty('props')
    expect(route).toHaveProperty('redirect')
    expect(route).toHaveProperty('type')

    // Get the route of node/1.
    route = await router.getRoute('/node/1')
    expect(route).toHaveProperty('isHomePath', false)

    // Get 404 error.
    try {
      await router.getRoute('/error')
    } catch (err) {
      expect(err.response.status).toBe(404)
      expect(err.response.data.message).toBe('Unable to resolve path /error.')
    }

    // A backend without the Decoupled Router installed answers the router path
    // with Drupal's own HTML 404 rather than a router document, and the client
    // says so instead of passing the page on. The stub states that case
    // directly, since the mock answers the path like any other 404.
    //
    // The response resolves rather than rejects, because the router asks for
    // anything under 500, and it is handed over inside a client, because the
    // router's own `axios` option is settings for an instance it creates. The
    // client takes an instance only when it is a function.
    const brokenAxios = jest.fn()
    brokenAxios.get = jest.fn(async () => ({
      status: 404,
      statusText: 'Not Found',
      headers: { 'content-type': 'text/html; charset=UTF-8' },
      data: '<html><body>The requested page could not be found.</body></html>',
    }))
    const brokenRouter = new DruxtRouter('https://example.com', {
      druxtClient: new (require('druxt').DruxtClient)('https://example.com', {
        axios: brokenAxios,
      }),
    })
    let brokenError
    try {
      await brokenRouter.getRoute('/broken-router')
    } catch (err) {
      brokenError = err
    }
    expect(brokenAxios.get).toHaveBeenCalled()
    expect(brokenError).toBeDefined()
    expect(brokenError.response.status).toBe(404)
    expect(brokenError.response.data.errors[0].detail).toBe(
      'Please ensure the Decoupled Router module is installed and configured correctly.',
    )
  })
})
