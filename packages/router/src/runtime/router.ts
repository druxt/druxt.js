/**
 * @vuepress
 * ---
 * title: DruxtRouter
 * ---
 */

import { DruxtClient, ownValue, servedLangcode } from '@druxt/client'
import type { DruxtClientOptions, JsonApiError, JsonApiResource } from '@druxt/client'
import { parsePath, parseURL } from 'ufo'
import { MODULE_HINT } from './utils/errors'

/** Matches the scheme at the start of a URL, such as `https:`. */
const SCHEME = /^[a-z][a-z\d+.-]*:/i

/**
 * Gets the pathname of a path or URL, as 1.x read it with url-parse.
 *
 * A URL with a host and no path has the path `/`. A path is never resolved against the current location, so this
 * reads the same in the browser and on the server.
 */
const pathnameOf = (url: string): string => {
  const trimmed = url.trimStart()
  const scheme = SCHEME.exec(trimmed)?.[0]
  if (!scheme) return parsePath(trimmed).pathname
  const rest = trimmed.slice(scheme.length)
  return rest.startsWith('//') ? parseURL(trimmed).pathname || '/' : parsePath(rest).pathname
}

/** Decoupled Router's entity data. */
export interface DecoupledRouterEntity {
  canonical: string
  type: string
  bundle: string
  id: string
  uuid: string
  langcode?: string
}

/** Decoupled Router's JSON:API data. */
export interface DecoupledRouterJsonApi {
  individual: string
  resourceName: string
  pathPrefix: string
  basePath: string
  entryPoint: string
}

/** A redirect, from the Redirect module. */
export interface DecoupledRouterRedirect {
  from: string
  to: string
  status: string
}

/** Where a route sends the visitor, with the HTTP status to send it with. */
export interface DruxtRouterRedirectTarget {
  to: string
  status: number
}

/** A Views route, from JSON:API Views. */
export interface DecoupledRouterView {
  display_id: string
  langcode?: string
  uuid: string
  view_id: string
}

/** The known fields of Decoupled Router's `translate-path` response. */
interface DecoupledRouterFields {
  resolved?: string
  isHomePath?: boolean
  entity?: DecoupledRouterEntity
  jsonapi?: Partial<DecoupledRouterJsonApi>
  label?: string
  redirect?: DecoupledRouterRedirect[]
  view?: DecoupledRouterView
  message?: string
  details?: string
  errors?: JsonApiError[]
}

/** Decoupled Router's `translate-path` response. */
export interface DecoupledRouterResponse extends DecoupledRouterFields {
  [key: string]: unknown
}

/** The response with the defaults getRoute() fills in. */
export type DruxtRouterData = Omit<DecoupledRouterFields, 'isHomePath' | 'jsonapi'> & {
  isHomePath: boolean
  jsonapi: Partial<DecoupledRouterJsonApi>
  [key: string]: unknown
}

/** A route type definition. */
export interface DruxtRouterType {
  type: string
  canonical?: string | ((route: DruxtRouterData) => string | undefined)
  component?: string
  property?: string
  props?: Record<string, unknown> | ((route: DruxtRouterData) => Record<string, unknown>)
}

/** A route error, as the router store records it. */
export interface DruxtRouterRouteError {
  statusCode: number
  message?: string
  /** Text that names the backend, such as the request URL. It is for logs, not for a public page. */
  details?: string
}

/**
 * A route's entity, as a stored route keeps it.
 *
 * It has the entity's ids and its language. It never has the entity's canonical URL on the backend.
 */
export type DruxtRouterRouteEntity = Omit<DecoupledRouterEntity, 'canonical'> & {
  /** The entity's JSON:API resource type, on a site where it is not `<type>--<bundle>`. */
  resourceName?: string
}

/**
 * A Druxt route. A page carries it in its payload, and the router store keeps one for each path.
 *
 * It holds pathnames only. Decoupled Router's JSON:API links and the entity's canonical URL name the backend, so they
 * are not kept.
 */
