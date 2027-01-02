import { DruxtClient } from 'druxt'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { getMenuLinkUrl } from './utils/link.js'

// Where the code runs. Tests replace isServer, as jsdom always has a window.
export const runtime = { isServer: () => typeof window === 'undefined' }

// Menu results, cached per client so backends and credentials never mix.
// Each entry holds the request promise, so concurrent callers share one fetch.
const menuCache = new WeakMap()

// The server cache keeps a menu's pages in an area of their own, so menus are
// kept without `cache.content`.
const MENU_AREA = { cacheArea: 'menu' }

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
  constructor(baseUrl, options = {}) {
    // Check for URL.
    if (!baseUrl) {
      throw new Error("The 'baseUrl' parameter is required.")
    }

    this.options = {
      menu: {
        jsonApiMenuItems: false,
      },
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
    const requiredFields = [
      'bundle',
      'link',
      'menu_name',
      'parent',
      'title',
      'weight',
    ]
    return this.buildQuery(
      'menu_link_content--menu_link_content',
      menuName,
      requiredFields,
      settings,
    )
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
    const query = this.buildQuery(
      'menu_link_content--menu_link_content',
      menuName,
      requiredFields,
      settings,
    )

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
   * Results are cached per client and process, keyed by the URL prefix the
   * language resolves to, the method and the query the settings build.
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
    // The client's clearCache() moves its generation on, which empties these
    // results.
    const generation = this.druxt.cacheGeneration || 0
    if (cache.generation !== generation) {
      cache.clear()
      cache.generation = generation
    }

    const jsonApiMenuItems = !!this.options.menu.jsonApiMenuItems
    const query = jsonApiMenuItems
      ? this.buildJsonApiMenuItemsQuery(menuName, settings)
      : this.buildMenuLinkContentQuery(menuName, settings)
    // By the prefix the language resolves to, so clients with another default
    // language don't share a menu.
    const cacheKey = JSON.stringify([
      this.urlPrefix(prefix),
      menuName,
      jsonApiMenuItems,
      query.getQueryString(),
    ])
    if (!cache.has(cacheKey)) {
      // The fetch takes the query the key was built from, so settings changed
      // meanwhile cannot part them.
      const request = jsonApiMenuItems
        ? this.getJsonApiMenuItems(menuName, settings, prefix, query)
        : this.getMenuLinkContent(menuName, settings, prefix, query)
      cache.set(cacheKey, request)
      // A failed request is dropped so the next call retries.
      const retry = () => cache.delete(cacheKey)
      request.then((menu) => (menu || {}).failed && retry(), retry)
      // A browser keeps one client for the whole tab, so a result would outlive
      // a login: share it only in flight.
      if (!runtime.isServer()) {
        const drop = () => {
          if (cache.get(cacheKey) === request) cache.delete(cacheKey)
        }
        request.then(drop, drop)
      }
    }

    return cache.get(cacheKey)
  }

  /**
   * The URL prefix a langcode is served under, from the Druxt client's
   * `prefixes`, or the langcode itself with a client that has none.
   *
   * @private
   *
   * @param {string} [prefix] - (Optional) The langcode, or the JSON:API endpoint prefix.
   *
   * @returns {string} The URL prefix.
   */
  urlPrefix(prefix) {
    return typeof this.druxt.urlPrefix === 'function'
      ? this.druxt.urlPrefix(prefix)
      : prefix || ''
  }

  /**
   * Gets a menus 'menu_link_content' JSON:API resources.
   *
   * - This method can only retrieve user created menu items.
   * - This is the default method for the `get()` method.
   * - Sets `attributes.url` from the link field: `link.resolvable_uri` on
   *   Drupal 11.4 and later, or else `link.uri`.
   *
   * @example @lang js
   * const menu = await druxtMenu.getMenuLinkContent('menu')
   *
   * @param {string} menuName - The menu name.
   * @param {object} settings - The Druxt Menu query settings object.
   * @param {string} prefix - (Optional) The JSON:API endpoint prefix or langcode.
   * @param {DrupalJsonApiParams} [query] - The query to send, built from the settings when omitted.
   */
  async getMenuLinkContent(
    menuName,
    settings,
    prefix,
    query = this.buildMenuLinkContentQuery(menuName, settings),
  ) {
    const resource = 'menu_link_content--menu_link_content'

    const entities = []
    const collections = await this.druxt.getCollectionAll(
      resource,
      query,
      prefix,
      MENU_AREA,
    )
    for (const collection of collections) {
      // getCollection() returns false for a resource missing from the index.
      for (const entity of (collection || {}).data || []) {
        entities.push({
          ...entity,
          attributes: {
            ...entity.attributes,
            url: getMenuLinkUrl(entity.attributes),
          },
        })
      }
    }

    return { entities }
  }

  /**
   * Gets menu items via the Drupal JSON:API Menu Items module.
   *
   * - This method gets all menu items, but requires the JSON:API Menu Items
   *   module.
   * - This method is used by the `get()` method when the `jsonApiMenuItems`
   *   option is set.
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
  async getJsonApiMenuItems(
    menuName,
    settings,
    prefix,
    query = this.buildJsonApiMenuItemsQuery(menuName, settings),
  ) {
    const menuItemsResource = `menu_items--${menuName}`

    // Add the JSON API Menu items resource to the index.
    await this.druxt.getIndex(undefined, prefix)
    // A clear while the index was fetched leaves the client without one, so
    // it is fetched again.
    // Read as the client's own property, as a prefix may be any text. The
    // index is kept by the URL prefix the langcode maps to, and by the prefix
    // as given on a client without `urlPrefix()`.
    const at = this.urlPrefix(prefix)
    const key = typeof this.druxt.urlPrefix === 'function' ? at : prefix
    const held = () =>
      Object.prototype.hasOwnProperty.call(this.druxt.index || {}, key) &&
      this.druxt.index[key]
    if (!held()) await this.druxt.getIndex(undefined, prefix)
    const index = held() || {}
    if (!(index[menuItemsResource] || {}).href) {
      index[menuItemsResource] = {
        href: `${at}${this.druxt.options.endpoint}/menu_items/${menuName}`,
      }
    }

    const entities = []
    let collections = []
    try {
      collections = await this.druxt.getCollectionAll(
        menuItemsResource,
        query,
        prefix,
        MENU_AREA,
      )
    } catch (e) {
      // The page still renders without the menu, and the store asks again.
      return { entities, failed: true }
    }
    for (const collection of collections) {
      // getCollection() returns false for a resource missing from the index.
      for (const entity of (collection || {}).data || []) {
        entities.push({
          ...entity,
          attributes: {
            ...entity.attributes,
            link: {
              uri: `internal:${entity.attributes.url}`,
            },
            parent: entity.attributes.parent || null,
          },
        })
      }
    }

    return { entities }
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
