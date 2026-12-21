import merge from 'deepmerge'
import md5 from 'md5'
import Vue from 'vue'

import { deprecated } from '../deprecate'
import { getDrupalJsonApiParams } from '../utils/getDrupalJsonApiParams'
import {
  fieldsWithIncludes,
  includesFor,
  subIncludes,
  topIncludes,
} from '../utils/includes'

const dehydrateResources = ({
  commit,
  queryObject,
  resources,
  prefix,
  older = () => false,
}) => {
  return (resources || []).map((data) => {
    // A newer copy of this resource is already in the store. Keep that copy
    // and return a reference to it.
    if (older(data, prefix)) return { id: data.id, type: data.type }

    // Generate a query link for included resources.
    // This is used to determine if the resource is a partial.
    const link = decodeURI(((data.links || {}).self || {}).href || '')
    const href =
      typeof (queryObject.fields || {})[data.type] === 'string'
        ? [
            link.split('?')[0],
            `fields[${data.type}]=${queryObject.fields[data.type]}`,
          ].join('?')
        : link

    // Commit the included resource.
    commit('druxt/addResource', {
      prefix,
      resource: {
        data,
        links: { self: { href } },
      },
    })

    return { id: data.id, type: data.type }
  })
}

// The key a collection is stored under: its query without the fields and
// includes.
const collectionHash = (query) => {
  if (!query) return '_default'
  const queryObject = getDrupalJsonApiParams(query).getQueryObject()
  return md5(JSON.stringify({ ...queryObject, fields: {}, include: [] }))
}

// The stored collection with its resources, or undefined when getCollection
// would fetch it. A ref with no resource behind it means flushResource ran
// since the collection was stored, and that counts as not stored.
const storedCollection = (state, { type, query, prefix }) => {
  const cached = ((state.collections[type] || {})[collectionHash(query)] || {})[
    prefix
  ]
  if (!cached) return
  const hydrate = (o) =>
    (((state.resources[o.type] || {})[o.id] || {})[prefix] || {}).data
  const data = cached.data.map(hydrate)
  const included = cached.included ? cached.included.map(hydrate) : undefined
  if (!data.every((o) => o) || !(included || []).every((o) => o)) return
  return {
    ...cached,
    data,
    ...(included ? { included } : {}),
  }
}

// Removes the entries a flush names from a keyed tree, and nothing when they
// were never stored.
const flush = (tree, key, keys, leaf) => {
  const byKey = tree[key]
  if (!byKey) return
  // An empty string is a real key, so only an omitted selector widens the
  // flush.
  if (!keys.length && leaf === undefined) return Vue.delete(tree, key)
  for (const k of keys.length ? keys : Object.keys(byKey)) {
    if (!byKey[k]) continue
    if (leaf !== undefined) Vue.delete(byKey[k], leaf)
    else Vue.delete(byKey, k)
  }
}

