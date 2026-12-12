/* global globalThis */
import { DruxtClient } from 'druxt'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'

// Where the code runs. Tests replace isServer, as jsdom always has a window.
export const runtime = { isServer: () => typeof window === 'undefined' }

// Menu results, cached per client so backends and credentials never mix.
// Each entry holds the request promise, so concurrent callers share one fetch.
const menuCache = new WeakMap()

// The process cache's generation, which druxt moves on each clear, shared through this symbol.
const GENERATION = Symbol.for('druxt.processCacheGeneration')

// How long each menu result may be cached: the shortest Cache-Control lifetime of its pages.
const lifetimes = new WeakMap()

// The values of the `cache.vary` headers each menu result's pages were sent
// with, or `null` when its pages differ.
const variants = new WeakMap()

/**
 * DruxtMenu class.
 *
 * Provides methods for accessing Menu items from the Drupal JSON:API.
 *
 * @see https://druxtjs.org/modules/menu
 */
class DruxtMenu {
  /**
   * DruxtMenu constructor.
   *
   * - Validates module options.
   * - Sets up a DruxtRouter instance.
   *
   * @example @lang js
   * const druxtMenu = new DruxtMenu('https://example.com', {})
   *
   * @param {string} baseUrl - The URL of the Drupal backend.
   * @param {ModuleOptions} options - The module options.
   */
  constructor (baseUrl, options = {}) {
    // Check for URL.
    if (!baseUrl) {
      throw new Error('The \'baseUrl\' parameter is required.')
    }

    this.options = {
      menu: {
        jsonApiMenuItems: false
      },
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
    this.druxt = options.druxtClient || new DruxtClient(baseUrl, options)
  }

  /**
   * Builds the JSON:API query.
   *
   * @private
   *
   * @param {string} resource - The JSON:API resource type.
   * @param {string} menuName  - The menu name.
   * @param {string[]} requiredFields - An array of required fields for the menu resource.
   * @param {object} settings - Druxt menu query settings.
   *
   * @returns {DrupalJsonApiParams}
   */
  buildQuery(resource, menuName, requiredFields, settings) {
    const query = new DrupalJsonApiParams()
      .addFilter('enabled', '1')
      .addFilter('menu_name', menuName)

    // Filter fields based on settings.
    let fields = []
    if ((settings || {}).requiredOnly) {
      fields = [...requiredFields]
    }
    if (Array.isArray((settings || {}).fields)) {
      fields = [...settings.fields, ...requiredFields]
    }
    if (fields.length) {
      query.addFields(resource, fields)
    }

    return query
  }

  /**
   * Builds the query for the `menu_link_content` method.
   *
   * @private
   *
   * @param {string} menuName - The menu name.
   * @param {object} settings - The Druxt Menu query settings object.
   *
   * @returns {DrupalJsonApiParams}
   */
  buildMenuLinkContentQuery(menuName, settings) {
    const requiredFields = ['bundle', 'link', 'menu_name', 'parent', 'title', 'weight']
    return this.buildQuery('menu_link_content--menu_link_content', menuName, requiredFields, settings)
  }

  /**
   * Builds the query for the JSON:API Menu Items method.
   *
   * @private
   *
   * @param {string} menuName - The menu name.
   * @param {object} settings - The Druxt Menu query settings object.
   *
   * @returns {DrupalJsonApiParams}
   */
  buildJsonApiMenuItemsQuery(menuName, settings) {
    const requiredFields = ['menu_name', 'parent', 'title', 'url', 'weight']
    const query = this.buildQuery('menu_link_content--menu_link_content', menuName, requiredFields, settings)

    if ((settings || {}).max_depth) {
      query.addFilter('max_depth', parseInt(settings.max_depth))
    }
    if ((settings || {}).min_depth) {
      query.addFilter('min_depth', parseInt(settings.min_depth))
    }
    if ((settings || {}).parent) {
      query.addFilter('parent', settings.parent)
    }

    return query
  }

  /**
   * Gets the menu items JSON:API resources using the configured method.
   *
   * Results are cached per client and process, keyed by prefix, method and the query the settings build.
   *
   * @example @lang js
   * const menu = await druxtMenu.get('main')
   *
   * @param {string} menuName - The menu name.
   * @param {object} settings - The Druxt Menu query settings object.
   * @param {string} prefix - (Optional) The JSON:API endpoint prefix or langcode.
   */
  async get(menuName, settings, prefix) {
    if (!menuCache.has(this.druxt)) menuCache.set(this.druxt, new Map())
    const cache = menuCache.get(this.druxt)
    // The client's clearCache() moves its generation on, which empties these results.
    const generation = this.druxt.cacheGeneration || 0
    if (cache.generation !== generation) {
      cache.clear()
      cache.generation = generation
    }

    const jsonApiMenuItems = !!this.options.menu.jsonApiMenuItems
    const query = jsonApiMenuItems
      ? this.buildJsonApiMenuItemsQuery(menuName, settings)
      : this.buildMenuLinkContentQuery(menuName, settings)
    const cacheKey = JSON.stringify([prefix || '', menuName, jsonApiMenuItems, query.getQueryString()])
    if (!cache.has(cacheKey)) {
      const request = (async () => {
        // A menu fetched by an earlier server request without credentials. The
        // cache is asked with the URL the menu comes from, which an interceptor may look at.
        const url = typeof this.druxt.processCache === 'function' ? await this.menuUrl(menuName, prefix, jsonApiMenuItems, query) : undefined
        const processCache = (scope, partition) => {
          if (typeof this.druxt.processCache !== 'function') return null
          return partition === undefined ? this.druxt.processCache(scope, url) : this.druxt.processCache(scope, url, partition)
        }
        const sharedKey = JSON.stringify([this.druxt.indexKey, cacheKey])
        const shared = processCache('menu')
        const stored = shared && shared.get(sharedKey)
        if (stored) return stored
        // Taken whether or not the cache may be used yet, as the response can make it usable.
        const clears = globalThis[GENERATION]
        const since = clears ? clears.value : (shared ? shared.generation : undefined)
        // The fetch takes the query the key was built from, so settings changed meanwhile cannot part them.
        const result = await (jsonApiMenuItems
          ? this.getJsonApiMenuItems(menuName, settings, prefix, query)
          : this.getMenuLinkContent(menuName, settings, prefix, query))
        // Asked again once resolved: the request may have shown credentials.
        // The result is stored in the partition the request started in,
        // because the headers may have changed since.
        const after = processCache('menu', shared ? shared.partition : undefined)
        // No record means the fetch failed, so nothing is written and an
        // earlier entry stays. A recorded 0 is Drupal refusing, which set() keeps.
        // The write is also dropped when the cache was cleared while the request
        // was in flight: the result was fetched before the clear and predates it.
        // A menu is also not stored when a page of it was sent with other
        // values for the headers in `cache.vary` than the partition is keyed
        // by. The instance's headers may have changed between two pages.
        const wanted = (shared || after || {}).variant
        const sent = variants.get(result)
        const matches = sent === undefined || wanted === undefined || sent === wanted
        if (after && matches && lifetimes.has(result)) after.set(sharedKey, result, lifetimes.get(result), since)
        return result
      })()
      cache.set(cacheKey, request)
      // A failed request is dropped so the next call retries.
      request.catch(() => cache.delete(cacheKey))
      // A browser keeps one client for the whole tab, so a result would outlive a login: share it only in flight.
      if (!runtime.isServer()) {
        const drop = () => { if (cache.get(cacheKey) === request) cache.delete(cacheKey) }
        request.then(drop, drop)
      }
    }

    return cache.get(cacheKey)
  }

  /**
   * The URL a menu's first page is fetched from, with its query.
   *
   * @private
   *
   * @param {string} menuName - The menu name.
   * @param {string} prefix - The JSON:API endpoint prefix or langcode.
   * @param {boolean} jsonApiMenuItems - Whether the menu comes from the JSON:API Menu Items module.
   * @param {DrupalJsonApiParams} query - The query the menu is fetched with.
   *
   * @returns {string} The URL, or the JSON:API endpoint when the index has none.
   */
  async menuUrl(menuName, prefix, jsonApiMenuItems, query) {
    const endpoint = `${prefix || ''}${this.druxt.options.endpoint}`
    let href
    if (jsonApiMenuItems) {
      // getJsonApiMenuItems() adds the resource to the index with this href when the index has none.
      const index = (await this.druxt.getIndex(undefined, prefix)) || {}
      href = (index[`menu_items--${menuName}`] || {}).href || `${endpoint}/menu_items/${menuName}`
    } else {
      href = ((await this.druxt.getIndex('menu_link_content--menu_link_content', prefix)) || {}).href
    }
    if (!href) return endpoint
    return typeof this.druxt.buildQueryUrl === 'function' ? this.druxt.buildQueryUrl(href, query) : href
  }

  /**
   * Records how long a menu result may be cached.
   *
   * @private
   *
   * @param {object} result - The menu result.
   * @param {object[]} collections - The JSON:API collections the result was built from.
   *
   * @returns {object} The result.
   */
  withLifetime(result, collections) {
    const lifetime = (collection) => typeof this.druxt.cacheLifetime === 'function' ? this.druxt.cacheLifetime(collection) : 0
    lifetimes.set(result, collections.length ? Math.min(...collections.map(lifetime)) : 0)
    if (typeof this.druxt.cacheVariant === 'function' && collections.length) {
      const sent = collections.map((collection) => this.druxt.cacheVariant(collection))
      variants.set(result, sent.every((item) => item === sent[0]) ? sent[0] : null)
    }
    return result
  }

  /**
   * Gets a menus 'menu_link_content' JSON:API resources.
   *
   * - This method can only retrieve user created menu items.
   * - This is the default method for the `get()` method.
   *
   * @example @lang js
   * const menu = await druxtMenu.getMenuLinkContent('menu')
   *
   * @param {string} menuName - The menu name.
   * @param {object} settings - The Druxt Menu query settings object.
   * @param {string} prefix - (Optional) The JSON:API endpoint prefix or langcode.
   * @param {DrupalJsonApiParams} [query] - The query to send, built from the settings when omitted.
   */
  async getMenuLinkContent(menuName, settings, prefix, query = this.buildMenuLinkContentQuery(menuName, settings)) {
    const resource = 'menu_link_content--menu_link_content'

    const entities = []
    const collections = await this.druxt.getCollectionAll(resource, query, prefix)
    for (const collection of collections) {
      // getCollection() returns false for a resource missing from the index.
      for (const entity of (collection || {}).data || []) {
        entities.push(entity)
      }
    }

    return this.withLifetime({ entities }, collections)
  }

  /**
   * Gets menu items via the Drupal JSON:API Menu Items module.
   *
   * - This method gets all menu items, but requires the JSON:API Menu Items module.
   * - This method is used by the `get()` method when the `jsonApiMenuItems` option is set.
   *
   * @see {@link https://www.drupal.org/project/jsonapi_menu_items|JSON:API Menu Items}
   *
   * @example @lang js
   * const menu = await druxtMenu.getJsonApiMenuItems(
   *   'menu',
   *   {
   *     requiredOnly: true,
   *   }
   * )
   *
   * @param {string} menuName - The menu name.
   * @param {object} settings - The Druxt Menu query settings object.
   * @param {string} prefix - (Optional) The JSON:API endpoint prefix or langcode.
   * @param {DrupalJsonApiParams} [query] - The query to send, built from the settings when omitted.
   */
  async getJsonApiMenuItems(menuName, settings, prefix, query = this.buildJsonApiMenuItemsQuery(menuName, settings)) {
    const menuItemsResource = `menu_items--${menuName}`

    // Add the JSON API Menu items resource to the index.
    await this.druxt.getIndex(undefined, prefix)
    if (!(this.druxt.index[prefix][menuItemsResource] || {}).href) {
      this.druxt.index[prefix][menuItemsResource] = { href: `${prefix || ''}${this.druxt.options.endpoint}/menu_items/${menuName}` }
    }

    const entities = []
    let collections = []
    try {
      collections = await this.druxt.getCollectionAll(menuItemsResource, query, prefix)
    } catch(e) {
      return { entities }
    }
    for (const collection of collections) {
      for (const entity of collection.data) {
        entities.push({
          ...entity,
          attributes: {
            ...entity.attributes,
            link: {
              uri: `internal:${entity.attributes.url}`,
            },
            parent: entity.attributes.parent || null,
          }
        })
      }
    }

    return this.withLifetime({ entities }, collections)
  }
}

export { DruxtMenu }

/**
 * Module options.
 *
 * @typedef {object} ModuleOptions
 *
 * @see {@link ./typedefs/moduleOptions|ModuleOptions}
 */
