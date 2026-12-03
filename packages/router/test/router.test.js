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
    Object.keys(router.druxt.index).forEach((key) => delete router.druxt.index[key])
  })

  test('constructor', () => {
    // Throw error if 'baseUrl' not provided.
    expect(() => { return new DruxtRouter() }).toThrow('The \'baseUrl\' parameter is required.')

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
      axios: { headers }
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
    expect(router.buildQueryUrl('url', { getQueryString: () => 'query' })).toBe('url?query')
    expect(router.buildQueryUrl('url', { query: 'string' })).toBe('url?query=string')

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
            detail: 'Some resources have been omitted because of insufficient authorization.',
            links: {
              help: null,
              item: {
                meta: {
                  detail: 'The current user is not allowed to GET the selected resource. The \'administer node fields\' permission is required.'
                }
              }
            }
          }
        }
      }
    }
    try {
      router.checkPermissions(res)
    } catch(err) {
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
    } catch(err) {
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
    expect(Object.values(index).filter((entry) => typeof entry.href !== 'string')).toStrictEqual([])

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
      redirect: [{ to: '/' }]
    })
    expect(redirect).toBe('/')

    // Root redirect.
    redirect = router.getRedirect('/', {
      isHomePath: true
    })
    expect(redirect).toBe(false)

    redirect = router.getRedirect('/node/1', {
      isHomePath: true
    })
    expect(redirect).toBe('/')

    // The backend reports the default langcode for an unprefixed path, so "/"
    // is the home path and must not bounce to "/en".
    redirect = router.getRedirect('/', {
      isHomePath: true,
      props: { langcode: 'en' }
    })
    expect(redirect).toBe(false)

    // A prefixed home path still resolves to itself.
    redirect = router.getRedirect('/es', {
      isHomePath: true,
      props: { langcode: 'es' }
    })
    expect(redirect).toBe(false)

    // Anything else still redirects to the prefixed home path.
    redirect = router.getRedirect('/node/1', {
      isHomePath: true,
      props: { langcode: 'es' }
    })
    expect(redirect).toBe('/es')

    // Clean url redirect.
    redirect = router.getRedirect('/node/2', {
      canonical: 'https://example.com/clean-url'
    })
    expect(redirect).toBe('/clean-url')

    // A null path does not redirect.
    redirect = router.getRedirect(null, {})
    expect(redirect).toBe(false)

    // Querystring.
    redirect = router.getRedirect('/?querystring', {
      isHomePath: true
    })
    expect(redirect).toBe(false)

    redirect = router.getRedirect('/clean-url?querystring', {
      canonical: 'https://example.com/clean-url'
    })
    expect(redirect).toBe(false)
  })

  // @deprecated
  test('getResource', async () => {
    const mockPage = await getMockResource('node--page')
    const entity = await router.getResource({ type: mockPage.data.type, id: mockPage.data.id })
    expect(entity).toHaveProperty('type', mockPage.data.type)

    try {
      await router.getResource({ id: 'test', type: 'missing' })
    } catch(err) {
      expect(err.response.status).toBe(404)
      expect(err.response.statusText).toBe('Not Found')
    }
    expect(mockAxios.get).toHaveBeenLastCalledWith('/jsonapi/missing/test', undefined)

    const empty = await router.getResource()
    expect(empty).toBe(false)
  })

  // @deprecated
  test('getResources', async () => {
    const resources = await router.getResources('node--page')
    expect(mockAxios.get).toHaveBeenLastCalledWith(`/en/jsonapi/node/page`, undefined)
    expect(resources.length).toBe(1)

    await router.getResources('node--page', { 'filter[status]': 1 })
    expect(mockAxios.get).toHaveBeenLastCalledWith(`/en/jsonapi/node/page?filter%5Bstatus%5D=1`, undefined)

    const noResource = await router.getResources()
    expect(noResource).toBe(false)

    const query = new DrupalJsonApiParams().addFields('node--recipe', []).addPageLimit(5)
    await router.getResources('node--recipe', query, { all: true })
    expect(mockAxios.get).toHaveBeenLastCalledWith(`/en/jsonapi/node/recipe?page%5Boffset%5D=5&page%5Blimit%5D=5&fields%5Bnode--recipe%5D=`, undefined)
  })

  test('getResourceByRoute', async () => {
    const mockPage = await getMockResource('node--page')
    const mockRoute = await getMockRoute(`/node/${mockPage.data.attributes.drupal_internal__nid}`)
    const entity = await router.getResourceByRoute(mockRoute.data)

    expect(entity).toHaveProperty('id', mockPage.data.id)
    expect(entity).toHaveProperty('type', mockPage.data.type)
  })

  describe('getRoute passes on a langcode only for a route Drupal serves under a language prefix', () => {
    // Decoupled Router's answer for a path, as `druxt.get` hands it over.
    const answer = (data, client = router) => {
      client.druxt.get = jest.fn(async () => ({ status: 200, data }))
    }
    const entity = (langcode) => ({ canonical: 'unused', langcode, uuid: 'a-uuid' })
    const view = (langcode) => ({ display_id: 'page_1', langcode, uuid: 'a-uuid', view_id: 'recipes' })
    const node = (root) => ({ resourceName: 'node--page', individual: `${root}/node/page/a-uuid` })

    test('a site without language prefixes gets none, though Drupal names the language', async () => {
      // Decoupled Router 2.1.0 reports the langcode of every translatable entity.
      answer({ entity: entity('en'), jsonapi: node(`${baseUrl}/jsonapi`) })
      const route = await router.getRoute('/node/1')
      expect(route.props).toStrictEqual({ langcode: undefined, type: 'node--page', uuid: 'a-uuid' })
    })

    test('a language served under a prefix keeps its langcode', async () => {
      answer({ entity: entity('es'), jsonapi: node(`${baseUrl}/es/jsonapi`) })
      expect((await router.getRoute('/es/recipes/gazpacho')).props.langcode).toBe('es')

      // A prefix that is not the langcode. The langcode also picks the component, so it stays the language.
      answer({ entity: entity('es'), jsonapi: node(`${baseUrl}/spanish/jsonapi`) })
      expect((await router.getRoute('/spanish/recipes/gazpacho')).props.langcode).toBe('es')

      // Drupal doesn't name a language, so the prefix alone gives none.
      answer({ entity: entity(undefined), jsonapi: node(`${baseUrl}/es/jsonapi`) })
      expect((await router.getRoute('/es/recipes/gazpacho')).props.langcode).toBeUndefined()
    })

    test('the default language served without a prefix gets none', async () => {
      answer({ entity: entity('en'), jsonapi: node(`${baseUrl}/jsonapi`) })
      expect((await router.getRoute('/recipes/gazpacho')).props.langcode).toBeUndefined()
    })

    test('the base path stands in for a missing resource URL', async () => {
      answer({ entity: entity('es'), jsonapi: { resourceName: 'node--page', basePath: '/es/jsonapi' } })
      expect((await router.getRoute('/es/recipes/gazpacho')).props.langcode).toBe('es')

      answer({ entity: entity('en'), jsonapi: { resourceName: 'node--page', basePath: '/jsonapi' } })
      expect((await router.getRoute('/node/1')).props.langcode).toBeUndefined()
    })

    test('an answer that does not show the JSON:API path keeps the langcode Drupal gave', async () => {
      answer({ entity: entity('es'), jsonapi: { resourceName: 'node--page' } })
      expect((await router.getRoute('/es/recipes/gazpacho')).props.langcode).toBe('es')

      answer({ entity: entity(undefined), jsonapi: { resourceName: 'node--page' } })
      expect((await router.getRoute('/node/1')).props.langcode).toBeUndefined()

      answer({ view: view(null), jsonapi: { resourceName: 'view--view' } })
      expect((await router.getRoute('/recipes')).props.langcode).toBeUndefined()
    })

    test('a Drupal in a subdirectory has its prefix after the directory', async () => {
      const subdirectory = new DruxtRouter(`${baseUrl}/drupal`, { axios })
      answer({ entity: entity('es'), jsonapi: node(`${baseUrl}/drupal/es/jsonapi`) }, subdirectory)
      expect((await subdirectory.getRoute('/es/recipes/gazpacho')).props.langcode).toBe('es')

      answer({ entity: entity('en'), jsonapi: node(`${baseUrl}/drupal/jsonapi`) }, subdirectory)
      expect((await subdirectory.getRoute('/node/1')).props.langcode).toBeUndefined()
    })

    test('the endpoint option says where the prefix ends', async () => {
      const custom = new DruxtRouter(baseUrl, { axios, endpoint: '/api/v1' })
      answer({ entity: entity('es'), jsonapi: node(`${baseUrl}/es/api/v1`) }, custom)
      expect((await custom.getRoute('/es/recipes/gazpacho')).props.langcode).toBe('es')

      answer({ entity: entity('en'), jsonapi: node(`${baseUrl}/api/v1`) }, custom)
      expect((await custom.getRoute('/node/1')).props.langcode).toBeUndefined()
    })

    test('an endpoint named like the language prefix is not taken for it', async () => {
      const custom = new DruxtRouter(baseUrl, { axios, endpoint: '/en' })
      answer({ entity: entity('en'), jsonapi: node(`${baseUrl}/en/en`) }, custom)
      expect((await custom.getRoute('/en/recipes/gazpacho')).props.langcode).toBe('en')

      answer({ entity: entity('en'), jsonapi: node(`${baseUrl}/en`) }, custom)
      expect((await custom.getRoute('/recipes/gazpacho')).props.langcode).toBeUndefined()

      // The base path ends at the endpoint, so it shows the same without a resource URL.
      answer({ entity: entity('en'), jsonapi: { resourceName: 'node--page', basePath: '/en/en' } }, custom)
      expect((await custom.getRoute('/en/recipes/gazpacho')).props.langcode).toBe('en')

      // A resource served at a path of its own: the base path says where the endpoint ends.
      const articles = (root, basePath) => ({ resourceName: 'node--page', individual: `${root}/articles/a-uuid`, basePath })
      answer({ entity: entity('en'), jsonapi: articles(`${baseUrl}/en/en`, '/en/en') }, custom)
      expect((await custom.getRoute('/en/recipes/gazpacho')).props.langcode).toBe('en')

      answer({ entity: entity('en'), jsonapi: articles(`${baseUrl}/en`, '/en') }, custom)
      expect((await custom.getRoute('/recipes/gazpacho')).props.langcode).toBeUndefined()

      // The endpoint twice over, with nothing to say which is the prefix: the langcode Drupal gave stays.
      const views = (root) => ({ resourceName: 'view--view', individual: `${root}/views/a-uuid`, basePath: '/en' })
      answer({ view: view('en'), jsonapi: views(`${baseUrl}/en/en`) }, custom)
      expect((await custom.getRoute('/en/recipes')).props.langcode).toBe('en')

      answer({ view: view('en'), jsonapi: views(`${baseUrl}/en`) }, custom)
      expect((await custom.getRoute('/recipes')).props.langcode).toBeUndefined()

      // The same with an endpoint of two segments, where the second place it is found overlaps the first.
      const doubled = new DruxtRouter(baseUrl, { axios, endpoint: '/en/en' })
      const doubledViews = (root) => ({ resourceName: 'view--view', individual: `${root}/views/a-uuid`, basePath: '/en/en' })
      answer({ view: view('en'), jsonapi: doubledViews(`${baseUrl}/en/en/en`) }, doubled)
      expect((await doubled.getRoute('/en/recipes')).props.langcode).toBe('en')

      answer({ view: view('en'), jsonapi: doubledViews(`${baseUrl}/en/en`) }, doubled)
      expect((await doubled.getRoute('/recipes')).props.langcode).toBeUndefined()

      // A base path the resource URL isn't under says nothing about it, as a view's can be without its prefix.
      answer({ view: view('es'), jsonapi: { resourceName: 'view--view', individual: `${baseUrl}/es/en/views/a-uuid`, basePath: '/en' } }, custom)
      expect((await custom.getRoute('/es/recipes')).props.langcode).toBe('es')
    })

    test('a view follows the same rule', async () => {
      const jsonapi = (root) => ({ resourceName: 'view--view', individual: `${root}/view/view/a-uuid`, basePath: '/jsonapi' })
      answer({ view: view('en'), jsonapi: jsonapi(`${baseUrl}/jsonapi`) })
      expect((await router.getRoute('/recipes')).props.langcode).toBeUndefined()

      answer({ view: view('es'), jsonapi: jsonapi(`${baseUrl}/es/jsonapi`) })
      expect((await router.getRoute('/es/recipes')).props).toStrictEqual({
        displayId: 'page_1', langcode: 'es', type: 'view--view', uuid: 'a-uuid', viewId: 'recipes'
      })
    })

    test('the home path of a site without prefixes redirects to the root, not to a langcode', async () => {
      answer({ isHomePath: true, entity: entity('en'), jsonapi: node(`${baseUrl}/jsonapi`) })
      const route = await router.getRoute('/node/1')
      expect(router.getRedirect('/node/1', route)).toBe('/')
    })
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
    } catch(err) {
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
      druxtClient: new (require('druxt').DruxtClient)('https://example.com', { axios: brokenAxios }),
    })
    let brokenError
    try {
      await brokenRouter.getRoute('/broken-router')
    } catch(err) {
      brokenError = err
    }
    expect(brokenAxios.get).toHaveBeenCalled()
    expect(brokenError).toBeDefined()
    expect(brokenError.response.status).toBe(404)
    expect(brokenError.response.data.errors[0].detail)
      .toBe('Please ensure the Decoupled Router module is installed and configured correctly.')
  })
})