const DruxtStore = ({ store }) => {
  if (typeof store === 'undefined') {
    throw new TypeError('Vuex store not found.')
  }

  /**
   * @namespace
   */
  const namespace = 'druxt'

  // In-flight requests for this store, kept out of the reactive state. A flush
  // drops them and moves the generation on, so a request started before it is
  // neither joined by a later dispatch nor stored when it resolves.
  const inFlight = new Map()
  const generation = { value: 0 }
  const flushInFlight = () => {
    inFlight.clear()
    bypassed.clear()
    generation.value += 1
  }
  // The newest bypass to store each slot, by the order requests started in. A
  // response from a request that started before it is not stored, so an
  // ordinary request that resolves after a bypass cannot replace its answer.
  let requests = 0
  const bypassed = new Map()
  const fresh = (slot, ticket, bypass) => {
    if ((bypassed.get(slot) || 0) > ticket) return false
    if (bypass) bypassed.set(slot, ticket)
    return true
  }
  // `storing` is the ticket of the request whose answer is being stored. A
  // resource in that answer, in a collection or as an include, is skipped
  // when the store got a newer copy of it after the request started.
  let storing
  const older = ({ id, type }, prefix) =>
    storing !== undefined &&
    (bypassed.get(JSON.stringify(['resource', type, id, prefix])) || 0) >
      storing
  const commitAs = (ticket, commit, ...args) => {
    storing = ticket
    try {
      commit(...args)
    } finally {
      storing = undefined
    }
  }

  const share = (key, request) => {
    if (!inFlight.has(key)) {
      const promise = request()
      const clear = () => {
        if (inFlight.get(key) === promise) inFlight.delete(key)
      }
      inFlight.set(key, promise)
      promise.then(clear, clear)
    }
    return inFlight.get(key)
  }

  /**
   * The DruxtStore Vuex module.
   *
   * Provides a Vuex state object, mutations and actions for interacting with
   * the DruxtClient.
   *
   * @name druxt
   * @module druxt
   *
   * @see https://druxtjs.org/explanation/druxt-store
   */
  const module = {
    namespaced: true,

    /**
     * Vuex State object.
     *
     * @name state
     * @type {object}
     * @property {DruxtClientCollections} collections - JSON:API resource collections store.
     * @property {object} resources - JSON:API resources store.
     * @readonly
     */
    state: () => ({
      collections: {},
      resources: {},
    }),

    /**
     * Vuex Getters.
     */
    getters: {
      /**
       * Whether a collection is in the store, so `druxt/getCollection` would
       * answer without a request. A flush of the collection or of any of its
       * resources makes it `false`. A `druxt/getCollection` call with
       * `bypassCache` makes a request either way.
       *
       * @name hasCollection
       * @type {Function}
       * @param {object} state - The Vuex state object.
       * @return {Function} Takes the `type`, `query` and `prefix` that `druxt/getCollection` takes, and returns a boolean.
       *
       * @example @lang js
       * this.$store.getters['druxt/hasCollection']({
       *   type: 'block--block',
       *   query,
       *   prefix: 'en',
       * })
       */
      hasCollection: (state) => (payload) => !!storedCollection(state, payload),
    },

    /**
     * Vuex Mutations.
     */
    mutations: {
      /**
       * @name addCollection
       * @mutator {object} addCollection=collections Adds a JSON:API collection to the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {addCollectionPayload} payload - The mutation payload.
       *
       * @example @lang js
       * this.$store.commit('druxt/addCollection', { collection, type, hash })
       */
      addCollection(state, { collection, type, hash, prefix }) {
        if (!state.collections[type]) Vue.set(state.collections, type, {})
        if (!state.collections[type][hash])
          Vue.set(state.collections[type], hash, {})

        // Parse the query.
        const link = decodeURI(
          (((collection || {}).links || {}).self || {}).href || '',
        )
        const query = link.split('?')[1] || ''
        const queryObject = getDrupalJsonApiParams(query).getQueryObject()

        // Store and dehydrate collection resources.
        collection.data = dehydrateResources({
          commit: this.commit,
          older,
          prefix,
          queryObject,
          resources: collection.data,
        })

        // Keep the dehydrated refs (don't delete) so a cache hit in
        // getCollection can re-hydrate `included`, same as `data`.
        if (collection.included) {
          collection.included = dehydrateResources({
            commit: this.commit,
            older,
            prefix,
            queryObject,
            resources: collection.included,
          })
        }

        // Recursively merge new collection data into stored collection.
        // The hash ignores `include`, so queries that differ only by their
        // includes share a slot. deepmerge keeps a key the incoming response
        // does not carry, which would leave the previous query's `included`
        // refs behind for getCollection to hydrate and return unasked for.
        const hadIncluded = !!collection.included
        collection = merge(
          state.collections[type][hash][prefix] || {},
          collection,
          { arrayMerge: (dst, src) => src },
        )
        if (!hadIncluded) delete collection.included

        Vue.set(state.collections[type][hash], prefix, collection)
      },

      /**
       * @name addResource
       * @mutator {object} addResource=resources Adds a JSON:API resource to the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {addResourcePayload} payload - The mutation payload.
       *
       * @example @lang js
       * this.$store.commit('druxt/addResource', { resource })
       */
      addResource(state, { prefix, resource, hash }) {
        if (hash) {
          deprecated('druxtstore-addresource-hash')
        }

        const { id, type } = (resource || {}).data || {}
        if (!id || !type) {
          // @TODO - Error?
          return
        }

        // Parse the query.
        const link = decodeURI(
          (((resource || {}).links || {}).self || {}).href || '',
        )
        const query = link.split('?')[1] || ''
        const queryObject = getDrupalJsonApiParams(query).getQueryObject()

        // Add cache flag to resource.
        const flag =
          typeof (queryObject.fields || {})[
            ((resource || {}).data || {}).type
          ] === 'string'
            ? '_druxt_partial'
            : '_druxt_full'
        resource[flag] = Date.now()

        // Ensure Resource type array is reactive.
        if (!state.resources[type]) Vue.set(state.resources, type, {})
        if (!state.resources[type][id]) Vue.set(state.resources[type], id, {})

        // Extract and store included data.
        if (resource.included) {
          dehydrateResources({
            commit: this.commit,
            older,
            prefix,
            queryObject,
            resources: resource.included,
          })
          delete resource.included
        }

        // Recursively merge new resource data into stored resource.
        resource = merge(state.resources[type][id][prefix] || {}, resource, {
          arrayMerge: (dst, src) => src,
        })

        Vue.set(state.resources[type][id], prefix, resource)
      },

      /**
       * @name flushCollection
       * @mutator {object} flushCollection=collections Removes JSON:API collections from the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {flushCollectionPayload} payload - The mutation payload.
       *
       * @example @lang js
       * // Flush all collections.
       * this.$store.commit('druxt/flushCollection', {})
       *
       * // Flush target collection, by the query it was fetched with.
       * this.$store.commit('druxt/flushCollection', { type, query, prefix })
       *
       * // Flush every collection of a type in one language.
       * this.$store.commit('druxt/flushCollection', { type, prefix })
       */
      flushCollection(state, { type, hash, query, prefix } = {}) {
        flushInFlight()
        if (!type) return Vue.set(state, 'collections', {})
        const key =
          hash !== undefined
            ? hash
            : query !== undefined
              ? collectionHash(query)
              : undefined
        flush(state.collections, type, key !== undefined ? [key] : [], prefix)
      },

      /**
       * @name flushResource
       * @mutator {object} flushResource=resources Removes JSON:API resources from the Vuex state object.
       * @param {object} state - The Vuex state object.
       * @param {flushResourcePayload} payload - The mutation payload.
       *
       * @example @lang js
       * // Flush all resources.
       * this.$store.commit('druxt/flushResource', {})
       *
       * // Flush target resource.
       * this.$store.commit('druxt/flushResource', { id, type, prefix })
       */
      flushResource(state, { type, id, prefix } = {}) {
        flushInFlight()
        if (!type) return Vue.set(state, 'resources', {})
        flush(state.resources, type, id !== undefined ? [id] : [], prefix)
      },
    },

    /**
     * Vuex Actions.
     */
    actions: {
      /**
       * Clear every Druxt cache.
       *
       * Clears the DruxtClient's caches and the server's process cache, and
       * flushes the stored collections, resources, routes, Views results, menu
       * items and schemas. Each flushed schema loads again, regenerated from
       * Drupal with `druxt.schema.refresh` or else from the build.
       *
       * @name clearCache
       * @action clearCache
       * @param {object} context - The Vuex action context.
       * @param {Function} context.commit - Commits mutations to the store.
       *
       * @example @lang js
       * await this.$store.dispatch('druxt/clearCache')
       */
      clearCache({ commit }) {
        if (this.$druxt && typeof this.$druxt.clearCache === 'function')
          this.$druxt.clearCache()

        commit('flushCollection', {})
        commit('flushResource', {})
        // Stores from other Druxt modules, flushed only when the site uses
        // them.
        for (const mutation of [
          'druxt/views/flushResults',
          'druxtMenu/flushEntities',
          'druxtRouter/flushRoutes',
          'druxtSchema/flushSchemas',
        ]) {
          if (this._mutations[mutation]) commit(mutation, {}, { root: true })
        }
      },

      /**
       * Get collection of resources.
       *
       * @name getCollection
       * @action getCollection=collections
       * @param {object} context - The Vuex action context.
       * @param {Function} context.commit - Commits mutations to the store.
       * @param {object} context.state - The Vuex module state.
       * @param {getCollectionContext} payload - The action parameters.
       * @return {object[]} Array of Drupal JSON:API resource data.
       *
       * @example @lang js
       * // Load all currently published Articles.
       * const resources = await this.$store.dispatch('druxt/getCollection', {
       *   type: 'node--article',
       *   query: new DrupalJsonApiParams().addFilter('status', '1'),
       *   bypassCache: false
       * })
       */
      async getCollection(
        { commit, state },
        { type, query, prefix, bypassCache = false },
      ) {
        const hash = collectionHash(query)

        // If the collection is stored with all its resources, re-hydrate and
        // return the data.
        const stored =
          !bypassCache && storedCollection(state, { type, query, prefix })
        if (stored) return stored

        // Identical concurrent dispatches share one request and one commit. A
        // bypass never joins a request that may be answered from the process
        // cache.
        const key = JSON.stringify([
          'collection',
          prefix,
          type,
          hash,
          getDrupalJsonApiParams(query).getQueryObject(),
          bypassCache,
        ])
        return share(key, async () => {
          const since = generation.value
          const ticket = ++requests
          // Get the collection using the DruxtClient instance.
          // A bypass also skips the server's process cache.
          const collection = await this.$druxt.getCollection(
            type,
            query,
            prefix,
            { bypassCache },
          )

          // Store the collection in the DruxtStore, unless a flush happened
          // meanwhile.
          if (
            since === generation.value &&
            fresh(
              JSON.stringify(['collection', type, hash, prefix]),
              ticket,
              bypassCache,
            )
          ) {
            commitAs(ticket, commit, 'addCollection', {
              collection: { ...collection },
              type,
              hash,
              prefix,
            })
          }

          return collection
        })
      },

      /**
       * Get JSON:API Resource.
       *
       * - Executes query against Drupal JSON:API.
       * - Caches result in the Vuex store.
       * - Returns cached result from Vuex store when available.
       *
       * @name getResource
       * @action getResource=resources
       * @param {object} context - The Vuex action context.
       * @param {Function} context.commit - Commits mutations to the store.
       * @param {Function} context.dispatch - Dispatches other store actions.
       * @param {object} context.state - The Vuex module state.
       * @param {getResourceContext} payload - The action parameters.
       * @return {object} The full JSON:API document for the resource; the resource itself is
       *   on the `data` property, e.g. `resource.data.attributes`. A failed
       *   request adds an `error` property, `{ statusCode, message }`, leaving
       *   the caller to decide what to render; a request that never reached
       *   Drupal reports a `statusCode` of 500.
       *
       * @example @lang js
       * const resource = await this.$store.dispatch('druxt/getResource', {
       *   type: 'node--article',
       *   id,
       *   bypassCache: false
       * })
       */
      async getResource(
        { commit, dispatch, state },
        { type, id, query, prefix, bypassCache = false },
      ) {
        // Get the resource from the store if it's available.
        const storedResource = ((state.resources[type] || {})[id] || {})[prefix]
          ? { ...state.resources[type][id][prefix] }
          : null

        // Parse the query.
        const queryObject = getDrupalJsonApiParams(query).getQueryObject()
        queryObject.include = Array.isArray(queryObject.include)
          ? queryObject.include.join(',')
          : queryObject.include

        // Ensure that includes are in the fields filter.
        if (
          queryObject.include &&
          typeof (queryObject.fields || {})[type] === 'string'
        ) {
          queryObject.fields[type] = fieldsWithIncludes(
            queryObject.fields[type],
            queryObject.include,
          )
        }

        // The sub-includes a related resource can take. One relationship can
        // hold several types, such as paragraphs, and each takes only the
        // includes its type has. Its stored copy shows the relationships it
        // has; a related resource that was flushed has none, so its listed
        // fields decide alone.
        const includeFor = (related, include) => {
          const stored = ((state.resources[related.type] || {})[related.id] ||
            {})[prefix]
          const relationships = Object.keys(
            ((stored || {}).data || {}).relationships || {},
          )
          return includesFor(
            include,
            (queryObject.fields || {})[related.type],
            relationships,
          )
        }

        // Hydrate included data based on the include query. A bypass takes its
        // includes from the fresh response.
        let included = []
        if (queryObject.include && storedResource && !bypassCache) {
          // Request included resources from druxt/getResource.
          const resources = await Promise.all(
            topIncludes(queryObject.include)
              .filter((s) =>
                Object.keys(storedResource.data.relationships || {}).includes(
                  s,
                ),
              )
              .map((key) => {
                let { data } = storedResource.data.relationships[key]
                data = Array.isArray(data) ? data : [data]

                // Get any sub-includes, e.g., `media,media.image` becomes
                // `image`.
                const include = subIncludes(queryObject.include, key)

                return data
                  .filter((o) => typeof o === 'object' && o)
                  .map((o) => {
                    return dispatch('getResource', {
                      id: o.id,
                      prefix,
                      type: o.type,
                      query: {
                        ...queryObject,
                        include: includeFor(o, include),
                      },
                    })
                  })
              })
              .flat(),
          )

          // Merge all nested, included resources.
          // A refused include has no data, so it is left out, as Drupal leaves
          // it out of a fresh response.
          for (const include of resources) {
            included = [
              ...included,
              ...(include.data ? [include.data] : []),
              ...(include.included || []),
            ]
          }
          storedResource.included = included
        }

        // Return if we have the full resource.
        if (!bypassCache && (storedResource || {})._druxt_full) {
          return storedResource
        }
        const isFull = typeof (queryObject.fields || {})[type] !== 'string'

        // Determine if we have all the requested field data.
        let fields = isFull ? true : (queryObject.fields || {})[type]
        if (storedResource && !isFull && fields && !bypassCache) {
          const queryFields = fields.split(',')
          const resourceFields = [
            ...Object.keys(
              ((storedResource || {}).data || {}).attributes || {},
            ),
            ...Object.keys(
              ((storedResource || {}).data || {}).relationships || {},
            ),
          ]
          const missingFields = queryFields.filter(
            (key) => !resourceFields.includes(key),
          )
          fields = !!missingFields.length

          // Modify query to load additional fields, if required.
          queryObject.fields[type] =
            (missingFields || []).join(',') || undefined
        }

        // Request the resource from the DruxtClient if required.
        let error
        let resource
        const since = generation.value
        if (bypassCache || !storedResource || fields) {
          try {
            // Identical concurrent dispatches share one request and one commit.
            const key = JSON.stringify([
              'resource',
              prefix,
              type,
              id,
              queryObject,
              bypassCache,
            ])
            resource = await share(key, async () => {
              const started = generation.value
              const ticket = ++requests
              // A bypass also skips the server's process cache.
              const response = await this.$druxt.getResource(
                type,
                id,
                getDrupalJsonApiParams(queryObject),
                prefix,
                { bypassCache },
              )
              // Stored unless a flush happened meanwhile.
              if (
                started === generation.value &&
                fresh(
                  JSON.stringify(['resource', type, id, prefix]),
                  ticket,
                  bypassCache,
                )
              ) {
                commitAs(ticket, commit, 'addResource', {
                  prefix,
                  resource: { ...response },
                })
              }
              return response
            })
          } catch (err) {
            // Without the status an empty document is the only signal, so a 401
            // reads as a resource that does not exist. A failure with no HTTP
            // response (backend unreachable, timeout, connection reset) has no
            // status, so report 500, as the router store does.
            const response = err.response || {}
            const data = response.data || {}
            error = {
              statusCode: response.status || 500,
              message:
                ((data.errors || [])[0] || {}).detail ||
                data.message ||
                err.message,
            }
          }
        }

        // Build resource to be returned: the stored entry, or the response when
        // a flush during the wait kept it out of the store and may have left a
        // stale entry.
        const stored = ((state.resources[type] || {})[id] || {})[prefix]
        const result = {
          ...(since === generation.value && stored
            ? stored
            : resource || stored),
        }

        // Merge included resources into resource.
        if (
          queryObject.include &&
          ((resource || {}).included || (storedResource || {}).included)
        ) {
          included = [
            ...((resource || {}).included || []),
            ...((storedResource || {}).included || []),
          ]
          result.included = Array.from(
            new Set(included.filter((o) => (o || {}).id).map((o) => o.id)),
          ).map((id) => included.find((o) => o.id === id))
        }

        // Report a failed request beside whatever the store holds, so the
        // caller can tell an authentication failure from a missing resource.
        if (error) {
          result.error = error
        }

        return result
      },

      /**
       * Store a JSON:API resource that is newer than any request for it.
       *
       * Adds the resource to the store, as `addResource` does. The answer to a
       * request that started earlier doesn't replace it, whether that request
       * asked for the resource, a collection that holds it or a resource that
       * includes it. Use it for Drupal's answer to a save.
       *
       * @name storeResource
       * @action storeResource=resources
       * @param {object} context - The Vuex action context.
       * @param {Function} context.commit - Commits mutations to the store.
       * @param {addResourcePayload} payload - The resource and its prefix.
       *
       * @example @lang js
       * const response = await this.$druxt.updateResource(resource, prefix)
       * this.$store.dispatch('druxt/storeResource', {
       *   resource: response.data,
       *   prefix,
       * })
       */
      storeResource({ commit }, { resource, prefix }) {
        const { id, type } = (resource || {}).data || {}
        // Mark the resource as newer than every request that has started. A
        // cache bypass is marked the same way.
        if (id && type)
          bypassed.set(
            JSON.stringify(['resource', type, id, prefix]),
            ++requests,
          )
        commit('addResource', { prefix, resource })
      },
    },
  }

  store.registerModule(namespace, module, {
    preserveState: Boolean(store.state[namespace]),
  })
}

