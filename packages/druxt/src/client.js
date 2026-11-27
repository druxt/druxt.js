import axios from 'axios'
import { stringify } from 'querystring'
import consola from 'consola'
import { byteSize, isProbe, nextRequest, parseCacheLifetime, processCache, processCacheGeneration, resetProcessCache, watchCredentials } from './utils/processCache'

// Shared JSON:API index cache. Keyed by the Axios instance, which carries the
// credentials, then by base URL, endpoint and resource config, so clients on
// one instance fetch the index once per process and never see another
// instance's index. Each bucket also holds the in-flight requests, so
// concurrent clients share one fetch.
const indexCache = new WeakMap()

// How long each fetched document may be cached, from its Cache-Control header.
const lifetimes = new WeakMap()

// The size a process cache scope keeps per consumer when `cache.maxSize` is not set: 50 MB of stored JSON.
const DEFAULT_MAX_SIZE = 50 * 1024 * 1024

// Request options that never change the response, so a request with only these may use the content cache.
const CACHE_SAFE_OPTIONS = ['validateStatus', 'timeout']

// The extra get() argument a bypass needs, and none otherwise.
const requestOptions = ({ bypassCache } = {}) => (bypassCache ? [{ bypassCache: true }] : [])

/**
 * Whether a query value is an object or array to serialize in bracket notation.
 *
 * @param {*} value - The query value.
 *
 * @returns {boolean} True for an object or array.
 * @private
 */
const isNested = (value) => value !== null && typeof value === 'object'

/**
 * The path of an absolute URL, without a trailing slash, such as `/drupal`.
 *
 * @param {string} url - An absolute URL.
 *
 * @returns {string} The path, or an empty string for a URL at the root or one that does not parse.
 * @private
 */
const urlPath = (url) => {
  try {
    return new URL(url).pathname.replace(/\/$/, '')
  } catch {
    return ''
  }
}

/**
 * Cuts the scheme and host from an absolute URL, and the base URL's own path
 * after them, leaving the rest. A relative URL is returned as it is.
 *
 * @param {string} href - The URL.
 * @param {string} basePath - The base URL's path, from `urlPath()`.
 *
 * @returns {string} The URL's path, query and fragment.
 * @private
 */
const stripOrigin = (href, basePath) => {
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(href || '')) return href
  const url = new URL(href)
  const path = basePath && url.pathname.startsWith(`${basePath}/`) ? url.pathname.slice(basePath.length) : url.pathname
  // One leading slash: `//jsonapi` would be a URL on the host `jsonapi`.
  return `${path.replace(/^\/{2,}/, '/')}${url.search}${url.hash}`
}

/**
 * Serializes a query object, with nested values in bracket notation, such as `filter[status]=1`.
 *
 * @param {object|Array} value - The query object, or a nested value.
 * @param {string} [name] - The encoded parameter name a nested value belongs to.
 *
 * @returns {string} The query string, or an empty string when the object holds nothing.
 * @private
 */
const stringifyNested = (value, name) => Object.entries(value)
  .map(([key, item]) => {
    // A top-level value or array is serialized as before, nested ones in bracket notation.
    if (!name && (!isNested(item) || Array.isArray(item))) return stringify({ [key]: item })
    // A nested null is left out, as an `IS NULL` condition must have no value.
    if (item === null || typeof item === 'undefined') return ''
    const nested = name ? `${name}[${encodeURIComponent(key)}]` : encodeURIComponent(key)
    return isNested(item)
      ? stringifyNested(item, nested)
      : `${nested}=${encodeURIComponent(item)}`
  })
  .filter((part) => part)
  .join('&')

/**
 * The Druxt JSON:API client.
 *
 * Communicates with the Drupal JSON:API to fetch, create and update resources.
 *
 * @see {@link https://druxtjs.org/modules/druxt|Druxt module guide}
 */
