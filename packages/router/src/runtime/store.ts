import Vue from 'vue'

import { deprecated } from '../deprecate'

const DruxtRouterStore = ({ store }) => {
  if (typeof store === 'undefined') {
    throw new TypeError('Vuex store not found.')
  }

  /**
   * @namespace
   */
  const namespace = 'druxtRouter'

  // Moved on by a flush, so a route fetched before it is not stored.
  const generation = { value: 0 }
  // Lookups still running, by path, so identical concurrent calls share
  // one request. A flush drops them, so a call after it asks Drupal again.
  const inFlight = new Map()

  /**
   * The druxtRouter Vuex module.
   *
   * Provides a Vuex state object, mutations and actions for interacting with
   * the Drupal JSON:API.
   *
   * @name druxtRouter
   * @module druxtRouter
   *
   * @see https://druxtjs.org/explanation/druxt-store
   *
   * @todo Change namespace to `druxt/router`.
   */
  const module = {
    namespaced: true,

    /**
     * Vuex State object.
     *
     * @name state
     * @type {object}
     * @property {object} entities - Drupal entity store.
     * @property {boolean|object} redirect - Active redirect.
     * @property {object} route - Active route.
     * @property {object} routes - Route store.
     * @readonly
     */
    state: () => ({
      entities: {},
      redirect: false,
      route: {},
      routes: {},
    }),

    /**
     * Vuex Mutations.
     */
    mutations: {
      /**
       * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
       *   Use the DruxtStore druxt/addResource mutation instead.
       * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-store-addentity
       * @see {@link https://druxtjs.org/api/packages/druxt/stores/druxt}
       *
       * @name addEntity
       * @mutator {object} addEntity=entities Adds specified Drupal entity JSON:API resource data to the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {object} entity - The Drupal entity JSON:API resource data.
       *
       * @example @lang js
       * this.$store.commit('druxtRouter/addEntity', entity)
       */
      addEntity(state, entity) {
        deprecated('druxtrouter-store-addentity')
        if (!entity || typeof entity.id === 'undefined') {
          // @TODO - Error?
          return
        }
        state.entities[entity.id] = entity
      },

      /**
       * @name setRedirect
       * @mutator {object} setRedirect=redirect Sets the active redirect.
       * @param {object} state - The Vuex state object.
       * @param {object} redirect - The Redirect object.
       *
       * @example @lang js
       * this.$store.commit('druxtRouter/setRedirect', redirect)
       */
      setRedirect(state, redirect) {
        state.redirect = redirect
      },

      /**
       * @name addRoute
       * @mutator {object} addRoute=routes Adds the supplied route to the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {addRoutePayload} payload - The mutation payload.
       *
       * @example @lang js
       * this.$store.commit('druxtRouter/addRoute', { path, route })
       */
      addRoute(state, { path, route }) {
        if (typeof path !== 'string' || typeof route === 'undefined') {
          // @TODO - Error?
          return
        }

        Vue.set(state.routes, path, route)
      },

      /**
       * @name flushRoutes
       * @mutator {object} flushRoutes=routes Removes routes from the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {object} [payload] - The mutation payload.
       * @param {string} [payload.path] - (Optional) The path to remove. Every route when omitted.
       *
       * @example @lang js
       * this.$store.commit('druxtRouter/flushRoutes', { path: '/about' })
       */
      flushRoutes(state, { path } = {}) {
        generation.value += 1
        inFlight.clear()
        if (path) Vue.delete(state.routes, path)
        else Vue.set(state, 'routes', {})
      },

      /**
       * @name setRoute
       * @mutator {object} setRoute=route Sets the active route by path, or from a route object.
       * @param {object} state - The Vuex state object.
       * @param {string|object} payload - The route path, or an object with the `path` and its `route`.
       *
       * @example @lang js
       * this.$store.commit('druxtRouter/setRoute', '/')
       *
       * @example @lang js
       * // A route the cache does not hold, such as one fetched before a flush.
       * this.$store.commit('druxtRouter/setRoute', { path, route })
       */
      setRoute(state, payload) {
        // A path on its own names a route the cache must already hold.
        const { path, route } =
          typeof payload === 'string'
            ? { path: payload, route: state.routes[payload] }
            : payload || {}

        if (typeof path !== 'string' || typeof route === 'undefined') {
          // @TODO - Error?
          return
        }

        state.route = route
      },
    },

    /**
     * Vuex Actions.
     */
    actions: {
      /**
       * Get route and redirect information.
       *
       * - Dispatches `druxtRouter/getRoute` action.
       * - Sets the active route.
       * - Sets the active redirect.
       *
       * @name get
       * @action get=route
       * @param {string} path - The router path.
       * @return {object} The route and redirect information, or `{ error, route }` when the
       *   route has an error with a status code, such as a 403 or 404. The
       *   active route and redirect are not set in that case.
       *
       * @example @lang js
       * const { redirect, route } = await this.$store.dispatch(
       *   'druxtRouter/get',
       *   '/',
       * )
       *
       * @example @lang js
       * // A missing path returns the error, for the caller to render.
       * const { error } = await this.$store.dispatch(
       *   'druxtRouter/get',
       *   '/missing',
       * )
       * if (error) this.$nuxt.error(error)
       */
      async get({ commit, dispatch }, path) {
        // Get route by path from 'getRoute'.
        const route = await dispatch('getRoute', path)

        // Handle route errors. The middleware renders the Nuxt error page.
        if (route.error && typeof route.error.statusCode !== 'undefined') {
          return { error: route.error, route }
        }

        // Set active route. A flush while the route was fetched keeps it out of
        // the cache, so set it from the route itself rather than by path.
        commit('setRoute', { path, route })

        // Set active redirect.
        const redirect = this.$druxtRouter().getRedirect(path, route)
        commit('setRedirect', redirect)

        return { redirect, route }
      },

      /**
       * Get Entity.
       *
       * - Executes query against Drupal JSON:API.
       * - Caches result in the Vuex store.
       * - Returns cached result from Vuex store when available.
       * - Shares one request between identical calls made while it runs.
       *
       * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
       *   Use the DruxtStore druxt/getResource action instead.
       * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-store-getentity
       * @see {@link https://druxtjs.org/api/packages/druxt/stores/druxt}
       *
       * @name getEntity
       * @action getEntity=entities
       * @param {object} context - The Vuex action context.
       * @param {Function} context.commit - Commits mutations to the store.
       * @param {object} context.state - The Vuex module state.
       * @param {object} query - The JSON:API resource query.
       * @return {object} The Drupal entity JSON:API resource data.
       *
       * @example @lang js
       * const entity = await this.$store.dispatch('druxtRouter/getEntity', {
       *   type: 'node--article',
       *   id,
       * })
       *
       * @todo Rename getEntity to getResource.
       */
      async getEntity({ commit, state }, query) {
        deprecated('druxtrouter-store-getentity')
        if (typeof state.entities[query.id] !== 'undefined') {
          return state.entities[query.id]
        }

        const entity = await this.app.store.dispatch('druxt/getResource', query)

        commit('addEntity', entity.data)

        return entity.data
      },

      /**
       * Get multiple resources.
       *
       * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
       *   Use the DruxtStore druxt/getCollection action instead.
       * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-store-getresources
       * @see {@link https://druxtjs.org/api/packages/druxt/stores/druxt}
       *
       * @name getResources
       * @action getResources
       * @param {object} app - The Nuxt app context.
       * @param {getResourcesContext} payload - The action parameters.
       * @return {object[]} Array of Drupal JSON:API resource data.
       *
       * @example @lang js
       * // Load currently published Articles.
       * const query = new DrupalJsonApiParams()
       * query.addFilter('status', '1')
       * const resources = await this.$store.dispatch(
       *   'druxtRouter/getResources',
       *   { resource: 'node--article', query },
       * )
       */
      async getResources(app, { resource, query }) {
        deprecated('druxtrouter-store-getresources')
        const collection = await this.app.store.dispatch(
          'druxt/getCollection',
          { type: resource, query },
        )
        return collection.data || false
      },

      /**
       * Get Route.
       *
       * - Executes query against Drupal Decoupled router.
       * - Caches result in the Vuex store.
       * - Returns cached result from Vuex store when available.
       *
       * @name getRoute
       * @action getRoute=route
       * @param {string} path - The route path.
       * @return {object} The route object.
       *
       * @example @lang js
       * const route = await this.$store.dispatch('druxtRouter/getRoute', '/')
       */
      async getRoute({ commit, state }, path) {
        if (typeof state.routes[path] !== 'undefined') {
          return state.routes[path]
        }
        if (inFlight.has(path)) return inFlight.get(path)

        // Fetches the route, and stores it unless a flush happened meanwhile or
        // the failure may be transient.
        const lookup = async () => {
          const since = generation.value
          let route
          try {
            route = await this.$druxtRouter().getRoute(path)
          } catch (err) {
            // `err.response` is only set when the backend actually returned an
            // HTTP response; a network failure (backend unreachable, timeout,
            // connection reset) leaves it undefined, so fall back to `err`
            // itself rather than crashing on the access.
            const statusCode = (err.response || {}).status || 500
            const message =
              ((err.response || {}).data || {}).message || err.message
            route = { error: { statusCode, message } }

            // Store only a 4xx from the backend, so a transient failure is
            // retried.
            if (statusCode < 400 || statusCode >= 500 || !err.response)
              return route
          }

          // The route predates a flush that happened while it was fetched.
          if (since === generation.value) commit('addRoute', { path, route })

          return route
        }

        const request = lookup()
        inFlight.set(path, request)
        try {
          return await request
        } finally {
          if (inFlight.get(path) === request) inFlight.delete(path)
        }
      },
    },
  }

  store.registerModule(namespace, module, {
    preserveState: Boolean(store.state[namespace]),
  })
}

export { DruxtRouterStore }

/**
 * Parameters for the `addRoute` mutation.
 *
 * @typedef {object} addRoutePayload
 *
 * @param {string} path - The route path.
 * @param {object} route - The route object.
 *
 * @example @lang js
 * {
 *   path: '/',
 *   route: {}
 * }
 */

/**
 * Parameters for the `getResources` action.
 *
 * @typedef {object} getResourcesContext
 *
 * @param {string} resource - The JSON:API resource type.
 * @param {string|object} query - A JSON:API query string or object.
 *
 * @example @lang js
 * {
 *   resource: 'node--article',
 *   query: new DrupalJsonApiParams().addFilter('status', '1')
 * }
 */