export { DruxtStore }

/**
 * Parameters for the `addCollection` mutation.
 *
 * @typedef {object} addCollectionPayload
 *
 * @param {object} collection - A collection of JSON:API resources.
 * @param {string} type - The JSON:API collection resource type.
 * @param {string} hash - An md5 hash of the query string.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 *
 * @example @lang js
 * {
 *   collection: {
 *     jsonapi: {},
 *     data: [{}],
 *     links: {}
 *   },
 *   type: 'node--page',
 *   hash: '_default',
 *   prefix: 'en'
 * }
 */

/**
 * Parameters for the `addResource` mutation.
 *
 * @typedef {object} addResourcePayload
 *
 * @param {string} [hash] - (Deprecated) The Vuex cache hash, ignored by the mutation. See {@link https://druxtjs.org/modules/druxt/deprecations|deprecations}.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 * @param {object} resource - The JSON:API resource.
 *
 * @example @lang js
 * {
 *   prefix: 'en',
 *   resource: {
 *     jsonapi: {},
 *     data: {},
 *     links: {}
 *   },
 * }
 */

/**
 * Parameters for the `flushCollection` mutation.
 *
 * @typedef {object} flushCollectionPayload
 *
 * @param {string} [type] - (Optional) The JSON:API collection resource type. Every collection when omitted.
 * @param {DruxtClientQuery} [query] - (Optional) The query the collection was fetched with.
 * @param {string} [hash] - (Optional) The stored key of one query, in place of `query`.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode. Every prefix when omitted.
 *
 * @example @lang js
 * {
 *   type: 'node--page',
 *   query: new DrupalJsonApiParams().addFilter('status', '1'),
 *   prefix: 'en'
 * }
 */