export interface DruxtRouterRoute {
  error?: DruxtRouterRouteError
  type?: string
  component?: string
  isHomePath: boolean
  label?: string
  props?: Record<string, unknown>
  redirect?: DecoupledRouterRedirect[]
  /**
   * The route's clean path.
   *
   * It is the pathname of its type's canonical URL, or else of Decoupled Router's resolved URL.
   */
  resolvedPath: string
  entity?: DruxtRouterRouteEntity
  /**
   * The langcode of the language whose URL prefix the route's path is under. `getResourceByRoute()` reads the route's
   * entity in it. A route on an unprefixed path has none.
   */
  prefix?: string
}

/**
 * Makes a route as the router store keeps it.
 *
 * Decoupled Router's JSON:API links, the URL of a view's results, its resolved URL and a canonical URL name the
 * backend, so they are left out. The resolved path is kept as a pathname.
 *
 * A route given whole, such as one a module built from a Decoupled Router response, is stored the same way.
 *
 * @param route - The route.
 * @returns The route, holding pathnames only.
 */
export const storedRoute = <T extends Partial<DruxtRouterRoute>>(route: T): T => {
  const { jsonapi, jsonapi_views: _results, canonical: _canonical, resolved: _resolved, entity, resolvedPath, ...rest } = route as T & { jsonapi?: Partial<DecoupledRouterJsonApi>, jsonapi_views?: unknown, canonical?: unknown, resolved?: unknown, entity?: DecoupledRouterEntity }
  const kept = { ...rest } as T

  if (entity) {
    const { canonical: _entityCanonical, ...ids } = entity
    // The resource type's name is kept where a site has given it one of its own. It names no backend.
    const name = jsonapi?.resourceName
    const own = typeof name === 'string' && !!name && name !== `${entity.type}--${entity.bundle}`
    ;(kept as Partial<DruxtRouterRoute>).entity = { ...ids, ...(own ? { resourceName: name } : {}) }
  }
  if (typeof resolvedPath === 'string') (kept as Partial<DruxtRouterRoute>).resolvedPath = resolvedPath ? pathnameOf(resolvedPath) : ''
  return kept
}

/** Decodes a prefix. One that is not valid percent-encoding is given back as written. */
const decodePrefix = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * Gets a path as Drupal writes it in a URL: each segment decoded, then percent-encoded.
 *
 * A path reaches the router in more than one spelling. The browser's URL has an alias's `+` as `%2B`. Vue Router
 * gives that same path with a `+`, as it does for a hard load. Both are one path, and this is its one spelling.
 *
 * A segment that is not valid percent-encoding is encoded as written. A slash that a segment encodes stays part of
 * its segment.
 *
 * @param pathname - The path, with no query or hash.
 * @returns The path.
 */
export const urlPath = (pathname: string): string => pathname.split('/').map((segment) => encodeURIComponent(decodePrefix(segment))).join('/')

/** The DruxtRouter options: the client's options, an optional client, the route types and the language prefixes. */
export interface DruxtRouterOptions extends DruxtClientOptions {
  /** A DruxtClient to reuse. Without it, the router creates its own. */
  druxtClient?: DruxtClient

  /** The route type definitions. They replace the default `entity` and `views` types. */
  types?: DruxtRouterType[]

  /**
   * The site's URL prefix for each langcode. It is empty for a language served unprefixed.
   *
   * The router module reads the prefixes from Drupal at build. Without them, a route's langcode is taken as its
   * prefix.
   */
  prefixes?: Record<string, string>
}

/**
 * Gets the URL prefix of the langcode a route reports.
 *
 * - A langcode in the site's prefixes has the prefix the site gives it, which is empty for a language served
 *   unprefixed. The langcode is Drupal's own, so one named after a member every object inherits, such as
 *   `constructor`, is read as the map's own key.
 * - `und` and `zxx` are no language of a page, and have no prefix.
 * - A site with prefixes that lack the langcode serves it under the langcode itself, as 1.x did. That is a language
 *   Drupal gained since the build.
 * - A site the build found no languages on has an empty map, and no prefix for any langcode.
 * - Without the site's prefixes, as for a router made by hand, the langcode is the prefix.
 */
