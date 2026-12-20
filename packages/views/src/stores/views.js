import md5 from 'md5'
import Vue from 'vue'

const DruxtViewsStore = ({ store }) => {
  if (typeof store === 'undefined') {
    throw new TypeError('Vuex store not found.')
  }

  /**
   * @namespace
   */
  const namespace = 'druxt/views'

  // Moved on by a flush, so results fetched before it are not stored.
  const generation = { value: 0 }

  /**
   * The druxt/views Vuex module.
   *
   * Provides a Vuex state object, mutations and actions for interacting with
   * JSON:API Views.
   *
   * @module druxt/views
   *
   * @see {@link https://druxtjs.org/explanation/druxt-store|The DruxtStore}
   */
  const module = {
    namespaced: true,

    /**
     * Vuex State object.
     *
     * @name state
     * @type {object}
     * @property {object} results - JSON:API Views results store.
     * @readonly
     */
    state: () => ({
      results: {},
    }),

    /**
     * Vuex Mutations.
     */
    mutations: {
      /**
       * @name addResults
       * @mutator {object} addResults=results Adds JSON:API Views results to the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {addResultsPayload} payload - The mutation payload.
       *
       * @example @lang js
       * this.$store.commit('druxt/views/addResults', {
       *   results,
       *   viewId,
       *   displayId,
       *   prefix,
       *   hash,
       * })
       */
      addResults(state, { results, viewId, displayId, prefix, hash }) {
        if (!results || !viewId || !displayId || !hash) return

        if (!state.results[viewId]) Vue.set(state.results, viewId, {})
        if (!state.results[viewId][displayId])
          Vue.set(state.results[viewId], displayId, {})
        if (!state.results[viewId][displayId][prefix])
          Vue.set(state.results[viewId][displayId], prefix, {})
        Vue.set(state.results[viewId][displayId][prefix], hash, results)
      },

      /**
       * @name flushResults
       * @mutator {object} flushResults=results Removes JSON:API Views results from the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {flushResultsPayload} payload - The mutation payload.
       *
       * @example @lang js
       * // Flush all results.
       * this.$store.commit('druxt/views/flushResults', {})
       *
       * // Flush target results.
       * this.$store.commit('druxt/views/flushResults', {
       *   viewId,
       *   displayId,
       *   prefix,
       *   hash,
       * })
       */
      flushResults(state, { viewId, displayId, prefix, hash }) {
        generation.value += 1
        if (!viewId) Vue.set(state, 'results', {})
        else if (viewId && !displayId && !prefix && !hash)
          Vue.set(state.results, viewId, {})
        else if (viewId && displayId && !prefix && !hash)
          Vue.set(state.results[viewId], displayId, {})
        // Delete a language or a query rather than empty it. An empty object
        // left under a query would be returned as its cached results.
        else if (viewId && displayId && prefix && !hash)
          Vue.delete((state.results[viewId] || {})[displayId] || {}, prefix)
        else if (
          viewId &&
          displayId &&
          (prefix || prefix === undefined) &&
          hash
        )
          Vue.delete(
            ((state.results[viewId] || {})[displayId] || {})[prefix] || {},
            hash,
          )
      },
    },

    /**
     * Vuex Actions.
     */
    actions: {
      /**
       * Get View results.
       *
       * - Executes query against Drupal JSON:API.
       * - Caches result in the Vuex store.
       * - Returns cached result from Vuex store when available.
       *
       * @name getResults
       * @action get=results
       * @param {object} context - The Vuex action context.
       * @param {Function} context.commit - Commits mutations to the store.
       * @param {object} context.state - The Vuex module state.
       * @param {getResultsContext} payload - The action parameters.
       * @return {object|boolean} The JSON:API Views results resource, or false where the request failed with nothing cached.
       *
       * @example @lang js
       * const { data, meta, links } = await this.$store.dispatch(
       *   'druxt/views/getResults',
       *   { viewId, displayId, query, bypassCache: false },
       * )
       */
      async getResults(
        { commit, state },
        { viewId, displayId, query, prefix, bypassCache = false },
      ) {
        const hash = query
          ? md5(this.$druxt.buildQueryUrl('', query))
          : '_default'

        let cache
        if (
          typeof (((state.results[viewId] || {})[displayId] || {})[prefix] ||
            {})[hash] !== 'undefined'
        ) {
          cache = state.results[viewId][displayId][prefix][hash]
          if (!bypassCache) return cache
        }

        const since = generation.value
        try {
          // A bypass also skips the server's process cache.
          const results = await this.$druxt.getResource(
            `views--${viewId}`,
            displayId,
            query,
            prefix,
            { bypassCache },
          )
          // The results predate a flush that happened while they were fetched.
          if (since === generation.value)
            commit('addResults', { results, viewId, displayId, prefix, hash })
          return results
        } catch (e) {
          // Fall back to cache if possible.
          return cache ? cache : false
        }
      },
    },
  }

  store.registerModule(namespace, module, {
    preserveState: Boolean(store.state[namespace]),
  })
}

export { DruxtViewsStore }

/**
 * Parameters for the `addResults` mutation.
 *
 * @typedef {object} addResultsPayload
 *
 * @param {array} results - The Drupal JSON:API Views results.
 * @param {string} viewId - The Drupal View ID.
 * @param {string} displayId - The Drupal View Display ID.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 * @param {string} hash - A unique hash based of the query string.
 *
 * @example @lang js
 * {
 *   results: [{ ... }],
 *   viewId: 'promoted_items',
 *   displayId: 'block_1',
 *   prefix: 'en',
 *   hash: '_default'
 * }
 */

/**
 * Parameters for the `flushResults` mutation.
 *
 * @typedef {object} flushResultsPayload
 *
 * @param {string} [viewId] - The Drupal View ID.
 * @param {string} [displayId] - The Drupal View Display ID.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 * @param {string} [hash] - A unique hash based of the query string.
 *
 * @example @lang js
 * {
 *   viewId: 'promoted_items',
 *   displayId: 'block_1',
 *   prefix: 'en',
 *   hash: '_default'
 * }
 */

/**
 * Parameters for the `getResults` action.
 *
 * @typedef {object} getResultsContext
 *
 * @param {string} viewId - The Drupal View ID.
 * @param {string} displayId - The Drupal View Display ID.
 * @param {(string|object)} [query] - (Optional) JSON:API Views query string.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 * @param {boolean} [bypassCache] - (Optional) Bypass the Vuex cached results.
 *
 * @example @lang js
 * {
 *   viewId: 'promoted_items',
 *   displayId: 'block_1',
 *   query: new DrupalJsonApiParams(),
 *   prefix: 'en',
 *   bypassCache: true
 * }
 */
