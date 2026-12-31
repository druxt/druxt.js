// cspell:ignore Bmore (a percent-encoded plus before a word)
import { describe, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { DruxtClient, clearHttpCache } from '../../packages/client/src'
import { DruxtRouter, homePathFor } from '../../packages/router/src/runtime/router'
import { buildRouteError } from '../../packages/router/src/runtime/utils/errors'
import { useDruxtRouterStore } from '../../packages/router/src/runtime/store'
import { BASE_URL, drupal, homeRoute, index, json, pageRoute, recipeRoute, requested, translatePath } from './fake-drupal'
import { INHERITED_KEYS } from '../inherited'

const storeFor = (router: DruxtRouter) => {
  const pinia = createPinia()
  pinia.use(() => ({ $druxtRouter: () => router }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
  return useDruxtRouterStore()
}

const site = () => {
  const { fetch, calls } = drupal({
    'GET /jsonapi': index(),
    'GET /es/jsonapi': index('/es'),
    'GET /router/translate-path?path=/': translatePath(homeRoute),
    'GET /router/translate-path?path=/en/node': translatePath(homeRoute),
    'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
    'GET /router/translate-path?path=/bare': translatePath({ resolved: `${BASE_URL}/bare`, isHomePath: false }),
    'GET /router/translate-path?path=/about': translatePath(pageRoute),
    'GET /router/translate-path?path=/missing': translatePath({ message: 'Unable to resolve path /missing.', details: 'No match.' }, 404),
    'GET /router/translate-path?path=/forbidden': translatePath({ errors: [] }, 403),
    'GET /router/translate-path?path=/html': () => new Response('<html>Not Found</html>', { status: 404, headers: { 'content-type': 'text/html' } }),
    'GET /router/translate-path?path=/broken': translatePath({}, 500),
    [`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht' } } },
    [`GET /es/jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht (es)' } } },
  })
  const druxtClient = new DruxtClient(BASE_URL, { fetch, cache: {} })
  return { calls, druxtClient, router: new DruxtRouter(BASE_URL, { druxtClient }) }
}

describe('DruxtRouter', () => {
  // Decoupled Router resolves an unprefixed request in the default language. So a path under a language's prefix is
  // asked for under that prefix, and Drupal answers in the path's own language: its redirects, its labels and its
  // access checks.
  describe('the language prefix of a translate-path request', () => {
    const prefixed = (prefixes?: Record<string, string>) => {
      const { fetch, calls } = drupal({ 'GET /jsonapi': index() })
      const druxtClient = new DruxtClient(BASE_URL, { fetch, cache: {} })
      const router = new DruxtRouter(BASE_URL, { druxtClient, prefixes })
      return { router, asked: async (path: string) => {
        calls.length = 0
        await router.getRoute(path).catch(() => undefined)
        return requested(calls).filter((call) => call.includes('translate-path'))
      } }
    }

    it('asks under the prefix a path starts with, and keeps the prefix in the path', async () => {
      const { asked } = prefixed({ en: '', es: 'spanish' })
      expect(await asked('/spanish/recipes')).toEqual(['GET /spanish/router/translate-path?path=/spanish/recipes'])
      expect(await asked('/spanish')).toEqual(['GET /spanish/router/translate-path?path=/spanish'])
    })

    it('asks unprefixed for a path with no prefix, or with a segment that only starts like one', async () => {
      const { asked } = prefixed({ en: '', es: 'spanish' })
      expect(await asked('/recipes')).toEqual(['GET /router/translate-path?path=/recipes'])
      expect(await asked('/spanish-food/recipes')).toEqual(['GET /router/translate-path?path=/spanish-food/recipes'])
      expect(await asked('/')).toEqual(['GET /router/translate-path?path=/'])
    })

    it('asks unprefixed when the site has no prefixes, as a site with one language', async () => {
      expect(await prefixed().asked('/es/recipes')).toEqual(['GET /router/translate-path?path=/es/recipes'])
      expect(await prefixed({ en: '' }).asked('/es/recipes')).toEqual(['GET /router/translate-path?path=/es/recipes'])
    })

    it('percent-encodes the prefix as one segment, whichever way the path writes it', async () => {
      const { asked } = prefixed({ en: '', fr: 'français' })
      expect(await asked('/français/recipes')).toEqual(['GET /fran%C3%A7ais/router/translate-path?path=/fran%25C3%25A7ais/recipes'])
      expect(await asked('/fran%C3%A7ais/recipes')).toEqual(['GET /fran%C3%A7ais/router/translate-path?path=/fran%25C3%25A7ais/recipes'])
    })

    // 0.33.0 asked under a prefix with a character a URL reserves as one path segment. A `#` written out would end
    // the request's path before the endpoint.
    it('asks under a prefix with a character a URL reserves as one path segment', async () => {
      const { asked } = prefixed({ en: '', fr: 'a%23b' })
      expect(await asked('/a%23b/recipes')).toEqual(['GET /a%23b/router/translate-path?path=/a%2523b/recipes'])
    })

    it('asks for the language\'s front page under its prefix with a trailing slash, as with none', async () => {
      const { asked } = prefixed({ en: '', es: 'spanish' })
      expect(await asked('/spanish/')).toEqual(['GET /spanish/router/translate-path?path=/spanish/'])
    })

    it('finds a prefix percent-encoded in lower case, and none in text that is not valid percent-encoding', async () => {
      const { asked } = prefixed({ en: '', fr: 'français' })
      const lookup = ['GET /fran%C3%A7ais/router/translate-path?path=/fran%25C3%25A7ais/recipes']
      expect(await asked('/fran%c3%a7ais/recipes')).toEqual(lookup)
      expect(await asked('/fran%C3%A7ais')).toEqual(['GET /fran%C3%A7ais/router/translate-path?path=/fran%25C3%25A7ais'])
      // `%E7` alone is not UTF-8, so this is no known prefix.
      expect(await asked('/fran%E7ais/recipes')).toEqual(['GET /router/translate-path?path=/fran%2525E7ais/recipes'])
    })

    // Decoupled Router reads the parameter's value as the path of a URL, and decodes it once more than the query.
    // So the lookup sends the path as Drupal writes it in a URL, encoded again for the query.
    //
    // A path reaches the router in more than one spelling. The browser's URL has an alias's `+` as `%2B`, and
    // Vue Router gives that same path with a `+`, as it does on a hard load. Both are one path.
    it('sends the path as Drupal writes it in a URL, whichever way the path is spelled', async () => {
      const { asked } = prefixed()
      const lookup = ['GET /router/translate-path?path=/research%2526development%252Bmore']
      expect(await asked('/research%26development%2Bmore')).toEqual(lookup)
      expect(await asked('/research&development+more')).toEqual(lookup)
      expect(await asked('/a b/c')).toEqual(['GET /router/translate-path?path=/a%2520b/c'])
      expect(await asked('/a%20b/c')).toEqual(['GET /router/translate-path?path=/a%2520b/c'])
      // A slash a segment encodes stays part of its segment.
      expect(await asked('/a%2Fb/c')).toEqual(['GET /router/translate-path?path=/a%252Fb/c'])
      // Not valid percent-encoding, so it is encoded as written.
      expect(await asked('/100%')).toEqual(['GET /router/translate-path?path=/100%2525'])
      expect(await asked('/recipes/deep-mediterranean_quiche.html')).toEqual(['GET /router/translate-path?path=/recipes/deep-mediterranean_quiche.html'])
    })

    it('reads the prefix from the path alone, not from its query', async () => {
      const { router } = prefixed({ en: '', es: 'spanish' })
      expect(router.pathPrefix('/spanish/recipes?page=1')).toBe('spanish')
      expect(router.pathPrefix('/recipes?next=/spanish/recipes')).toBe('')
      expect(router.pathPrefix('/spanish#top')).toBe('spanish')
    })
  })

  it('reuses a given client', () => {
    const { druxtClient, router } = site()
    expect(router.druxt).toBe(druxtClient)
  })

  // Without a client of its own to reuse, the router makes one from the same arguments.
  it('needs a base URL, and makes its own client from the options when given none', async () => {
    expect(() => new DruxtRouter(undefined as unknown as string)).toThrow('The \'baseUrl\' parameter is required.')

    const { fetch, calls } = drupal({ 'GET /router/translate-path?path=/about': translatePath(pageRoute) })
    const router = new DruxtRouter(BASE_URL, { fetch, headers: { 'X-DruxtRouter': 'yes' } })
    expect((await router.getRoute('/about')).label).toBe('About')
    expect(new Headers(calls[0]!.headers).get('X-DruxtRouter')).toBe('yes')
  })

  it('resolves a Views route and an entity route, with their components and props', async () => {
    const { router } = site()
    const home = await router.getRoute('/')
    expect(home).toMatchObject({ type: 'views', component: 'druxt-view', isHomePath: true, label: 'Home', resolvedPath: '/en/node' })
    expect(home.props).toEqual({ displayId: 'page_1', langcode: 'en', type: 'view--view', uuid: homeRoute.view.uuid, viewId: 'frontpage' })

    const recipe = await router.getRoute('/node/1')
    expect(recipe).toMatchObject({ type: 'entity', component: 'druxt-entity', isHomePath: false, label: 'Borscht' })
    expect(recipe.props).toEqual({ langcode: 'en', type: 'node--recipe', uuid: recipeRoute.entity.uuid })
  })

  // `get()` is the one call a site's own code makes for a path: the route, and where the path redirects to.
  describe('get()', () => {
    it('gives an entity route with its component, type and props, and the redirect to its clean path', async () => {
      const { router } = site()
      const { redirect, route } = await router.get('/node/1')
      expect(route).toMatchObject({ type: 'entity', component: 'druxt-entity', label: 'Borscht' })
      expect(route.props).toEqual({ langcode: 'en', type: 'node--recipe', uuid: recipeRoute.entity.uuid })
      expect(redirect).toEqual({ to: '/en/recipes/borscht', status: 301 })
    })

    it('gives a Views route with its component, type and props, and no redirect from the root', async () => {
      const { router } = site()
      const { redirect, route } = await router.get('/')
      expect(route).toMatchObject({ type: 'views', component: 'druxt-view', label: 'Home' })
      expect(route.props).toEqual({ displayId: 'page_1', langcode: 'en', type: 'view--view', uuid: homeRoute.view.uuid, viewId: 'frontpage' })
      expect(redirect).toBeUndefined()
    })

    it('rejects with the 404 and Decoupled Router\'s message for a path Drupal cannot resolve', async () => {
      const { router } = site()
      await expect(router.get('/missing')).rejects.toMatchObject({ response: { status: 404, data: { message: 'Unable to resolve path /missing.' } } })
    })
  })

  // The record a page carries in its payload, and a breadcrumb stores one of per parent: pathnames, never the backend.
  it('keeps only pathnames in a route, with no JSON:API links or canonical URL on the backend', async () => {
    const { router } = site()
    for (const path of ['/', '/node/1', '/about']) {
      const route = await router.getRoute(path)
      expect(route).not.toHaveProperty('jsonapi')
      expect(route).not.toHaveProperty('canonical')
      expect(route.entity ?? {}).not.toHaveProperty('canonical')
      expect(JSON.stringify(route)).not.toContain(new URL(BASE_URL).host)
    }
    const recipe = await router.getRoute('/node/1')
    expect(recipe).toMatchObject({ isHomePath: false, label: 'Borscht', resolvedPath: '/en/recipes/borscht' })
    expect(recipe.entity).toEqual({ type: 'node', bundle: 'recipe', id: '1', uuid: recipeRoute.entity.uuid, langcode: 'en' })
  })

  it('stores pathnames only, from getRoute() and from addRoute() given a whole Decoupled Router route', async () => {
    const { router } = site()
    const store = storeFor(router)
    await store.getRoute('/node/1')
    store.addRoute({ path: '/given', route: { ...recipeRoute, resolvedPath: '/en/recipes/borscht', isHomePath: false } as never })
    for (const path of ['/node/1', '/given']) {
      expect(store.routes[path]).not.toHaveProperty('jsonapi')
      expect(store.routes[path]!.entity).not.toHaveProperty('canonical')
      expect(JSON.stringify(store.routes[path])).not.toContain(new URL(BASE_URL).host)
    }
    expect(store.routes['/given']).toMatchObject({ label: 'Borscht', entity: { uuid: recipeRoute.entity.uuid } })
    // A view's response also has the URL of its results, under `jsonapi_views`.
    store.addRoute({ path: '/view', route: { ...homeRoute, resolvedPath: '/en/node' } as never })
    expect(store.routes['/view']).not.toHaveProperty('jsonapi_views')
    expect(JSON.stringify(store.routes['/view'])).not.toContain(new URL(BASE_URL).host)
    expect(store.routes['/view']).toMatchObject({ label: 'Home', view: { view_id: 'frontpage' } })
  })

  it('leaves absent route fields undefined, so optional chaining narrows them', async () => {
    const { router } = site()
    const route = await router.getRoute('/about')
    expect(route.error).toBeUndefined()
    expect('error' in route).toBe(false)
    expect('redirect' in route).toBe(false)
    expect('label' in route).toBe(true)
    const bare = await router.getRoute('/bare')
    expect('label' in bare).toBe(false)
    expect('redirect' in bare).toBe(false)
    expect(route.props?.uuid).toBeDefined()
    // A failed lookup reaches the store as an error route with nothing else.
    const missing = await storeFor(router).getRoute('/missing')
    expect(missing.error?.statusCode).toBe(404)
    expect(missing.props).toBeUndefined()
  })

  it('throws the client\'s error for a path Drupal cannot resolve, with Decoupled Router\'s message', async () => {
    const { router } = site()
    await expect(router.getRoute('/missing')).rejects.toMatchObject({ response: { status: 404 } })
    await expect(router.getRoute('/broken')).rejects.toMatchObject({ response: { status: 500 } })
  })

  it('names the home path of a route\'s language', () => {
    expect(homePathFor({ props: { langcode: 'en' } })).toBe('/en')
    expect(homePathFor({ props: {} })).toBe('/')
    expect(homePathFor({})).toBe('/')
  })

  // Drupal gives the clean path as a URL has it, and Vue Router gives the page's path with an `&` or a `+` as text.
  // Compared as written, the page would redirect to itself for ever.
  it('redirects to the clean path of a route, and not when the path is that same path in another spelling', () => {
    const route = { type: 'entity', resolvedPath: '/research%26development%2Bmore', props: { langcode: 'en', type: 'node--page', uuid: 'u' } }
    const router = new DruxtRouter(BASE_URL, { prefixes: { en: '' } })
    expect(router.getRedirect('/node/5', route)).toEqual({ to: '/research%26development%2Bmore', status: 301 })
    expect(router.getRedirect('/node/5?page=2', route)).toEqual({ to: '/research%26development%2Bmore?page=2', status: 301 })
    expect(router.getRedirect('/research%26development%2Bmore', route)).toBeUndefined()
    expect(router.getRedirect('/research&development+more', route)).toBeUndefined()
    expect(router.getRedirect('/caf%C3%A9', { ...route, resolvedPath: '/café' })).toBeUndefined()
  })

  // An entity front page reports the entity's langcode, which is `en` on a site that serves English with no prefix.
  it('sends the front page\'s alias to the root its language is served under, by the site\'s prefixes', () => {
    const front = { type: 'entity', isHomePath: true, resolvedPath: '/getting-started', props: { langcode: 'en', type: 'node--page', uuid: 'u' } }
    // A site that serves English unprefixed: the front page is `/`, never `/en`, which no route answers.
    const plain = new DruxtRouter(BASE_URL, { prefixes: { en: '' } })
    expect(plain.getRedirect('/getting-started', front)).toEqual({ to: '/', status: 301 })
    expect(plain.getRedirect('/', front)).toBeUndefined()
    expect(plain.homePath(front)).toBe('/')
    // A site that serves English under `/english`: the prefixed root.
    const prefixed = new DruxtRouter(BASE_URL, { prefixes: { en: 'english' } })
    expect(prefixed.getRedirect('/english/getting-started', front)).toEqual({ to: '/english', status: 301 })
    expect(prefixed.getRedirect('/english', front)).toBeUndefined()
    expect(prefixed.homePath(front)).toBe('/english')
    expect(homePathFor(front, { en: '' })).toBe('/')
    expect(homePathFor(front, { en: 'english' })).toBe('/english')
    // Without the site's prefixes, as a router made by hand, the langcode is the prefix, as before.
    expect(homePathFor(front)).toBe('/en')
    // A router on a client that knows the prefixes reads them from it, for the home path as for a redirect.
    const shared = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { prefixes: { en: '' } }) })
    expect(shared.homePath(front)).toBe('/')
    expect(shared.getRedirect('/getting-started', front)).toEqual({ to: '/', status: 301 })
  })

  it('redirects to the front page, to a canonical path, and not to itself', async () => {
    const { router } = site()
    const home = await router.getRoute('/')
    expect(router.getRedirect('/en/node', home)).toEqual({ to: '/en', status: 301 })
    expect(router.getRedirect('/', { ...home, props: {} })).toBeUndefined()
    // The front page reports the default langcode. The root is already its home path, with the langcode kept too.
    expect(home.props?.langcode).toBe('en')
    expect(router.getRedirect('/', home)).toBeUndefined()
    expect(router.getRedirect('/en', home)).toBeUndefined()
    const recipe = await router.getRoute('/node/1')
    expect(router.getRedirect('/node/1', recipe)).toEqual({ to: '/en/recipes/borscht', status: 301 })
    expect(router.getRedirect('/en/recipes/borscht', recipe)).toBeUndefined()
    expect(router.getRedirect('/old', { redirect: [{ from: '/old', to: '/new', status: '301' }] })).toEqual({ to: '/new', status: 301 })
  })

  it('keeps the status of a Drupal redirect, and defaults to 302 when it gives none', () => {
    const router = new DruxtRouter('https://drupal.test')
    expect(router.getRedirect('/temp-old', { redirect: [{ from: '/temp-old', to: '/modules', status: '302' }] })).toEqual({ to: '/modules', status: 302 })
    expect(router.getRedirect('/perm-old', { redirect: [{ from: '/perm-old', to: '/modules', status: '301' }] })).toEqual({ to: '/modules', status: 301 })
    expect(router.getRedirect('/old', { redirect: [{ from: '/old', to: '/new' } as never] })).toEqual({ to: '/new', status: 302 })
    expect(router.getRedirect('/old', { redirect: [{ from: '/old', to: '/new', status: '200' }] })).toEqual({ to: '/new', status: 302 })
  })

  // A site's Redirect module saves one of these with each redirect, and Decoupled Router reports it as a string.
  it.each(['301', '302', '303', '307', '308'])('keeps the status %s of a redirect saved in Drupal', (status) => {
    const router = new DruxtRouter('https://drupal.test')
    expect(router.getRedirect('/old', { redirect: [{ from: '/old', to: '/new', status }] })).toEqual({ to: '/new', status: Number(status) })
  })

  it('redirects to the home path and the clean path permanently', () => {
    const router = new DruxtRouter('https://drupal.test')
    expect(router.getRedirect('/node/1', { isHomePath: true, props: {} })).toEqual({ to: '/', status: 301 })
    expect(router.getRedirect('/node/2', { type: 'entity', resolvedPath: '/about', props: {} })).toEqual({ to: '/about', status: 301 })
    // A route no type matched has no clean path to send the visitor to.
    expect(router.getRedirect('/node/2', { resolvedPath: '/about', props: {} })).toBeUndefined()
  })

  // 1.x took a call with no path, as from code that wants Drupal's own redirect alone.
  it('takes a call with no path: Drupal\'s redirect is given, and a route with none does not redirect', () => {
    const router = new DruxtRouter('https://drupal.test')
    const none = null as unknown as string
    expect(router.getRedirect(none, {})).toBeUndefined()
    expect(router.getRedirect(none, { redirect: [{ from: '/old', to: '/', status: '301' }] })).toEqual({ to: '/', status: 301 })
    // The front page's route still names its home path.
    expect(router.getRedirect(undefined as unknown as string, { isHomePath: true, props: {} })).toEqual({ to: '/', status: 301 })
  })

  describe('route errors', () => {
    // A Drupal without Decoupled Router answers the lookup with a 404 page of its own.
    const hint = 'Please ensure the Decoupled Router module is installed and configured correctly.'

    it('says to check the Decoupled Router module when the lookup\'s 404 is not Decoupled Router\'s own', async () => {
      const { router } = site()
      await expect(router.getRoute('/html')).rejects.toMatchObject({ message: expect.stringContaining(hint), response: { status: 404, data: { errors: [{ detail: hint }] } } })
      // Decoupled Router's own 404 says what it could not resolve.
      await expect(router.getRoute('/missing')).rejects.toMatchObject({ message: expect.not.stringContaining(hint), response: { data: { errors: [{ detail: 'Unable to resolve path /missing.\nNo match.' }] } } })
    })

    // The store's route error names no module: its message is Drupal's own, or else the status's reason phrase. So
    // the hint goes to the log, where the person who runs the site reads it.
    it('logs that hint when the store looks such a path up, and for no other 4xx', async () => {
      const { router } = site()
      const warn = vi.spyOn(router.druxt.log, 'warn').mockImplementation(() => {})
      const store = storeFor(router)
      expect((await store.getRoute('/html')).error).toEqual({ statusCode: 404, message: 'Not Found' })
      expect(warn.mock.calls).toEqual([[hint]])
      await store.getRoute('/missing')
      await store.getRoute('/forbidden')
      expect(warn).toHaveBeenCalledTimes(1)
    })

    it('keeps the backend address out of a 5xx route error, and out of its details outside dev', async () => {
      const { router } = site()
      const { error } = await storeFor(router).getRoute('/broken')
      expect(error).toEqual({ statusCode: 500, message: 'The Drupal backend could not be reached.' })
      expect(error && 'details' in error).toBe(false)
    })

    it('puts the client error in details in dev', () => {
      const failure = { message: '500\n\nURL: https://drupal.test/router/translate-path', response: { status: 500 } }
      const { error } = buildRouteError(failure, true)
      expect(error.message).not.toContain('drupal.test')
      expect(error.details).toContain('drupal.test')
    })

    it('never puts the client text in the message of a 4xx', async () => {
      const { router } = site()
      const store = storeFor(router)
      const missing = await store.getRoute('/missing')
      expect(missing.error).toEqual({ statusCode: 404, message: 'Unable to resolve path /missing.' })
      const forbidden = await store.getRoute('/forbidden')
      expect(forbidden.error).toEqual({ statusCode: 403, message: 'Forbidden' })
      const html = await store.getRoute('/html')
      expect(html.error).toEqual({ statusCode: 404, message: 'Not Found' })
    })
  })

  it('getResourceByRoute() fetches the entity, under the route\'s prefix', async () => {
    const { router } = site()
    const recipe = await router.getRoute('/node/1')
    expect((await router.getResourceByRoute(recipe))?.attributes?.title).toBe('Borscht')
    expect((await router.getResourceByRoute({ ...recipe, prefix: 'es' }))?.attributes?.title).toBe('Borscht (es)')
  })

  // A site's own route types take the place of the default `entity` and `views` types.
  describe('the types option', () => {
    it('replaces the default route types, and gives a route the first type whose property the response has', async () => {
      const { druxtClient } = site()
      const router = new DruxtRouter(BASE_URL, { druxtClient, types: [
        { type: 'recipe', canonical: 'https://drupal.test/a/fixed/path?page=1', component: 'my-recipe', property: 'entity', props: { fixed: true } },
        { type: 'second', component: 'my-second', property: 'entity' },
      ] })
      const recipe = await router.getRoute('/node/1')
      // A canonical and props given as values are used as they are, and the canonical is kept as a pathname.
      expect(recipe).toMatchObject({ type: 'recipe', component: 'my-recipe', resolvedPath: '/a/fixed/path', props: { fixed: true } })
      expect(recipe).not.toHaveProperty('property')

      // The front page is a Views route. The default `views` type went with the default `entity` type.
      const home = await router.getRoute('/')
      expect(home).toMatchObject({ isHomePath: true, label: 'Home', resolvedPath: '/en/node' })
      expect(home.type).toBeUndefined()
      expect(home.component).toBeUndefined()
      expect(home.props).toBeUndefined()
    })

    // A route has one clean path, which the redirect and the canonical link both read. 1.x kept a type's canonical
    // apart, and a route of a type with none did not redirect.
    it('gives a route of a type with no canonical the path Decoupled Router resolved, and redirects to it', async () => {
      const { druxtClient } = site()
      const router = new DruxtRouter(BASE_URL, { druxtClient, types: [{ type: 'entity', component: 'my-entity', property: 'entity' }] })
      const route = await router.getRoute('/node/1')
      expect(route.resolvedPath).toBe('/en/recipes/borscht')
      expect(router.getRedirect('/node/1', route)).toEqual({ to: '/en/recipes/borscht', status: 301 })
      expect(router.getRedirect('/en/recipes/borscht', route)).toBeUndefined()
    })
  })

  // 1.x read the resource type from Decoupled Router's `jsonapi.resourceName`, which a stored route does not keep.
  it('getResourceByRoute() fetches the entity of a custom route type, whose props have no type', async () => {
    const { calls, druxtClient } = site()
    // The custom type of the constructor's own example.
    const router = new DruxtRouter(BASE_URL, { druxtClient, types: [{
      type: 'entity',
      canonical: (route) => route.entity?.canonical,
      component: 'my-entity-component',
      property: 'entity',
      props: (route) => ({ uuid: route.entity?.uuid }),
    }] })
    const route = await router.getRoute('/node/1')
    expect(route).toMatchObject({ component: 'my-entity-component', props: { uuid: recipeRoute.entity.uuid } })
    expect(route.props).not.toHaveProperty('type')
    expect((await router.getResourceByRoute(route))?.attributes?.title).toBe('Borscht')
    expect(requested(calls)).toContain(`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`)
  })

  // A site that names its resource types itself: the name is not the entity's type and bundle, and 1.x read it.
  it('getResourceByRoute() fetches the entity of a custom route type by the resource name Drupal gives it', async () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['recipes']),
      'GET /router/translate-path?path=/node/1': translatePath({ ...recipeRoute, jsonapi: { ...recipeRoute.jsonapi, resourceName: 'recipes' } }),
      [`GET /jsonapi/recipes/${recipeRoute.entity.uuid}`]: { data: { type: 'recipes', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht' } } },
    })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }), types: [{ type: 'entity', component: 'my-entity-component', property: 'entity', props: (route) => ({ uuid: route.entity?.uuid }) }] })
    const route = await router.getRoute('/node/1')
    // The name is kept with the entity, and Decoupled Router's links are not. The store keeps it too.
    expect(route.entity?.resourceName).toBe('recipes')
    expect(JSON.stringify(route)).not.toContain(BASE_URL)
    const store = storeFor(router)
    store.addRoute({ path: '/node/1', route })
    expect((await router.getResourceByRoute(store.routes['/node/1'] as typeof route))?.attributes?.title).toBe('Borscht')
    expect(requested(calls)).toContain(`GET /jsonapi/recipes/${recipeRoute.entity.uuid}`)
  })

  it('getResourceByRoute() fetches the entity of Decoupled Router\'s own data, by the resource name it gives', async () => {
    // A site that names its resource types itself: the name is not the entity's type and bundle.
    const data = { ...recipeRoute, jsonapi: { ...recipeRoute.jsonapi, resourceName: 'recipes' } }
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['recipes']),
      [`GET /jsonapi/recipes/${recipeRoute.entity.uuid}`]: { data: { type: 'recipes', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht' } } },
    })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
    expect((await router.getResourceByRoute(data as unknown as Parameters<DruxtRouter['getResourceByRoute']>[0]))?.attributes?.title).toBe('Borscht')
    expect(requested(calls)).toContain(`GET /jsonapi/recipes/${recipeRoute.entity.uuid}`)
  })

  // 0.x kept these (#1054, #1065): a route found by its path alone keeps the rest of the URL on a redirect.
  it('keeps the query and the hash on a redirect to the clean path and to the home path', () => {
    const router = new DruxtRouter('https://drupal.test', { prefixes: { en: '', es: 'es' } })
    const clean = { type: 'entity', resolvedPath: '/clean-url', props: {} }
    expect(router.getRedirect('/node/2?page=2#comments', clean)).toEqual({ to: '/clean-url?page=2#comments', status: 301 })
    expect(router.getRedirect('/clean-url?page=2#comments', clean)).toBeUndefined()
    expect(router.getRedirect('/node?page=2', { isHomePath: true, props: {} })).toEqual({ to: '/?page=2', status: 301 })
    expect(router.getRedirect('/es/node?page=2', { isHomePath: true, props: { langcode: 'es' } })).toEqual({ to: '/es?page=2', status: 301 })
    // A redirect Drupal gives is sent as Drupal wrote it.
    expect(router.getRedirect('/old?page=2', { redirect: [{ from: '/old', to: '/new', status: '301' }] })).toEqual({ to: '/new', status: 301 })
  })

  it('finds the home path from the path\'s own prefix for a route with no langcode, and compares prefixes decoded', () => {
    const router = new DruxtRouter('https://drupal.test', { prefixes: { en: '', es: 'spanish', fr: 'français' } })
    // An older Decoupled Router reports no langcode. The route was asked under the path's prefix, which is its own.
    expect(router.getRedirect('/spanish', { isHomePath: true, props: {} })).toBeUndefined()
    expect(router.getRedirect('/spanish/node', { isHomePath: true, props: {} })).toEqual({ to: '/spanish', status: 301 })
    expect(router.getRedirect('/node', { isHomePath: true, props: {} })).toEqual({ to: '/', status: 301 })
    // A browser percent-encodes a prefix that the options write as text.
    expect(router.getRedirect('/fran%C3%A7ais', { isHomePath: true, props: { langcode: 'fr' } })).toBeUndefined()
    expect(router.getRedirect('/fran%C3%A7ais/', { isHomePath: true, props: { langcode: 'fr' } })).toBeUndefined()
  })

  it('does not redirect a home path for its trailing slash, its query or its hash', () => {
    const router = new DruxtRouter('https://drupal.test', { prefixes: { en: '', es: 'spanish' } })
    for (const props of [{}, { langcode: 'es' }]) {
      for (const path of ['/spanish/', '/spanish/?page=2', '/spanish#top']) {
        expect(router.getRedirect(path, { isHomePath: true, props }), path).toBeUndefined()
      }
    }
    for (const props of [{}, { langcode: 'en' }]) {
      expect(router.getRedirect('/?page=2', { isHomePath: true, props })).toBeUndefined()
      expect(router.getRedirect('/#top', { isHomePath: true, props })).toBeUndefined()
    }
  })

  // The clean path is one address. The same page under a slash more, at the end or within, redirects to it.
  it('redirects a path with a trailing or a doubled slash to the clean path', () => {
    const router = new DruxtRouter('https://drupal.test')
    const route = { type: 'entity', resolvedPath: '/recipes/borscht', props: {} }
    expect(router.getRedirect('/recipes/borscht/', route)).toEqual({ to: '/recipes/borscht', status: 301 })
    expect(router.getRedirect('/recipes//borscht?page=2', route)).toEqual({ to: '/recipes/borscht?page=2', status: 301 })
  })

  it('redirects a front page under a prefix outside ASCII to its home path, however the prefix is spelled', () => {
    const router = new DruxtRouter('https://drupal.test', { prefixes: { en: '', fr: 'français' } })
    expect(router.getRedirect('/fran%C3%A7ais/node', { isHomePath: true, props: { langcode: 'fr' } })).toEqual({ to: '/français', status: 301 })
    // A route with no langcode keeps the spelling of its path.
    expect(router.getRedirect('/fran%C3%A7ais/node', { isHomePath: true, props: {} })).toEqual({ to: '/fran%C3%A7ais', status: 301 })
    expect(router.getRedirect('/fran%C3%A7ais', { isHomePath: true, props: {} })).toBeUndefined()
  })

  it('asks for the front page for a root with a query', async () => {
    const { calls, router } = site()
    expect((await router.getRoute('/?backend=drupal')).isHomePath).toBe(true)
    expect(requested(calls).filter((call) => call.includes('translate-path'))).toEqual(['GET /router/translate-path?path=/'])
  })

  // A router made by hand has no prefixes. A route's langcode is then its prefix, where its path starts with it.
  it('gives a route the language its path starts with when the site\'s prefixes are not known', async () => {
    const spanish = { ...recipeRoute, entity: { ...recipeRoute.entity, langcode: 'es' } }
    const { fetch, calls } = drupal({
      'GET /jsonapi': index(),
      'GET /es/jsonapi': index('/es'),
      'GET /router/translate-path?path=/es/node/1': translatePath(spanish),
      'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
      [`GET /es/jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht (es)' } } },
    })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
    const route = await router.getRoute('/es/node/1')
    expect(route.prefix).toBe('es')
    expect((await router.getResourceByRoute(route))?.attributes?.title).toBe('Borscht (es)')
    expect(requested(calls)).toContain(`GET /es/jsonapi/node/recipe/${recipeRoute.entity.uuid}`)
    // An older Decoupled Router names the default langcode for an unprefixed path, which gets no prefix.
    const unprefixed = await router.getRoute('/node/1')
    expect(unprefixed.props?.langcode).toBe('en')
    expect(unprefixed).not.toHaveProperty('prefix')
  })

  it('asks Drupal for the path alone, without its query or hash', async () => {
    const { calls, router } = site()
    const route = await router.getRoute('/node/1?page=2&filter[type]=a#top')
    expect(requested(calls).filter((call) => call.includes('translate-path'))).toEqual(['GET /router/translate-path?path=/node/1'])
    expect(route.resolvedPath).toBe('/en/recipes/borscht')
  })

  it('gives a route under a language\'s prefix that language, which getResourceByRoute() reads it in', async () => {
    const spanish = { ...recipeRoute, resolved: `${BASE_URL}/es/recetas/borscht`, entity: { ...recipeRoute.entity, langcode: 'es', canonical: `${BASE_URL}/es/recetas/borscht` } }
    const { fetch, calls } = drupal({
      'GET /jsonapi': index(),
      'GET /es/jsonapi': index('/es'),
      'GET /es/router/translate-path?path=/es/recetas/borscht': translatePath(spanish),
      'GET /router/translate-path?path=/node/1': translatePath(recipeRoute),
      [`GET /jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht' } } },
      [`GET /es/jsonapi/node/recipe/${recipeRoute.entity.uuid}`]: { data: { type: 'node--recipe', id: recipeRoute.entity.uuid, attributes: { title: 'Borscht (es)' } } },
    })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, prefixes: { en: '', es: 'es' } }), prefixes: { en: '', es: 'es' } })
    const route = await router.getRoute('/es/recetas/borscht')
    expect(route.prefix).toBe('es')
    expect((await router.getResourceByRoute(route))?.attributes?.title).toBe('Borscht (es)')
    expect(requested(calls)).toContain(`GET /es/jsonapi/node/recipe/${recipeRoute.entity.uuid}`)
    // An unprefixed path can report the default langcode, and gets no prefix.
    expect((await router.getRoute('/node/1')).prefix).toBeUndefined()
  })

  // 0.26.0 took a langcode the site's map lacks for its own prefix. A language added in Drupal since the build is
  // served under its langcode, and its front page is no redirect to the default language's.
  it('takes a langcode the site\'s prefixes lack for its own prefix, for the home path and for a route', async () => {
    const router = new DruxtRouter(BASE_URL, { prefixes: { en: '', es: 'spanish' } })
    const home = (langcode: string) => ({ isHomePath: true, props: { langcode } })
    expect(router.getRedirect('/fr', home('fr'))).toBeUndefined()
    expect(router.getRedirect('/fr/node', home('fr'))).toEqual({ to: '/fr', status: 301 })
    // A front page reached under its langcode, on a site that serves the language under another prefix.
    expect(router.getRedirect('/es', home('es'))).toEqual({ to: '/spanish', status: 301 })
    // A language with no page of its own, as Drupal's "not specified", has no prefix.
    expect(router.getRedirect('/und/node', home('und'))).toEqual({ to: '/', status: 301 })
    expect(homePathFor(home('zxx'), { en: '' })).toBe('/')
    // A site the build read, and found one language on, has no prefixes at all.
    expect(homePathFor(home('en'), {})).toBe('/')

    const italian = { ...recipeRoute, resolved: `${BASE_URL}/it/recipes/1`, entity: { ...recipeRoute.entity, langcode: 'it' } }
    const { fetch } = drupal({ 'GET /jsonapi': index(), 'GET /router/translate-path?path=/it/recipes/1': translatePath(italian) })
    const late = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, prefixes: { en: '', es: 'spanish' } }) })
    expect((await late.getRoute('/it/recipes/1')).prefix).toBe('it')
  })

  it('gives a route its language when the path starts with that language\'s prefix, which is not always its langcode', async () => {
    const answered = (langcode: string) => translatePath({ ...recipeRoute, entity: { ...recipeRoute.entity, langcode } })
    const { fetch } = drupal({
      'GET /jsonapi': index(),
      'GET /spanish/router/translate-path?path=/spanish/recipes/1': answered('es'),
      'GET /router/translate-path?path=/es/recipes/1': answered('es'),
      'GET /fran%C3%A7ais/router/translate-path?path=/fran%25C3%25A7ais/recipes/1': answered('fr'),
      'GET /router/translate-path?path=/recipes/1': answered('en'),
      'GET /spanish/router/translate-path?path=/spanish/recipes/2': answered('en'),
    })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, prefixes: { en: '', es: 'spanish', fr: 'français' } }) })
    expect((await router.getRoute('/spanish/recipes/1')).prefix).toBe('es')
    expect((await router.getRoute('/es/recipes/1')).prefix).toBeUndefined()
    expect((await router.getRoute('/fran%C3%A7ais/recipes/1')).prefix).toBe('fr')
    expect((await router.getRoute('/recipes/1')).prefix).toBeUndefined()
    expect((await router.getRoute('/spanish/recipes/2')).prefix).toBeUndefined()
  })

  // A page's language is the one served at its URL. With Spanish the default under /spanish, an unprefixed path is
  // English, whatever Decoupled Router reports for it: no langcode, as 2.1 and later, or the language it negotiated.
  describe('a route on an unprefixed path, when the default language has a prefix', () => {
    const site = (answer: Record<string, unknown>) => {
      const { fetch, calls } = drupal({
        'GET /jsonapi': index(),
        'GET /router/translate-path?path=/how-to/troubleshooting': translatePath({ ...recipeRoute, entity: { ...recipeRoute.entity, ...answer } }),
        'GET /spanish/router/translate-path?path=/spanish/node/48': translatePath({ ...recipeRoute, entity: { ...recipeRoute.entity, langcode: 'es' } }),
      })
      const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, prefixes: { en: '', es: 'spanish', fr: 'fr' }, defaultLangcode: 'es' }) })
      return { router, calls }
    }

    it('gives the route the language served with no prefix when Decoupled Router reports none', async () => {
      const route = await site({ langcode: undefined }).router.getRoute('/how-to/troubleshooting')
      expect(route.props?.langcode).toBe('en')
      expect(route.prefix).toBe('en')
    })

    it('keeps the langcode Decoupled Router reports, and reads the page\'s entity in the language served there', async () => {
      // An older Decoupled Router reported the negotiated default language, English here.
      expect((await site({ langcode: 'en' }).router.getRoute('/how-to/troubleshooting'))).toMatchObject({ props: { langcode: 'en' }, prefix: 'en' })
      // A Decoupled Router that negotiates from the request can report another language. Its langcode stays, and the
      // route reads its entity in it, as for any route Decoupled Router names a language for.
      const route = await site({ langcode: 'es' }).router.getRoute('/how-to/troubleshooting')
      expect(route.props?.langcode).toBe('es')
      expect(route).not.toHaveProperty('prefix')
    })

    it('reads the route\'s entity unprefixed, not under the default language\'s prefix', async () => {
      const { router, calls } = site({ langcode: undefined })
      const route = await router.getRoute('/how-to/troubleshooting')
      await router.getResourceByRoute(route).catch(() => undefined)
      expect(requested(calls).filter((call) => call.includes('/node/recipe/'))).toEqual([expect.stringMatching(/^GET \/jsonapi\/node\/recipe\//)])
    })

    it('leaves a path in the default language as it was', async () => {
      const route = await site({}).router.getRoute('/spanish/node/48')
      expect(route).toMatchObject({ props: { langcode: 'es' }, prefix: 'es' })
    })
  })

  it('leaves an unprefixed route without a langcode or a prefix when every language has a prefix, or the default has none', async () => {
    for (const options of [{ prefixes: { en: 'english', es: 'spanish' }, defaultLangcode: 'en' }, { prefixes: { en: '', es: 'spanish' }, defaultLangcode: 'en' }, { prefixes: { en: '', es: 'spanish' } }]) {
      const { fetch } = drupal({ 'GET /jsonapi': index(), 'GET /router/translate-path?path=/how-to': translatePath({ ...recipeRoute, entity: { ...recipeRoute.entity, langcode: undefined } }) })
      const route = await new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, ...options }) }).getRoute('/how-to')
      expect(route.props?.langcode, JSON.stringify(options)).toBeUndefined()
      expect(route, JSON.stringify(options)).not.toHaveProperty('prefix')
    }
  })

  // The client's map is the site's: the build's list with the site's options over it. The router's own is a
  // fallback, for a router made by hand.
  it('reads the client\'s prefixes before its own', () => {
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { prefixes: { en: '', es: 'spanish' } }), prefixes: {} })
    expect(router.pathPrefix('/spanish/recipes')).toBe('spanish')
    expect(router.homePath({ props: { langcode: 'es' } })).toBe('/spanish')
  })

  // A langcode is Drupal's own. One named after a member every object inherits, such as `constructor`, has a prefix
  // only when the site gives it one.
  it.each(INHERITED_KEYS)('gives a language with the langcode %s the prefix the site has for it, and its langcode otherwise', async (langcode) => {
    const front = { type: 'entity', isHomePath: true, resolvedPath: '/home', props: { langcode } }
    expect(homePathFor(front, { en: '', es: 'es' })).toBe(`/${langcode}`)
    expect(new DruxtRouter(BASE_URL, { prefixes: { en: '', es: 'es' } }).homePath(front)).toBe(`/${langcode}`)
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    expect(homePathFor(front, Object.fromEntries([['en', ''], [langcode, 'own']]))).toBe('/own')
    expect(homePathFor(front)).toBe(`/${langcode}`)

    // A path that starts with the text of the inherited member is not under that language's prefix.
    const member = String(({} as Record<string, unknown>)[langcode])
    const { fetch } = drupal({ 'GET /jsonapi': index(), 'GET /router/translate-path': translatePath({ ...recipeRoute, entity: { ...recipeRoute.entity, langcode } }) })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }), prefixes: { en: '' } })
    expect((await router.getRoute(`/${member}/page`)).prefix).toBeUndefined()
  })

  it('getResourceByRoute() answers undefined for a route with no entity, asking nothing', async () => {
    const { calls, router } = site()
    const bare = await router.getRoute('/bare')
    // The store, not the class, turns a 404 into an error route.
    const missing = await storeFor(router).getRoute('/missing')
    const before = calls.length
    expect(await router.getResourceByRoute(bare)).toBeUndefined()
    // The store's error route lacks the fields a resolved route has, which the class does not read without an entity.
    expect(await router.getResourceByRoute(missing as Parameters<DruxtRouter['getResourceByRoute']>[0])).toBeUndefined()
    expect(calls).toHaveLength(before)
  })
})