const routePrefix = (langcode: string, prefixes?: Record<string, string>): string => {
  if (!langcode) return ''
  const own = ownValue(prefixes, langcode)
  if (typeof own === 'string') return own
  if (langcode === 'und' || langcode === 'zxx') return ''
  return prefixes && !Object.keys(prefixes).length ? '' : langcode
}

/**
 * Gets the home path of a route's language.
 *
 * It is the language's prefixed root, `/<prefix>`, or `/` for a language served unprefixed. The front page and its
 * alias redirect to it, and the front page's canonical link names it. So the front page has one URL.
 *
 * @param route - Druxt route object.
 * @param prefixes - The site's URL prefix for each langcode. Without them, the route's langcode is its prefix. So is
 *   a langcode they lack.
 * @returns The home path.
 */
export const homePathFor = (route: Partial<DruxtRouterRoute>, prefixes?: Record<string, string>): string => {
  const prefix = routePrefix((route.props?.langcode as string | undefined) || '', prefixes)
  return prefix ? `/${prefix}` : '/'
}

/**
 * The DruxtRouter class.
 *
 * It resolves a path to a Druxt route through Drupal's Decoupled Router, and works out the route's redirect.
 *
 * @see https://druxtjs.org/modules/router
 */
class DruxtRouter {
  /**
   * The Druxt router options, with the default route types applied.
   * @private
   */
  options: DruxtRouterOptions & { types: DruxtRouterType[] }

  /**
   * The Druxt Client instance.
   *
   * It is the injected `druxtClient` when one is given. Otherwise the router creates its own.
   *
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   */
  druxt: DruxtClient

  /**
   * Creates a router for one Drupal site.
   *
   * It sets up the options, with the default `entity` and `views` route types, and the client.
   *
   * @param baseUrl - The Drupal base URL.
   * @param options - The DruxtRouter options.
   * @param options.headers - Headers sent with every request.
   * @param options.druxtClient - A DruxtClient to reuse. Without it the router creates its own client. The Nuxt plugin
   *   passes `app.$druxt`.
   * @param options.endpoint - The JSON:API endpoint, `jsonapi` by default.
   * @param options.types - The route type definitions. They are constructor-only: the Nuxt module's plugin does not
   *   forward a `types` option from `nuxt.config.js`. Each definition has:
   *   - `type`: an id, such as `entity` or `views`.
   *   - `canonical`: a path, or a function of the route data that returns it. It is the route's clean path. Without
   *     it, the clean path is the one Decoupled Router resolved. A request at another path redirects to the clean
   *     path either way, where 1.x did not redirect for a type with no `canonical`.
   *   - `component`: the component used to render the route.
   *   - `property`: the route response property to extract. The type matches only when the response has it.
   *   - `props`: a function of the route data that returns the props object for the component.
   *
   * @example @lang js <caption>Inside a Nuxt component; the plugin injects a factory function, note the call.</caption>
   * const router = this.$druxtRouter()
   * const { route } = await router.get('/node/1')
   *
   * @example @lang js <caption>Manual construction.</caption>
   * import { DruxtRouter } from '@druxt/router/runtime'
   * const router = new DruxtRouter('https://example.com', {})
   *
   * @example @lang js <caption>Adding a custom route type.</caption>
   * const router = new DruxtRouter('https://example.com', {
   *   types: [{
   *     type: 'entity',
   *     canonical: (route) => route.entity.canonical,
   *     component: 'my-entity-component',
   *     property: 'entity',
   *     props: (route) => ({ uuid: route.entity.uuid }),
   *   }],
   * })
   */
  constructor (baseUrl: string, options: DruxtRouterOptions = {}) {
    this.options = {
      types: [
        {
          type: 'entity',
          // This is called only when the response has the type's property.
          canonical: route => route.entity!.canonical,
          component: 'druxt-entity',
          property: 'entity',
          props: route => ({
            langcode: route.entity!.langcode,
            type: route.jsonapi.resourceName,
            uuid: route.entity!.uuid
          })
        },
        {
          type: 'views',
          canonical: route => route.resolved,
          component: 'druxt-view',
          property: 'view',
          props: route => ({
            displayId: route.view!.display_id,
            langcode: route.view!.langcode || undefined,
            type: route.jsonapi.resourceName,
            uuid: route.view!.uuid,
            viewId: route.view!.view_id
          })
        }
      ],

      ...options
    }

    this.druxt = options.druxtClient || new DruxtClient(baseUrl, this.options)
  }