class DruxtClient {
  /**
   * DruxtClient constructor.
   *
   * - Validates module options.
   * - Sets up Axios instance.
   * - Sets up options.
   *
   * @example @lang js
   * const DruxtClient = require('druxt').DruxtClient
   * const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org', {})
   *
   * @param {string} baseUrl - The Drupal base URL.
   * @param {DruxtClientOptions} [options] - The DruxtClient options object.
   */
  constructor(baseUrl, options = {}) {
    // Consola logger.
    this.log = consola.create({ defaults: {
      tag: 'DruxtClient'
    }})

    // Check for URL.
    if (!baseUrl) {
      throw new Error('The \'baseUrl\' parameter is required.')
    }

    /**
     * The Axios instance.
     *
     * @see {@link https://github.com/axios/axios#instance-methods}
     * @type {object}
     */
    this.axios = {}
    // Use Axios instance if provided.
    if (typeof options.axios === 'function') {
      this.axios = options.axios
    }

    // Else, setup new instance of Axios.
    else {
      this.axios = axios.create({
        ...options.axios || {},
        // Set baseURL if proxy is not enabled.
        baseURL: baseUrl && !(options.proxy || {}).api ? baseUrl : undefined
      })
    }

    // If Debug mode is enabled, add an Axios interceptor to log out all
    // requests and errors.
    if (options.debug) {
      const log = this.log
      // @TODO - Add test coverage.
      this.axios.interceptors.request.use((config) => {
        // The process cache runs request interceptors on a probe; it is not a request.
        if (!isProbe(config)) log.info(config.url)
        return config
      }, (error) => {
        log.error(error)
        return Promise.reject(error)
      })
    }

    /**
     * Druxt base options.
     * @type {object}
     * @private
     */
    this.options = {
      // Without a trailing slash, so it strips cleanly from the index's links.
      baseUrl: baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl,
      endpoint: '/jsonapi',
      jsonapiResourceConfig: 'jsonapi_resource_config--jsonapi_resource_config',

      ...options
    }
    // A leading slash, so a prefix joins the endpoint as `/es/api` however it was given.
    this.options.endpoint = `/${String(this.options.endpoint).replace(/^\/+/, '')}`

    // See credentials an interceptor adds, so the process cache is withheld from this instance.
    if (this.options.cache) watchCredentials(this.axios, this.options.cache.sessionCookie)

    // Share the index between clients on the same Axios instance, base URL,
    // endpoint, resource config and prefixes, as an index's links follow the prefixes.
    const indexKey = JSON.stringify([baseUrl, this.options.endpoint, this.options.jsonapiResourceConfig, this.options.prefixes || null])
    this.indexKey = indexKey
    // The generation moves on each clear, so an index fetched before one is not kept.
    if (!indexCache.has(this.axios)) indexCache.set(this.axios, { index: {}, requests: {}, generation: 0 })
    const cache = indexCache.get(this.axios)
    this.indexCache = cache
    this.indexRequests = cache.requests

    /**
     * JSON:API Index.
     *
     * Shared between clients on the same Axios instance with the same base
     * URL, endpoint, resource config and prefixes.
     *
     * @type {object}
     */
    // Keyed by URL prefix, so without a prototype for a prefix such as `constructor` to find.
    this.index = cache.index[indexKey] || (cache.index[indexKey] = Object.create(null))

    /**
     * Moves on each time `clearCache()` runs, so caches keyed by this client know to empty.
     *
     * @type {number}
     */
    this.cacheGeneration = 0
  }

  /**
   * Clear the caches this client holds, and the server's process cache.
   *
   * Empties the JSON:API index and the process cache, and moves `cacheGeneration`
   * on so results cached per client, such as menus, are fetched again.
   *
   * @example @lang js
   * this.$druxt.clearCache()
   */
  clearCache() {
    for (const prefix of Object.keys(this.index)) delete this.index[prefix]
    // A request in flight predates the clear: later callers start their own.
    for (const key of Object.keys(this.indexRequests)) delete this.indexRequests[key]
    this.indexCache.generation += 1
    resetProcessCache()
    this.cacheGeneration += 1
  }