/**
 * Parameters for the `flushResource` mutation.
 *
 * @typedef {object} flushResourcePayload
 *
 * @param {string} [type] - The JSON:API Resource type.
 * @param {string} [id] - The Drupal resource UUID.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 *
 * @example @lang js
 * {
 *   type: 'node--page',
 *   id: 'd8dfd355-7f2f-4fc3-a149-288e4e293bdd',
 *   prefix: 'en'
 * }
 */

/**
 * Parameters for the `getCollection` action.
 *
 * @typedef {object} getCollectionContext
 *
 * @param {string} type - The JSON:API collection resource type.
 * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 * @param {boolean} [bypassCache] - (Optional) Bypass the Vuex cached collection.
 *
 * @example @lang js
 * {
 *   type: 'node--page',
 *   query: new DrupalJsonApiParams().addFilter('status', '1'),
 *   bypassCache: false
 * }
 */

/**
 * Parameters for the `getResource` action.
 *
 * @typedef {object} getResourceContext
 *
 * @param {string} type - The JSON:API Resource type.
 * @param {string} id - The Drupal resource UUID.
 * @param {DruxtClientQuery} [query] - A correctly formatted JSON:API query string or object.
 * @param {string} [prefix] - (Optional) The JSON:API endpoint prefix or langcode.
 * @param {boolean} [bypassCache] - (Optional) Bypass the Vuex cached resource.
 *
 * @example @lang js
 * {
 *   type: 'node--page',
 *   id: 'd8dfd355-7f2f-4fc3-a149-288e4e293bdd',
 *   prefix: 'en',
 *   bypassCache: false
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