  /**
   * Gets the route and the redirect for a path.
   *
   * @example @lang js
   * const { redirect, route } = await router.get('/node/1')
   *
   * @param path - The route path.
   *
   * @returns The route and redirect data.
   */
  async get (path: string): Promise<{ redirect?: DruxtRouterRedirectTarget, route: DruxtRouterRoute }> {
    const route = await this.getRoute(path)
    const redirect = this.getRedirect(path, route)

    return { redirect, route }
  }

  /**
   * Gets the redirect for a route.
   *
   * Drupal's own redirect comes first, with its status. The status is 302 when Drupal gives none, or gives one outside
   * 300 to 399. Without a redirect from Drupal, it is a permanent redirect to the home path or to the clean path.
   *
   * @example @lang js
   * const route = await router.getRoute(path)
   * const redirect = router.getRedirect(path, route)
   *
   * @todo Move this to a DruxtRouterRedirect class.
   * @todo Remove the path parameter.
   *
   * @param path - The route path. A call with none is read as one with an empty path.
   * @param route - Druxt route object.
   *
   * @returns The redirect target, or undefined when there is none.
   */
  getRedirect (path: string, route: Partial<DruxtRouterRoute> = {}): DruxtRouterRedirectTarget | undefined {
    // A redirect that the route provides comes first.
    const drupal = (route.redirect || [])[0]
    if (drupal?.to) {
      const status = Number(drupal.status)
      return { to: drupal.to, status: status >= 300 && status < 400 ? status : 302 }
    }

    // A call with no path, which 1.x took, is read as one with an empty path.
    const asked = typeof path === 'string' ? path : ''
    const pathname = pathnameOf(asked)
    // The route was found by the path alone. A redirect keeps the query and the hash, as written.
    const at = asked.search(/[?#]/)
    const rest = at < 0 ? '' : asked.slice(at)

    // The front page redirects to its home path, unless the path is already the root or the home path.
    if (route.isHomePath) {
      // A route with no langcode, as an older Decoupled Router reports it, was asked under the path's own prefix. That
      // prefix is the route's.
      const own = route.props?.langcode ? '' : this.pathPrefix(pathname)
      const homePath = own ? `/${own}` : this.homePath(route)

      // An unprefixed path reports the default langcode. So `/` is already the home path, and a redirect from it to
      // `/<langcode>` would be a redirect to itself. A browser percent-encodes a prefix that the options write as
      // text, so the two are compared decoded.
      if (!['/', homePath, `${homePath}/`].map(decodePrefix).includes(decodePrefix(pathname))) {
        return { to: `${homePath}${rest}`, status: 301 }
      }
      return undefined
    }

    // Redirect when the path is not the clean path of a route that a type matched. The two are compared in one
    // spelling: Drupal gives the clean path as a URL has it, and Vue Router gives the page's path with an `&` or a
    // `+` as text. Compared as written, such a page would redirect to itself.
    if (route.type && route.resolvedPath && urlPath(pathname) !== urlPath(route.resolvedPath)) {
      return { to: `${route.resolvedPath}${rest}`, status: 301 }
    }

    return undefined
  }

  /**
   * Gets the home path of a route's language on this site.
   *
   * It is the language's prefixed root, or `/` for a language served unprefixed.
   *
   * @param route - Druxt route object.
   *
   * @returns The home path.
   */
  homePath (route: Partial<DruxtRouterRoute>): string {
    return homePathFor(route, this.druxt.options.prefixes || this.options.prefixes)
  }

  /**
   * Gets the JSON:API resource of a Drupal route.
   *
   * @example @lang js
   * const route = await router.getRoute('/')
   * const data = await router.getResourceByRoute(route)
   *
   * The resource type is the first of these the route has:
   *
   * 1. Its `props.type`, as the default route types set it.
   * 2. Decoupled Router's `jsonapi.resourceName`. A stored route keeps it as `entity.resourceName`, where it is not
   *    the entity's type and bundle.
   * 3. Its entity's type and bundle, as `node--page`, for a custom route type whose props have no type.
   *
   * @param route - Druxt Router route object.
   *
   * @returns The JSON:API resource data, or undefined for a route with no entity.
   */
  async getResourceByRoute (route: DruxtRouterRoute & { prefix?: string }): Promise<JsonApiResource | undefined> {
    // A views route, an error route or any other route with no entity has no resource to fetch.
    const entity = route.entity
    if (!entity?.uuid) return undefined

    // 1.x read the type from Decoupled Router's own data, which a call can still give. A stored route names its entity.
    const { jsonapi } = route as { jsonapi?: Partial<DecoupledRouterJsonApi> }
    const type = [route.props?.type, jsonapi?.resourceName, entity.resourceName, entity.type && entity.bundle ? `${entity.type}--${entity.bundle}` : undefined]
      .find((name): name is string => typeof name === 'string' && !!name)
    if (!type) return undefined

    // The prefix is the fourth argument. 1.x passed it as the query.
    const resource = await this.druxt.getResource(type, entity.uuid, undefined, route.prefix)
    return resource?.data
  }

  /**
   * Gets the language URL prefix a path starts with, from the `prefixes` option.
   *
   * A URL writes a prefix such as `français` as `fran%C3%A7ais`, so the two are compared decoded.
   *
   * @example @lang js
   * // With the prefixes { en: '', es: 'spanish' }:
   * router.pathPrefix('/spanish/recipes') // 'spanish'
   * router.pathPrefix('/recipes') // ''
   *
   * @param path - The path. A query or a hash on it is not read.
   * @returns The prefix, as the path writes it. It is empty for a path with no prefix.
   */
  pathPrefix (path: string): string {
    const prefixes = this.druxt.options.prefixes || this.options.prefixes || {}
    const segment = String(path).split(/[/?#]/)[1] || ''
    if (!segment) return ''
    const known = Object.values(prefixes).filter(Boolean).map(decodePrefix)
    return known.includes(decodePrefix(segment)) ? segment : ''
  }

  /**
   * Gets the routing data for a path from Decoupled Router.
   *
   * @example @lang js
   * const route = await router.getRoute('/')
   *
   * @param path - The route path.
   *
   * @returns The route object.
   * @throws When the request fails, or when Decoupled Router answers with an error, such as a 404.
   */
  async getRoute (path = '/'): Promise<DruxtRouterRoute> {
    // @TODO - Add validation/error handling.
    // The request goes under the path's language prefix, because Decoupled Router resolves an unprefixed request in
    // the default language. The path keeps its prefix, as Drupal reads it with one. The endpoint's prefix is
    // percent-encoded whichever way the path writes it: that is the spelling the API proxy forwards. It is encoded as
    // one segment, so a `#` or a `?` in a prefix cannot end the request's path.
    //
    // Only the path goes to Drupal. A query or a hash is not part of what Drupal resolves, and would be read as the
    // endpoint's own.
    //
    // Decoupled Router reads the parameter's value as the path of a URL, and decodes it once more than the query,
    // as Drupal does a request's path. So the path goes as Drupal writes it in a URL, where a `+` in an alias is
    // `%2B`, and that is encoded again for the query. Sent as text, Drupal would read the `+` as a space, and an
    // `&` would end the parameter.
    //
    // The second encoding leaves the slashes between segments as they are. A slash inside a segment is `%252F` by
    // then.
    const pathname = String(path).split(/[?#]/)[0] || '/'
    const prefix = encodeURIComponent(decodePrefix(this.pathPrefix(pathname)))
    const url = `${prefix ? `/${prefix}` : ''}/router/translate-path?path=${encodeURIComponent(urlPath(pathname)).replace(/%2F/g, '/')}`

    const response = await this.druxt.get<DecoupledRouterResponse>(url, {
      // A 404 for an invalid route does not throw here. It is handled below.
      validateStatus: status => status < 500
    })

    const data: DruxtRouterData = {
      isHomePath: false,
      jsonapi: {},

      ...response.data
    }

    let route: DruxtRouterRoute = {
      isHomePath: data.isHomePath,
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.redirect !== undefined ? { redirect: data.redirect } : {}),
      resolvedPath: pathnameOf(data.resolved ?? ''),
      ...(data.entity ? { entity: data.entity } : {}),
    }

    // The first type whose property the response has gives the route its type.
    // @TODO - Move type to Decoupled router.
    // @SEE  - https://www.drupal.org/project/decoupled_router/issues/3146024
    for (const definition of this.options.types) {
      const { property, ...type } = definition

      if (typeof property !== 'string' || typeof data[property] === 'undefined') {
        continue
      }

      // Merge the type without its canonical. The route keeps the canonical URL's pathname as its resolved path.
      const { canonical, ...merged } = type
      const url = typeof canonical === 'function' ? canonical(data) : canonical
      route = {
        ...route,
        ...merged,
        ...(typeof url === 'string' ? { resolvedPath: pathnameOf(url) } : {}),
        ...(typeof type.props === 'function' ? { props: type.props(data) } : {}),
      } as DruxtRouterRoute
      break
    }

    // Process an error response.
    if (!(response.status >= 200 && response.status < 300)) {
      if (response.status === 404) {
        // A 404 whose body is not an object did not come from Decoupled Router, so the module may not be installed.
        if (typeof (response.data as unknown) !== 'object') {
          response.data = { errors: [{ detail: MODULE_HINT }] }
        }
        // Decoupled Router's own message and details become the error's detail.
        else if (response.data.message || response.data.details) {
          response.data.errors = [{ detail: [response.data.message, response.data.details].filter((s) => s).join('\n') }]
        }
      }

      // `error()` throws a formatted error.
      this.druxt.error({ response }, { url })
    }

    // A page's language is the one served at its URL. Where that is not the default language, as for a path with no
    // prefix beside a `defaultLangcode` under one, a route Decoupled Router gives no langcode is given it. Decoupled
    // Router's own langcode stays.
    const languages = { prefixes: this.druxt.options.prefixes || this.options.prefixes, defaultLangcode: this.druxt.options.defaultLangcode }
    const served = servedLangcode(pathname, languages)
    if (served && route.props && !route.props.langcode) route.props = { ...route.props, langcode: served }

    // A route under a language's prefix is that language's, and `getResourceByRoute()` reads its entity in it. An
    // unprefixed path can report the default langcode, and gets no prefix, unless the route's language is the one served
    // there and that is not the default language.
    const langcode = route.props?.langcode
    if (typeof langcode === 'string' && langcode) {
      const languagePrefix = routePrefix(langcode, languages.prefixes)
      if (languagePrefix && decodePrefix(pathname.split('/')[1] || '') === decodePrefix(languagePrefix)) route.prefix = langcode
    }
    if (!route.prefix && served && served === langcode) route.prefix = served

    // The response's JSON:API data names the entity's resource type. Its links are left out.
    return storedRoute({ ...route, jsonapi: data.jsonapi } as DruxtRouterRoute)
  }
}

export { DruxtRouter }

// The router factory that the plugin provides. It is declared as core declares `$druxt`.
declare module '#app' {
  interface NuxtApp {
    $druxtRouter: () => DruxtRouter
  }
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $druxtRouter: () => DruxtRouter
  }
}