  /**
   * Get the process cache for a scope.
   *
   * The cache holds server-side responses between requests, each for as long
   * as its Cache-Control header allows. It is off unless the `cache` option is
   * set, and it is skipped for any request that sends an Authorization header,
   * basic auth or a session cookie.
   *
   * The `content` scope, which holds every other GET response, is also off
   * unless `cache.content` is set.
   *
   * @param {string} scope - The cache scope, e.g. 'index', 'menu' or 'content'.
   * @param {string} [url] - The URL of the request the cache is asked for. The JSON:API endpoint by default.
   *
   * @returns {?object} The cache, or null when it must not be used.
   */
  processCache(scope, url = this.options.endpoint) {
    if (!this.options.cache) return null
    const { ttl, sessionCookie, maxSize = DEFAULT_MAX_SIZE, content } = this.options.cache
    if (scope === 'content' && !content) return null
    // A content entry holds its document as text already, so its size is that text's bytes.
    const sizeOf = scope === 'content' ? (value) => byteSize(value.body) : undefined
    return processCache(scope, { axios: this.axios, ttl, sessionCookie, maxSize, sizeOf, url })
  }

  /**
   * How long a document this client fetched may be cached.
   *
   * @param {object} document - A JSON:API document returned by this client.
   *
   * @returns {number} Seconds, from the response's Cache-Control. 0 when it may not be cached or is unknown.
   */
  cacheLifetime(document) {
    const record = document && typeof document === 'object' && lifetimes.get(document)
    if (!record) return 0
    // Counted from when the response arrived, not from when it is stored.
    return Math.max(0, record.seconds - Math.floor((Date.now() - record.at) / 1000))
  }

  /**
   * Add headers to the Axios instance.
   *
   * @example @lang js
   * this.$druxt.addHeaders({ 'Authorization': `Basic ${token}` })
   *
   * @param {object} headers - An object containing HTTP headers.
   */
  addHeaders (headers) {
    if (typeof headers === 'undefined') {
      return false
    }

    for (const name in headers) {
      this.axios.defaults.headers.common[name] = headers[name]
    }
  }

  /**
   * Build query URL.
   *
   * @example @lang js
   * const query = new DrupalJsonApiParams()
   * query.addFilter('status', '1')
   * const queryUrl = this.$druxt.buildQueryUrl(resourceUrl, query)
   *
   * @param {string} url - The base query URL.
   * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
   *
   * @return {string} The URL with query string.
   */
  buildQueryUrl (url, query) {
    if (!query) {
      return url
    }

    // If Query is string...
    if (typeof query === 'string') {
      return query.charAt(0) === '?' ? url + query : [url, query].join('?')
    }

    // If Query is object with 'getQueryString' function, (e.g., drupal-jsonapi-params)...
    if (typeof query === 'object' && typeof query.getQueryString === 'function' && (query = query.getQueryString())) {
      return [url, query].join('?')
    }

    // If query is object, nested values in bracket notation...
    if (typeof query === 'object' && (query = stringifyNested(query))) {
      return [url, query].join('?')
    }

    // Else...
    return url
  }

  /**
   * Check response for permissions.
   *
   * @todo - Move this to utils?
   *
   * @param {object} res - Axios GET request response object.
   *
   * @private
   */
  checkPermissions (res) {
    // Error handling: Required permissions.
    if (res.data.meta && res.data.meta.omitted) {
      const permissions = {}

      delete res.data.meta.omitted.links.help
      for (const key in res.data.meta.omitted.links) {
        const link = res.data.meta.omitted.links[key]
        const match = link.meta.detail.match(/'(.*?)'/)
        if (match && match[1]) {
          permissions[match[1]] = true
        }
      }

      if (Object.keys(permissions).length) {
        const err = {
          response: {
            statusText: res.data.meta.omitted.detail,
            data: {
              errors: [{ detail: `Required permissions:\n - ${Object.keys(permissions).join('\n - ')}` }]
            }
          }
        }
        throw err
      }
    }
  }

