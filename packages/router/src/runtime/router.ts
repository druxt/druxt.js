/**
 * @vuepress
 * ---
 * title: DruxtRouter
 * ---
 */

import { DruxtClient } from 'druxt'
import Url from 'url-parse'
import { deprecated } from './deprecate'

// A prefix decoded, or as written when it isn't valid percent-encoding.
const decodePrefix = (text) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * DruxtRouter class.
 *
 * Provides core Drupal JSON:API query functionality.
 *
 * @example @lang js <caption>Inside a Nuxt component; the plugin injects a factory function, note the call.</caption>
 * const router = this.$druxtRouter()
 * const { route } = await router.get('/node/1')
 *
 * @example @lang js <caption>Manual construction.</caption>
 * import { DruxtRouter } from 'druxt-router'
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
 *
 * @see https://druxtjs.org/modules/router
 */
class DruxtRouter {
  /**
   * DruxtRouter constructor.
   *
   * - Validates module options.
   * - Sets up Axios instance.
   * - Sets up options.
   *
   * @param {string} baseUrl - The Drupal base URL.
   * @param {object} [options] - Druxt Router options.
   * @param {object} [options.axios] - Axios instance settings.
   * @param {DruxtClient} [options.druxtClient] - A DruxtClient to reuse. Without it the router
   *   creates its own client. The Nuxt plugin passes `app.$druxt`.
   * @param {string} [options.endpoint=jsonapi] - The JSON:API endpoint.
   * @param {object[]} [options.types] - Druxt Router route type definitions. These are
   *   constructor-only: the Nuxt module's plugin does not forward a `types`
   *   option from `nuxt.config.js`.
   * @param {string} [options.types[].type] - The type id, e.g. 'entity' or 'views'.
   * @param {Function|string} [options.types[].canonical] - The canonical path, or a function of
   *   the route data that returns it.
   * @param {string} [options.types[].component] - Name of the component used to render the route.
   * @param {string} [options.types[].property] - The route response property to extract; the
   *   type matches only when this property is present in the response.
   * @param {Function} [options.types[].props] - A function of the route data that returns the
   *   props object for the component.
   */
  constructor(baseUrl, options = {}) {
    /**
     * Druxt router options.
     * @type {object}
     * @private
     */
    this.options = {
      types: [
        {
          type: 'entity',
          canonical: (route) => route.entity.canonical,
          component: 'druxt-entity',
          property: 'entity',
          props: (route) => ({
            langcode: route.entity.langcode,
            type: route.jsonapi.resourceName,
            uuid: route.entity.uuid,
          }),
        },
        {
          type: 'views',
          canonical: (route) => route.resolved,
          component: 'druxt-view',
          property: 'view',
          props: (route) => ({
            displayId: route.view.display_id,
            langcode: route.view.langcode || undefined,
            type: route.jsonapi.resourceName,
            uuid: route.view.uuid,
            viewId: route.view.view_id,
          }),
        },
      ],

      ...options,
    }

    /**
     * Instance of the Druxt Client.
     *
     * Uses the injected `druxtClient` if provided, else creates a new instance.
     *
     * @type {DruxtClient}
     * @see {@link https://druxtjs.org/api/packages/druxt/client}
     */
    this.druxt = options.druxtClient || new DruxtClient(baseUrl, this.options)

    this.axios = this.druxt.axios
  }

  /**
   * Add headers to the Axios instance.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Set headers via the DruxtClient axios options, or client.axios
   *   interceptors instead.
   * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-addheaders
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @example @lang js
   * router.druxt.addHeaders({ 'Authorization': `Basic ${token}` })
   *
   * @param {object} headers - An object containing HTTP headers.
   */
  addHeaders(headers) {
    deprecated('druxtrouter-addheaders')
    if (typeof headers === 'undefined') {
      return false
    }

    this.druxt.addHeaders(headers)
  }

  /**
   * Build query URL.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.buildQueryUrl(url, query) instead.
   * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-buildqueryurl
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @example @lang js
   * const query = new DrupalJsonApiParams()
   * query.addFilter('status', '1')
   * const queryUrl = router.druxt.buildQueryUrl(resourceUrl, query)
   *
   * @param {string} url - The base query URL.
   * @param {string|object} [query] - A correctly formatted JSON:API query string or object.
   *
   * @return {string} The URL with query string.
   */
  buildQueryUrl(url, query) {
    deprecated('druxtrouter-buildqueryurl')
    return this.druxt.buildQueryUrl(url, query)
  }

  /**
   * Check response for permissions.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Handle JSON:API meta.omitted links client-side instead.
   * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-checkpermissions
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @param {object} res - Axios GET request response object.
   *
   * @private
   */
  checkPermissions(res) {
    deprecated('druxtrouter-checkpermissions')
    return this.druxt.checkPermissions(res)
  }