describe('DruxtRouter path resolution', () => {
  // The pathnames url-parse gave in 1.x, kept now that ufo parses them.
  const pathnames: [string, string][] = [
    ['https://drupal.test', '/'],
    ['https://drupal.test/', '/'],
    ['https://drupal.test?page=1', '/'],
    ['https://drupal.test/en/recipes/borscht?page=1#top', '/en/recipes/borscht'],
    ['HTTPS://Drupal.TEST/En/Recipes', '/En/Recipes'],
    ['http://drupal.test:8080/a/../b', '/a/../b'],
    ['https://drupal.test/r%C3%A9sum%C3%A9', '/r%C3%A9sum%C3%A9'],
    ['https://drupal.test/résumé', '/résumé'],
    ['/en/recipes?page=1#top', '/en/recipes'],
    // A path to 1.x on the server, as here. In the browser url-parse resolved it against the current location instead.
    ['//drupal.test/en', '//drupal.test/en'],
    ['recipes/borscht', 'recipes/borscht'],
    ['mailto:chef@example.com', 'chef@example.com'],
    [' /en/recipes', '/en/recipes'],
  ]

  it.each(pathnames)('stores the pathname of the canonical %j, and redirects to it', async (canonical, pathname) => {
    const { fetch } = drupal({ 'GET /router/translate-path?path=/somewhere-else': translatePath({ ...pageRoute, entity: { ...pageRoute.entity, canonical } }) })
    const router = new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch }) })
    const route = await router.getRoute('/somewhere-else')
    expect(route.resolvedPath).toBe(pathname)
    expect(router.getRedirect('/somewhere-else', route)).toEqual({ to: pathname, status: 301 })
  })

  it.each(pathnames)('compares the pathname of the request %j', (path, pathname) => {
    const router = new DruxtRouter(BASE_URL)
    expect(router.getRedirect(path, { type: 'entity', resolvedPath: `${pathname.startsWith('/') ? '' : '/'}${pathname}` })).toEqual(
      pathname.startsWith('/') ? undefined : { to: `/${pathname}`, status: 301 },
    )
  })
})