  /**
   * Create a JSON:API resource.
   *
   * @example @lang js
   * await this.$druxt.createResource(
   *   {
   *     type: 'node--page',
   *     attributes: {},
   *     relationships: {}
   *   },
   *   'en'
   * )
   *
   * @param {object} resource - The JSON:API resource object
   * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
   *
   * @returns {object} The response data
   */
  async createResource(resource, prefix = '') {
    if (resource.id) {
      return this.updateResource(resource, prefix)
    }

    const { href } = await this.getIndex(resource.type, prefix)
    if (!href) {
      return false
    }

    let response
    try {
      response = await this.axios.post(
        href,
        { data: resource },
        {
          headers: {
            'Content-Type': 'application/vnd.api+json'
          }
        }
      )
    } catch (err) {
      this.error(err, { url: href })
    }

    return response
  }

  /**
   * Throw a formatted error.
   *
   * @example @lang js
   * try {
   *   await this.$druxt.axios.get(url)
   * } catch (err) {
   *   this.$druxt.error(err, { url })
   * }
   *
   * @param {object} err - The error object
   * @param {object} context - The error context; the requested URL.
   *
   * @throws {Error} A formatted error.
   */
  error(err, context = {}) {
    let { url } = context
    if (!url && ((err.response || {}).config || {}).url) {
      url = err.response.config.url
    }

    const title = [
      (err.response || {}).status,
      (err.response || {}).statusText || err.message
    ].filter((s) => s).join(': ')
    // A path is shown with the base URL, an absolute URL as it is.
    const meta = { url: url && (/^https?:\/\//.test(url) ? url : [this.options.baseUrl, url].join('')) }

    // Build message.
    let message = [title]

    // Add meta information.
    if (Object.values(meta).filter((o) => o).length) {
      message.push(Object.entries(meta).filter(([, v]) => v).map(([key, value]) => `${key.toUpperCase()}: ${value}`).join('\n'))
    }

    // Add main error details.
    if (((((err.response || {}).data || {}).errors || [])[0] || {}).detail) {
      message.push(err.response.data.errors[0].detail)
    }

    const error = Error(message.join('\n\n'))
    error.response = err.response
    error.druxt = context
    throw error
  }

  /**
   * Execute an Axios GET request, with permission checking and error handling.
   *
   * With `cache.content` set, a response to a request without credentials is
   * kept in the process cache for as long as its Cache-Control allows, and
   * the next server request for the same URL is answered from it.
   *
   * @example @lang js
   * const res = await this.$druxt.get('/jsonapi/node/article')
   *
   * @param {string} url - The URL to GET.
   * @param {object} [options] - An Axios options object.
   * @param {boolean} [options.bypassCache] - Fetch from Drupal even when the process cache holds the URL, and store the fresh response.
   *
   * @returns {object} The Axios response.
   */
  async get(url, options) {
    const { bypassCache, ...config } = options || {}

    // The key is the backend and the URL alone, so a request whose own options
    // could change the response, such as headers, auth, params or a baseURL,
    // is never read from or stored. It may carry credentials, or ask for a
    // variant such as another language, consumer, query or backend.
    // Only a 200 is stored, so a caller whose validateStatus refuses one goes to Drupal.
    const cacheable = Object.keys(config).every((option) => CACHE_SAFE_OPTIONS.includes(option)) &&
      (typeof config.validateStatus !== 'function' || config.validateStatus(200))
    const before = cacheable ? this.processCache('content', url) : null
    const key = JSON.stringify([this.indexKey, url])
    if (before && !bypassCache) {
      const stored = before.get(key)
      if (stored) return this.storedResponse(stored)
    }

    try {
      // Its place in the order requests started in, which a timestamp cannot give two requests in one millisecond.
      const started = nextRequest()
      const res = await this.axios.get(url, options ? config : undefined)
      const seconds = parseCacheLifetime((res || {}).headers)
      const at = Date.now()
      // Kept with its arrival time, so the lifetime read later is what is left of it.
      if (res && res.data && typeof res.data === 'object') lifetimes.set(res.data, { seconds, at })

      // Asked again once resolved, as the request may have shown the instance to be credentialed.
      // Only a 200 is kept: a stored 404 would hide a page published after it.
      const after = before && this.processCache('content', url)
      // A request that started later, such as a bypass, may have stored its fresher answer already.
      const current = after && after.get(key)
      if (after && !(current && current.started > started) && res && res.status === 200 && res.data && typeof res.data === 'object') {
        // Stored as text, so no caller can change what the next request reads.
        const value = { body: JSON.stringify(res.data), headers: { ...res.headers }, seconds, at, started }
        after.set(key, value, seconds, before.generation)
      }

      return res
    } catch(err) {
      // Throw formatted error.
      this.error(err, { url })
    }
  }

  /**
   * Builds a response from a process cache entry.
   *
   * @private
   * @param {object} stored - The stored entry.
   *
   * @returns {object} A response with a fresh copy of the stored document.
   */
  storedResponse(stored) {
    const data = JSON.parse(stored.body)
    lifetimes.set(data, { seconds: stored.seconds, at: stored.at })
    // Only a 200 is stored.
    return { data, status: 200, headers: { ...stored.headers } }
  }

  /**
   * Get a collection of resources from the JSON:API server.
   *
   * @param {string} type - The JSON:API Resource type.
   * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
   * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
   * @param {object} [options] - (Optional) Request options.
   * @param {boolean} [options.bypassCache] - Fetch from Drupal even when the process cache holds the collection.
   *
   * @returns {object} The JSON:API collection response.
   *
   * @example @lang js
   * const collection = await this.$druxt.getCollection(
   *   'node--recipe',
   *   undefined,
   *   'en'
   * )
   */
  async getCollection(type, query, prefix, options = {}) {
    const { href } = await this.getIndex(type, prefix)
    if (!href) {
      return false
    }

    const url = this.buildQueryUrl(href, query)

    const { data } = await this.get(url, ...requestOptions(options))
    return data
  }

  /**
   * Get all resources of a collection.
   *
   * @param {string} type - The JSON:API Resource type.
   * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
   * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
   *
   * @param {object} [options] - (Optional) Request options, as `getCollection()` takes them, used for every page.
   *
   * @returns {object[]} An array of JSON:API collections.
   *
   * @example @lang js
   * const collections = await this.$druxt.getCollectionAll(
   *   'node--recipe',
   *   'fields[node--recipe]=title',
   *   'en'
   * )
   */
  async getCollectionAll(type, query, prefix, options = {}) {
    const collections = []

    let res = await this.getCollection(type, query, prefix, options)
    collections.push(res)

    while (((res.links || {}).next || {}).href) {
      query = res.links.next.href.split('?')[1]
      res = await this.getCollection(type, query, prefix, options)
      collections.push(res)
    }

    return collections
  }

  /**
   * Get index of all available resources, or the optionally specified resource.
   *
   * @example @lang js
   * const { href } = await this.$druxt.getIndex('node--article', 'en')
   *
   * @param {string} [resource] - (Optional) A specific resource to query.
   * @param {string} [langcode] - (Optional) The langcode, or the JSON:API endpoint prefix.
   *
   * @returns {object} The resource index object or the specified resource.
   */
  async getIndex(resource, langcode) {
    // The index is kept by the URL prefix it's served at, which a langcode maps to.
    const prefix = this.urlPrefix(langcode)
    // The URL fetchIndex() asks for, which the cache probes with.
    const url = [prefix, this.options.endpoint].join('')
    if (!(this.index || {})[prefix]) {
      // An index fetched by an earlier server request without credentials.
      const shared = this.processCache('index', url)
      const sharedKey = [this.indexKey, prefix || ''].join(':')
      const stored = shared && shared.get(sharedKey)
      if (stored) this.index[prefix] = stored
    }

    if (!(this.index || {})[prefix]) {
      // Concurrent callers, on this client or another sharing the index,
      // wait on one request. A failed request is dropped so the next call retries.
      const key = [this.indexKey, prefix || ''].join(':')
      const started = this.indexCache.generation
      let request = this.indexRequests[key]
      if (!request) {
        request = this.indexRequests[key] = this.fetchIndex(prefix)
        // The process cache's generation as the request starts, which a call joining it later shares. Taken
        // whether or not the cache may be used yet, as the response can make it usable.
        request.since = processCacheGeneration()
      }
      const { since } = request
      let fetched
      try {
        fetched = await request
      } finally {
        if (this.indexRequests[key] === request) delete this.indexRequests[key]
      }

      // An index fetched before a clear answers this call and is kept nowhere.
      if (started !== this.indexCache.generation) {
        return resource ? fetched.index[resource] || false : fetched.index
      }
      this.index[prefix] = fetched.index
      const shared = this.processCache('index', url)
      // Dropped when the process cache was cleared while the request was in flight.
      if (shared) shared.set(key, fetched.index, fetched.lifetime, since)
    }

    return resource ? this.index[prefix][resource] || false : this.index[prefix]
  }

  /**
   * Fetches and stores the JSON:API index for a prefix.
   *
   * @private
   * @param {string} [prefix] - (Optional) The URL prefix of the JSON:API endpoint, as `urlPrefix()` gives it.
   *
   * @returns {{index: object, lifetime: number}} The index, and the seconds it may be cached from its Cache-Control.
   */
  async fetchIndex(prefix) {
    const url = [prefix, this.options.endpoint].join('')
    const { data } = await this.get(url)
    let index = data.links

    // Throw error if index is invalid.
    if (typeof index !== 'object') {
      const err = { response: { statusText: 'Invalid JSON:API endpoint' }}
      this.error(err, { url })
    }

    // Keep the path of each resource URL. Drupal builds them on the scheme and
    // host it saw, which behind TLS or a proxy is not the base URL, so they
    // are cut by path rather than by the base URL's text.
    const basePath = urlPath(this.options.baseUrl)
    index = Object.fromEntries(Object.entries(index).map(([key, value]) => {
      value.href = this.atPrefix(stripOrigin(value.href, basePath), prefix)
      return [key, value]
    }))

    // Use JSON:API resource config to decorate the index.
    // @TODO - Add test coverage.
    // The merged index lives no longer than any response it was built from.
    const documents = [data]
    if (index[this.options.jsonapiResourceConfig]) {
      let resources = []

      // Get JSON:API resource config if permissions setup correctly.
      try {
        const config = (await this.get(index[this.options.jsonapiResourceConfig].href)).data
        resources = config.data
        documents.push(config)
      } catch(err) {
        this.log.warn(err.message)
      }

      for (const resourceType in resources) {
        const resource = resources[resourceType]
        const internal = resource.attributes.drupal_internal__id.split('--')

        const item = {
          resourceType: resource.attributes.resourceType,
          entityType: internal[0],
          bundle: internal[1],
          resourceFields: resource.attributes.resourceFields
        }

        const id = [item.entityType, item.bundle].join('--')
        index[id] = {
          ...item,
          ...index[id]
        }
      }
    }

    return { index, lifetime: Math.min(...documents.map((document) => this.cacheLifetime(document))) }
  }

  /**
   * Puts a resource URL from an index under the prefix the index was asked at, when it names another language's.
   *
   * With a default language that has no prefix, Drupal's Dynamic Page Cache can give `/es/jsonapi` the links of
   * `/jsonapi`. Those links lead to English. Only a known language's prefix is replaced, so it needs the `prefixes`
   * option.
   *
   * @private
   * @param {string} href - The resource URL, without the origin.
   * @param {string} [prefix] - (Optional) The URL prefix the index was asked at.
   *
   * @returns {string} The URL, under that prefix.
   */
  atPrefix(href, prefix) {
    if (!this.options.prefixes || typeof href !== 'string') return href
    // Drupal writes a prefix such as `français` into its links as `fran%C3%A7ais`, so prefixes are compared decoded.
    const decode = (segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    }
    const wanted = String(prefix || '').replace(/^\/+/, '')
    const known = new Set(Object.values(this.options.prefixes).filter((o) => o).map(decode))
    const endpoint = this.options.endpoint
    // The endpoint as a whole path segment, so a prefix such as `jsonapi-es` is not taken for it.
    const isEndpoint = (path) => path.startsWith(endpoint) && /^([/?#]|$)/.test(path.slice(endpoint.length))
    // A known prefix with the endpoint after it, before the endpoint alone, so a prefix named `jsonapi` is a prefix.
    const first = href.slice(1).split('/')[0]
    const at = known.has(decode(first)) && isEndpoint(href.slice(first.length + 1)) ? first : isEndpoint(href) ? '' : first
    // Cut by the segment as written, which is longer than its decoded text.
    const rest = at ? href.slice(at.length + 1) : href
    if (decode(at) === decode(wanted) || !isEndpoint(rest) || (at && !known.has(decode(at)))) return href
    return `${wanted ? `/${wanted}` : ''}${rest}`
  }

  /**
   * Get the related resources from a specified JSON:API resource.
   *
   * @example @lang js
   * const related = this.$druxt.getRelated(
   *   'node--page',
   *   id, 'uid',
   *   undefined,
   *   'en'
   * )
   *
   * @param {string} type - The JSON:API Resource type.
   * @param {string} id - The Drupal resource UUID.
   * @param {string} related - The relationship name.
   * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
   * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
   *
   * @returns {object} The related JSON:API resource(s).
   */
  async getRelated(type, id, related, query, prefix = '') {
    if (!id || !type || !related) {
      return false
    }

    let { href } = await this.getIndex(type, prefix)
    // A type the index does not list, such as a View, is served under the prefix too.
    if (!href) {
      href = [this.urlPrefix(prefix), this.options.endpoint].join('').replace(/^\/*/, '/') + '/' + type.replace('--', '/')
    }

    const url = this.buildQueryUrl(`${href}/${id}/${related}`, query)
    const { data } = await this.get(url)
    return data
  }

  /**
   * Get a JSON:API resource by type and ID.
   *
   * @example @lang js
   * const data = await this.$druxt.getResource(
   *   'node--article',
   *   id,
   *   undefined,
   *   'en'
   * )
   *
   * @param {string} type - The JSON:API Resource type.
   * @param {string} id - The Drupal resource UUID.
   * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
   * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
   * @param {object} [options] - (Optional) Request options.
   * @param {boolean} [options.bypassCache] - Fetch from Drupal even when the process cache holds the resource.
   *
   * @returns {object|boolean} The full JSON:API document; the requested resource is on the
   *   `data` property, e.g. `result.data.attributes`. Returns `false` if either `type` or
   *   `id` is missing.
   * @todo update method to take a context object instead of 4 parameters.
   */
  async getResource(type, id, query, prefix, options = {}) {
    if (!id || !type) {
      return false
    }

    let { href } = await this.getIndex(type, prefix)
    // A type the index does not list, such as a View, is served under the prefix too.
    if (!href) {
      href = [this.urlPrefix(prefix), this.options.endpoint].join('').replace(/^\/*/, '/') + '/' + type.replace('--', '/')
    }

    const url = this.buildQueryUrl([href, id].join('/'), query)
    const { data } = await this.get(url, ...requestOptions(options))
    return data
  }

  /**
   * Update a JSON:API resource.
   *
   * @example @lang js
   * await this.$druxt.updateResource(
   *   {
   *     type: 'node--page',
   *     id,
   *     attributes: {},
   *     relationships: {}
   *   },
   *   'en'
   * )
   *
   * @param {object} resource - The JSON:API resource object
   * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
   *
   * @returns {object} The response data
   */
   async updateResource(resource, prefix) {
    const { href } = await this.getIndex(resource.type, prefix)
    if (!href) {
      return false
    }
    const url = [href, resource.id].join('/')

    let response
    try {
      response = await this.axios.patch(
        url,
        { data: resource },
        {
          headers: {
            'Content-Type': 'application/vnd.api+json'
          }
        }
      )
    } catch (err) {
      this.error(err)
    }

    // @TODO - Add test coverage.
    return response
  }

  /**
   * Gives the URL prefix for a langcode, from the `prefixes` option, such as `spanish` for `es`. A langcode the map
   * lacks, or a prefix, comes back unchanged. Without a langcode, it's the prefix of the `defaultLangcode` option.
   *
   * @example @lang js
   * // With the prefixes { en: '', es: 'spanish' }:
   * this.$druxt.urlPrefix('es') // 'spanish'
   * this.$druxt.urlPrefix('en') // ''
   * this.$druxt.urlPrefix('fr') // 'fr'
   *
   * @param {string} [prefix] - (Optional) A langcode or a URL prefix, empty for none.
   *
   * @returns {string} The URL prefix.
   */
  urlPrefix(prefix = '') {
    const prefixes = this.options.prefixes
    // Without a langcode, the default language's.
    const langcode = prefix || this.options.defaultLangcode || ''
    if (!prefixes) return prefix || ''
    // A langcode the map lacks is its own prefix, the default language's too.
    return Object.prototype.hasOwnProperty.call(prefixes, langcode) ? prefixes[langcode] : langcode
  }
}

export { DruxtClient }

 /**
  * DruxtClient options object.
  *
  * @typedef {object} DruxtClientOptions
  *
  * @param {object} [axios] - Axios instance settings.
  * @param {object} [cache] - Server-side cache shared between requests that do not send credentials, each
  *   response kept for as long as its Cache-Control allows. Off by default. The Nuxt module turns it on in production.
  * @param {boolean} [cache.content=false] - Also keep entities, collections, views and route lookups, not only the index and menus.
  * @param {number} [cache.maxSize=52428800] - Bytes of responses each cache area keeps, measured as stored JSON.
  * @param {number} [cache.ttl] - Seconds a cached response may live at most. It never extends Cache-Control.
  * @param {string} [cache.sessionCookie=S?SESS[0-9a-f]+] - A pattern for the session cookie name.
  * @param {boolean} [debug=false] - Enable Debug mode for verbose console log messages.
  * @param {string} [defaultLangcode] - The langcode a request without one asks for, under its prefix, such as `en` for
  *   `/en/jsonapi` with the prefixes `{ en: 'en', es: 'es' }`. Without it, such a request is unprefixed. The Nuxt
  *   module reads it from Drupal at build.
  * @param {string} [endpoint=jsonapi] - The JSON:API endpoint.
  * @param {string} [jsonapiResourceConfig=jsonapi_resource_config--jsonapi_resource_config] -
  *   The JSON:API resource config type, used for [JSON:API Extras](https://www.drupal.org/project/jsonapi_extras) support.
  * @param {object} [prefixes] - The URL prefix Drupal serves each langcode under, such as `{ en: '', es: 'spanish' }`,
  *   so a method's `prefix` argument takes a langcode. A langcode the map lacks is its own prefix. The Nuxt module reads
  *   it from Drupal at build.
  *
  * @see {@link https://github.com/axios/axios#request-config}
  *
  * @example @lang js
  * {
  *   // Axios instance settings.
  *   axios: {
  *     // Set axios headers.
  *     headers: { 'X-Custom-Header': true },
  *   },
  *   // Enable debug console log messages.
  *   debug: true,
  *   // JSON:API endpoint.
  *   endpoint: 'api',
  * }
  */

/**
 * A correctly formatted JSON:API query string or object.
 *
 * @typedef {string|object} DruxtClientQuery
 *
 * @example @lang js
 * 'page[limit]=5&page[offset]=5'
 *
 * @example @lang js
 * new DrupalJsonApiParams().addPageLimit(5)
 *
 * @example @lang js
 * { filter: { status: 1 }, page: { limit: 5 } }
 *
 * @see {@link https://www.npmjs.com/package/drupal-jsonapi-params}
 */