  /**
   * Returns route and redirect data for a given path.
   *
   * @example @lang js
   * const { redirect, route } = await router.get('/node/1')
   *
   * @param {string} path - The route path.
   *
   * @returns {object} The route and redirect data.
   */
  async get(path) {
    const route = await this.getRoute(path)
    const redirect = this.getRedirect(path, route)

    return { redirect, route }
  }

  /**
   * Get index of all available resources, or the optionally specified resource.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.getIndex(resource) instead.
   * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-getindex
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @example @lang js
   * const { href } = await router.druxt.getIndex('node--article')
   *
   * @param {string} resource - (Optional) A specific resource to query.
   *
   * @returns {object} The resource index object or the specified resource.
   */
  async getIndex(resource) {
    deprecated('druxtrouter-getindex')
    this.index = await this.druxt.getIndex(resource)
    return this.index
  }

  /**
   * The language URL prefix a path starts with, from the `prefixes` option, or
   * an empty string.
   *
   * @example @lang js
   * // With the prefixes { en: '', es: 'spanish' }:
   * router.pathPrefix('/spanish/recipes') // 'spanish'
   * router.pathPrefix('/recipes') // ''
   *
   * @param {string} path - The path.
   * @returns {string} The prefix, as the path writes it.
   */
  pathPrefix(path) {
    const prefixes =
      (this.druxt.options || {}).prefixes || this.options.prefixes || {}
    const segment = String(path).split(/[/?#]/)[1] || ''
    // A URL writes a prefix such as `français` as `fran%C3%A7ais`, so the two
    // are compared decoded. The prefix is returned as the path writes it.
    return segment &&
      Object.values(prefixes)
        .filter((o) => o)
        .map(decodePrefix)
        .includes(decodePrefix(segment))
      ? segment
      : ''
  }

  /**
   * Get redirect data for a given route.
   *
   * @example @lang js
   * const route = await router.getRoute(path)
   * const redirect = router.getRedirect(path, route)
   *
   * @todo Move this to a DruxtRouterRedirect class.
   * @todo Remove the path parameter.
   *
   * @param {string} path - The route path.
   * @param {object} route - Druxt route object.
   *
   * @returns {boolean|string} The redirect path or false.
   */
  getRedirect(path, route = {}) {
    // The URL prefix the route's language is served under, which needn't be its
    // langcode. A released Decoupled Router doesn't report a langcode. It was
    // asked under the path's own prefix, and that prefix is the route's.
    const langcode = (route.props || {}).langcode || ''
    const prefix = !langcode
      ? this.pathPrefix(Url(path).pathname)
      : typeof this.druxt.urlPrefix === 'function'
        ? this.druxt.urlPrefix(langcode)
        : langcode

    // Redirect to route provided redirect.
    if (((route.redirect || [])[0] || {}).to) {
      return route.redirect[0].to
    }
    const url = Url(path)
    // The route was found by the path alone. A redirect keeps the query and
    // hash.
    const rest = `${url.query || ''}${url.hash || ''}`

    // Redirect to root if route is home path but path isn't root.
    if (route.isHomePath) {
      const homePath = prefix ? `/${prefix}` : '/'
      // An unprefixed path reports the default langcode, so "/" is already the
      // home path and redirecting it to "/<langcode>" is a redirect to itself.
      // A browser percent-encodes the prefix that the options write as text, so
      // the two are compared decoded.
      if (
        !['/', homePath, `${homePath}/`]
          .map(decodePrefix)
          .includes(decodePrefix(url.pathname))
      ) {
        return homePath + rest
      }
      return false
    }

    // Redirect if path does not match resolved clean url path.
    if (typeof route.canonical === 'string') {
      const canonicalUrl = new Url(route.canonical)

      if (url.pathname !== canonicalUrl.pathname) {
        return canonicalUrl.pathname + rest
      }
    }

    return false
  }

  /**
   * Get a JSON:API resource by type and ID.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.getResource(type, id) instead.
   * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-getresource
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @example @lang js
   * const data = await router.druxt.getResource('node--article', id)
   *
   * @param {object} query - The resource query.
   * @param {string} query.type - The JSON:API resource type.
   * @param {string} query.id - The Drupal resource UUID.
   *
   * @returns {object} The JSON:API resource data.
   */
  async getResource(query = {}) {
    deprecated('druxtrouter-getresource')
    const resource = await this.druxt.getResource(query.type, query.id)
    return resource.data || false
  }

  /**
   * Gets a collection of resources.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.getCollectionAll(resource, query) instead.
   * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-getresources
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @todo Add fine-grained pagination.
   *
   * @example @lang js
   * // Load all currently published Articles.
   * const query = new DrupalJsonApiParams()
   * query.addFilter('status', '1')
   * const resources = await router.druxt.getCollection('node--article', query)
   *
   * @param {string} resource - The JSON:API resource type.
   * @param {string|object} query - A JSON:API query string or object.
   * @param {object} [options] - Resource-loading options.
   * @param {boolean} [options.all=false] - Load all results.
   * @return {object[]} Array of resources.
   */
  async getResources(resource, query, options = {}) {
    deprecated('druxtrouter-getresources')
    let resources = { data: [] }
    if (options.all) {
      const collections = await this.druxt.getCollectionAll(resource, query)
      collections.map((collection) => {
        ;(collection.data || []).map((resource) => {
          resources.data.push(resource)
        })
      })
    } else {
      resources = await this.druxt.getCollection(resource, query)
    }
    return resources.data || false
  }

  /**
   * Get a JSON:API resource by Drupal route.
   *
   * @example @lang js
   * const route = await router.getRoute('/')
   * const data = await router.getResourceByRoute(route)
   *
   * @param {object} route - Druxt Router route object.
   *
   * @returns {object} The JSON:API resource data.
   */
  async getResourceByRoute(route) {
    const resource = await this.druxt.getResource(
      route.jsonapi.resourceName,
      route.entity.uuid,
      undefined,
      route.prefix,
    )
    return resource.data || false
  }

  /**
   * Get routing data from Decoupled Router.
   *
   * @example @lang js
   * const route = await router.getRoute('/')
   *
   * @param {string} path - The route path.
   *
   * @returns {object} The route object.
   */
  async getRoute(path = '/') {
    // @TODO - Add validation/error handling.
    // Only the path goes to Drupal. A query or hash isn't part of what it
    // resolves, and would be read as the endpoint's own.
    const pathname = String(path).split(/[?#]/)[0] || '/'
    // Asked under the path's language prefix, as Decoupled Router resolves an
    // unprefixed request in the default language. The path keeps its prefix, as
    // Drupal reads it with one. The endpoint's prefix is percent-encoded
    // whichever way the path writes it, as that is the spelling the API proxy
    // forwards and a server can send. It is encoded as one path segment, so a
    // `#` or `?` in a prefix can't end the request's path.
    const prefix = encodeURIComponent(decodePrefix(this.pathPrefix(pathname)))
    const url = `${prefix ? `/${prefix}` : ''}/router/translate-path?path=${pathname}`

    const response = await this.druxt.get(url, {
      // Prevent invalid routes (404) from throwing validation errors.
      validateStatus: (status) => status < 500,
    })

    const data = {
      isHomePath: false,
      jsonapi: {},
      label: false,
      redirect: false,

      ...response.data,
    }

    let route = {
      error: false,
      type: false,
      canonical: false,
      component: false,
      isHomePath: data.isHomePath,
      jsonapi: data.jsonapi,
      label: data.label,
      props: false,
      redirect: data.redirect,
      resolvedPath: Url(data.resolved).pathname,
      entity: data.entity,
    }

    // Determine route type by configuration.
    // @TODO - Move type to Decoupled router.
    // @SEE  - https://www.drupal.org/project/decoupled_router/issues/3146024
    for (const key in this.options.types) {
      const type = {
        ...this.options.types[key],
      }

      if (
        typeof type.property !== 'string' ||
        typeof data[type.property] === 'undefined'
      ) {
        continue
      }
      delete type.property

      // Construct canonical link.
      if (typeof type.canonical === 'function') {
        type.canonical = type.canonical(data)
      }

      // Construct props.
      if (typeof type.props === 'function') {
        type.props = type.props(data)
      }

      // Merge type
      route = {
        ...route,
        ...type,
      }
      break
    }

    // A path under its language's URL prefix, which needn't be the langcode,
    // has its resource requested in that language. An unprefixed path can
    // report the default langcode, and doesn't get a prefix.
    const langcode = (route.props || {}).langcode
    const languagePrefix =
      langcode &&
      (typeof this.druxt.urlPrefix === 'function'
        ? this.druxt.urlPrefix(langcode)
        : langcode)
    if (
      languagePrefix &&
      decodePrefix(pathname.split('/')[1] || '') ===
        decodePrefix(languagePrefix)
    )
      route.prefix = langcode

    // Process Axios error.
    if (!(response.status >= 200 && response.status < 300)) {
      // Handle 404 errors.
      if (response.status === 404) {
        // Is the Decoupled Router installed?
        if (typeof response.data !== 'object') {
          response.data = {
            errors: [
              {
                detail:
                  'Please ensure the Decoupled Router module is installed and configured correctly.',
              },
            ],
          }
        }
        // Has the Decoupled Router provided an error message?
        else if (response.data.message || response.data.details) {
          response.data.errors = [
            {
              detail: [response.data.message, response.data.details]
                .filter((s) => s)
                .join('\n'),
            },
          ]
        }
      }

      // Throw error.
      this.druxt.error({ response }, { url })
    }

    return route
  }
}

export { DruxtRouter }