describe('DruxtRouter and the content cache', () => {
  const cached = (cache: { content?: boolean } = { content: true }) => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index(),
      // Drupal lets a shared cache keep a route for five minutes, and a miss not at all.
      'GET /router/translate-path?path=/about': () => json(pageRoute, 200, { 'cache-control': 'public, max-age=300' }),
      'GET /router/translate-path?path=/missing': () => json({ message: 'Unable to resolve path /missing.', details: 'No match.' }, 404, { 'cache-control': 'public, max-age=300' }),
    })
    const router = () => new DruxtRouter(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache }) })
    return { calls, router, lookups: (path: string) => calls.filter((call) => call.url.includes(`path=${encodeURIComponent(path)}`) || call.url.includes(`path=${path}`)).length }
  }

  it('answers a route lookup from the process cache on the next server request, and asks again for a path Drupal cannot resolve', async () => {
    clearHttpCache()
    const { router, lookups } = cached()
    expect((await router().getRoute('/about')).type).toBe('entity')
    expect((await router().getRoute('/about')).type).toBe('entity')
    expect(lookups('/about')).toBe(1)
    await expect(router().getRoute('/missing')).rejects.toThrow()
    await expect(router().getRoute('/missing')).rejects.toThrow()
    expect(lookups('/missing')).toBe(2)
    clearHttpCache()
  })

  it('asks Drupal for a route on each server request unless cache.content is set', async () => {
    clearHttpCache()
    const { router, lookups } = cached({})
    await router().getRoute('/about')
    await router().getRoute('/about')
    expect(lookups('/about')).toBe(2)
    clearHttpCache()
  })
})
