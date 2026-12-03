/**
 * @vuepress
 * ---
 * title: DruxtRouter
 * ---
 */

import { DruxtClient } from 'druxt'
import Url from 'url-parse'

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
   *   constructor-only: the Nuxt module's plugin does not forward a `types` option from
   *   `nuxt.config.js`.
   * @param {string} [options.types[].type] - The type id, e.g. 'entity' or 'views'.
   * @param {Function|string} [options.types[].canonical] - The canonical path, or a function of
   *   the route data that returns it.
   * @param {string} [options.types[].component] - Name of the component used to render the route.
   * @param {string} [options.types[].property] - The route response property to extract; the
   *   type matches only when this property is present in the response.
   * @param {Function} [options.types[].props] - A function of the route data that returns the
   *   props object for the component.
   */
  constructor (baseUrl, options = {}) {
    /**
     * Druxt router options.
     * @type {object}
     * @private
     */
    this.options = {
      types: [
        {
          type: 'entity',
          canonical: route => route.entity.canonical,
          component: 'druxt-entity',
          property: 'entity',
          props: route => ({
            langcode: this.langcodeProp(route.entity.langcode, route),
            type: route.jsonapi.resourceName,
            uuid: route.entity.uuid
          })
        },
        {
          type: 'views',
          canonical: route => route.resolved,
          component: 'druxt-view',
          property: 'view',
          props: route => ({
            displayId: route.view.display_id,
            langcode: this.langcodeProp(route.view.langcode, route),
            type: route.jsonapi.resourceName,
            uuid: route.view.uuid,
            viewId: route.view.view_id
          })
        }
      ],

      ...options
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
   *   Set headers via the DruxtClient axios options, or client.axios interceptors instead.
   * @see https://druxtjs.org/modules/router/deprecations
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @example @lang js
   * router.druxt.addHeaders({ 'Authorization': `Basic ${token}` })
   *
   * @param {object} headers - An object containing HTTP headers.
   */
  addHeaders (headers) {
    console.warn('[druxt-router] `addHeaders` is deprecated. See http://druxtjs.org/api/client.')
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
   * @see https://druxtjs.org/modules/router/deprecations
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
  buildQueryUrl (url, query) {
    console.warn('[druxt-router] `buildQueryUrl` is deprecated. See http://druxtjs.org/api/client.')
    return this.druxt.buildQueryUrl(url, query)
  }

  /**
   * Check response for permissions.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Handle JSON:API meta.omitted links client-side instead.
   * @see https://druxtjs.org/modules/router/deprecations
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @param {object} res - Axios GET request response object.
   *
   * @private
   */
  checkPermissions (res) {
    console.warn('[druxt-router] `checkPermissions` is deprecated. See http://druxtjs.org/api/client.')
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
  async get (path) {
    const route = await this.getRoute(path)
    const redirect = this.getRedirect(path, route)

    return { redirect, route }
  }

  /**
   * Get index of all available resources, or the optionally specified resource.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.getIndex(resource) instead.
   * @see https://druxtjs.org/modules/router/deprecations
   * @see {@link https://druxtjs.org/api/packages/druxt/client}
   *
   * @example @lang js
   * const { href } = await router.druxt.getIndex('node--article')
   *
   * @param {string} resource - (Optional) A specific resource to query.
   *
   * @returns {object} The resource index object or the specified resource.
   */
  async getIndex (resource) {
    console.warn('[druxt-router] `getIndex` is deprecated. See http://druxtjs.org/api/client.')
    this.index = await this.druxt.getIndex(resource)
    return this.index
  }

  /**
   * The `langcode` prop for a route's component: the langcode Drupal reports, for a route it serves under a language
   * prefix.
   *
   * Druxt asks JSON:API under the langcode, at `/es/jsonapi`. Drupal reports a langcode for a route it serves without
   * a prefix too, as on a site with one language, and asking under that langcode is a 404. So the JSON:API URL in
   * Decoupled Router's answer is read for a prefix, and a route without one doesn't get a langcode. An answer without a
   * JSON:API URL keeps the langcode.
   *
   * @param {string} [langcode] - The langcode Drupal reports for the route.
   * @param {object} [route] - Decoupled Router's answer for the path.
   *
   * @returns {string|undefined} The langcode, or undefined for a route without a language prefix.
   * @private
   */
  langcodeProp (langcode, route = {}) {
    if (!langcode) return undefined

    const options = this.druxt.options || {}
    const segments = (url) => Url(String(url || '')).pathname.split('/').filter(Boolean)
    const endsWith = (path, tail) =>
      tail.length <= path.length && tail.every((segment, index) => path[path.length - tail.length + index] === segment)
    const endpoint = segments(options.endpoint || 'jsonapi')
    // The Drupal base URL's own path comes before a prefix.
    const base = segments(options.baseUrl)
    const local = (url) => {
      const path = segments(url)
      return base.every((segment, index) => path[index] === segment) ? path.slice(base.length) : path
    }

    // The path up to the end of the endpoint: `es/jsonapi` under a prefix, `jsonapi` without one.
    const jsonapi = route.jsonapi || {}
    let root
    let path = []
    if (jsonapi.individual) {
      path = local(jsonapi.individual)
      // A resource URL ends with the resource's type and ID, as `node/page/<uuid>`, so the endpoint is what comes
      // before them. That holds where the endpoint is named like a prefix, as in `en/en/node/page/<uuid>`.
      const type = String(jsonapi.resourceName || '').split('--')
      if (endsWith(path.slice(0, -1), type)) root = path.slice(0, -1 - type.length)
      if (root && endsWith(root, endpoint)) path = root
      // A resource served at a path of its own: the base path ends at the endpoint, where the resource is under it.
      if (!root || !endsWith(root, endpoint)) {
        const basePath = jsonapi.basePath ? local(jsonapi.basePath) : []
        root = basePath.length && basePath.every((segment, index) => path[index] === segment) ? basePath : undefined
      }
      // Failing that, the endpoint is the first place it is found.
      if (!root || !endsWith(root, endpoint)) {
        const index = path.findIndex((_, start) => endpoint.every((segment, offset) => path[start + offset] === segment))
        root = index === -1 ? undefined : path.slice(0, index + endpoint.length)
      }
    } else if (jsonapi.basePath) {
      root = local(jsonapi.basePath)
    }

    if (!root || !endsWith(root, endpoint)) return langcode
    // The endpoint found again further along, in a URL that doesn't end with the resource's type: the first could
    // be the prefix, so the langcode is left as Drupal gave it.
    const found = root.length - endpoint.length
    if (path.some((_, start) => start > found && endpoint.every((segment, offset) => path[start + offset] === segment))) {
      return langcode
    }
    return root.length > endpoint.length ? langcode : undefined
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
  getRedirect (path, route = {}) {
    const prefix = (route.props || {}).langcode || ''

    // Redirect to route provided redirect.
    if (((route.redirect || [])[0] || {}).to) {
      return route.redirect[0].to
    }
    const url = Url(path)

    // Redirect to root if route is home path but path isn't root.
    if (route.isHomePath) {
      const homePath = prefix ? `/${prefix}` : '/'
      // An unprefixed path reports the default langcode, so "/" is already the
      // home path and redirecting it to "/<langcode>" is a redirect to itself.
      if (!['/', homePath, `${homePath}/`].includes(url.pathname)) {
        return homePath
      }
      return false
    }

    // Redirect if path does not match resolved clean url path.
    if (typeof route.canonical === 'string') {
      const canonicalUrl = new Url(route.canonical)

      if (url.pathname !== canonicalUrl.pathname) {
        return canonicalUrl.pathname
      }
    }

    return false
  }

  /**
   * Get a JSON:API resource by type and ID.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.getResource(type, id) instead.
   * @see https://druxtjs.org/modules/router/deprecations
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
  async getResource (query = {}) {
    console.warn('[druxt-router] `getResource` is deprecated. See http://druxtjs.org/api/client.')
    const resource = await this.druxt.getResource(query.type, query.id)
    return resource.data || false
  }

  /**
   * Gets a collection of resources.
   *
   * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
   *   Use client.getCollectionAll(resource, query) instead.
   * @see https://druxtjs.org/modules/router/deprecations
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
  async getResources (resource, query, options = {}) {
    console.warn('[druxt-router] `getResources` is deprecated. See http://druxtjs.org/api/client.')
    let resources = { data: [] }
    if (options.all) {
      const collections = await this.druxt.getCollectionAll(resource, query)
      collections.map((collection) => { (collection.data || []).map((resource) => { resources.data.push(resource) }) })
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
  async getResourceByRoute (route) {
    const resource = await this.druxt.getResource(route.jsonapi.resourceName, route.entity.uuid, route.prefix)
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
  async getRoute (path = '/') {
    // @TODO - Add validation/error handling.
    const url = `/router/translate-path?path=${path}`

    const response = await this.druxt.get(url, {
      // Prevent invalid routes (404) from throwing validation errors.
      validateStatus: status => status < 500
    })

    const data = {
      isHomePath: false,
      jsonapi: {},
      label: false,
      redirect: false,

      ...response.data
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
      entity: data.entity
    }

    // Determine route type by configuration.
    // @TODO - Move type to Decoupled router.
    // @SEE  - https://www.drupal.org/project/decoupled_router/issues/3146024
    for (const key in this.options.types) {
      const type = {
        ...this.options.types[key]
      }

      if (typeof type.property !== 'string' || typeof data[type.property] === 'undefined') {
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
        ...type
      }
      break
    }

    // Process Axios error.
    if (!(response.status >= 200 && response.status < 300)) {
      // Handle 404 errors.
      if (response.status === 404) {
        // Is the Decoupled Router installed?
        if (typeof response.data !== 'object') {
          response.data = { errors: [{
            detail: 'Please ensure the Decoupled Router module is installed and configured correctly.'
          }]}
        }
        // Has the Decoupled Router provided an error message?
        else if (response.data.message || response.data.details) {
          response.data.errors = [{ detail: [response.data.message, response.data.details].filter((s) => s).join('\n') }]
        }
      }

      // Throw error.
      this.druxt.error({ response }, { url })
    }

    return route
  }
}

export { DruxtRouter }
