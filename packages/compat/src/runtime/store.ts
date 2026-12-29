import type { Pinia } from 'pinia'
import { getDruxtStores } from '@druxt/core/registry'
import { isMapKey, ownValue } from '@druxt/core/routes'
import { warnCompat, warnRemoved } from './warn'
import { DRUXT_REMOVED } from '@druxt/compat/removed'
import type { DruxtRemovedName } from '@druxt/compat/removed'

/** Where a 1.x action or mutation moved to on 2.x, and how its payload and its result translate. */
export interface MovedStoreCall {
  /** The 2.x store's namespace, and the action's name. */
  to: readonly [namespace: string, action: string]
  /** Makes the 2.x payload from the 1.x one. */
  payload?: (payload: unknown) => unknown
  /** Makes the 1.x result from the 2.x one. */
  result?: (result: unknown) => unknown
}

/** A view's results as the 2.x views store holds them. */
interface ViewResults { resources?: unknown[], included?: unknown[], count?: number, links?: unknown }

/** Makes Drupal's results document, which 1.x's views store answered with and held, from the 2.x results. */
const viewsDocument = (results: ViewResults): Record<string, unknown> => ({
  data: results.resources || [],
  ...(results.included ? { included: results.included } : {}),
  meta: results.count === undefined ? {} : { count: results.count },
  ...(results.links ? { links: results.links } : {}),
})

/** Reads a query string as a query. A parameter that it repeats has each of its values, in a list. */
const queryOf = (search: string): Record<string, string | string[]> => {
  const params = new URLSearchParams(search)
  return Object.fromEntries([...new Set(params.keys())].map((name) => {
    const values = params.getAll(name)
    return [name, values.length > 1 ? values : values[0]!]
  }))
}

/**
 * The 1.x calls that moved on 2.x.
 *
 * 1.x's router store held the entities. 2.x holds every resource in the Druxt store. 1.x's views store was the
 * module `druxt/views`, which 2.x registers as `druxtViews`.
 */
export const MOVED_STORE_CALLS: Readonly<Record<string, MovedStoreCall>> = {
  // 1.x took the query as a query string too, and answered Drupal's document, or false for a request that failed.
  'druxt/views/getResults': {
    to: ['druxtViews', 'getResults'],
    payload: (context) => {
      const { query } = (context || {}) as { query?: unknown }
      return typeof query === 'string' ? { ...(context as object), query: queryOf(query) } : context
    },
    result: (results) => (results ? viewsDocument(results as ViewResults) : false),
  },
  // 1.x could empty one query by its `hash`. 2.x empties the language the query is in.
  'druxt/views/flushResults': { to: ['druxtViews', 'flushResults'] },
  // 1.x took the entity itself.
  'druxtRouter/addEntity': { to: ['druxt', 'addResource'], payload: (entity) => ({ resource: { data: entity } }) },
  // 1.x returned the entity, not the document.
  'druxtRouter/getEntity': { to: ['druxt', 'getResource'], result: (document) => (document as { data?: unknown } | undefined)?.data },
  // 1.x named the type `resource`. It returned the collection's data, or false.
  'druxtRouter/getResources': {
    to: ['druxt', 'getCollection'],
    payload: (query) => {
      const { resource, ...rest } = (query || {}) as { resource?: string }
      return { type: resource, ...rest }
    },
    result: (collection) => (collection as { data?: unknown } | undefined)?.data || false,
  },
  'druxtMenu/flushEntities': { to: ['druxtMenu', 'flush'] },
}

/**
 * The 1.x payloads of calls that kept their name on 2.x.
 *
 * 1.x's `druxtMenu/get` took a menu's name alone, or an object with the menu's query as `settings`.
 */
const LEGACY_PAYLOADS: Readonly<Record<string, (payload: unknown) => unknown>> = {
  'druxtMenu/get': (context) => {
    if (!context || typeof context !== 'object') return { name: context }
    const { settings, ...rest } = context as { settings?: unknown, query?: unknown }
    return settings === undefined || rest.query !== undefined ? rest : { ...rest, query: settings }
  },
}

/** The 1.x calls that 2.x has no store action for, each with what to do instead. */
export const GONE_STORE_CALLS: Readonly<Record<string, string>> = {
  'druxtSchema/addSchema': 'the schema store reads schemas on `get()`; there is nothing to add',
  'druxt/views/addResults': 'the views store fills results on `getResults()`; there is nothing to add',
  'druxtMenu/addEntities': 'the menu store fills links on `get()`; there is nothing to add',
}

/**
 * The entry for a 1.x `hash` that 2.x ignores, when a call passes one.
 *
 * 1.x kept a resource under a `hash`, deprecated in 0.6.0, and a collection under the md5 of its query.
 *
 * @param type - The call, such as `druxt/addResource`.
 * @param payload - The call's payload.
 * @returns The entry's name in the list of what 2.x removed, or undefined for a call with no such hash.
 */
const ignoredHash = (type: string, payload: unknown): DruxtRemovedName | undefined => {
  const hash = (payload as { hash?: unknown } | null | undefined)?.hash
  if (hash === undefined) return undefined
  if (type === 'druxt/addResource') return 'addResourceHash'
  if (type === 'druxt/flushCollection' && typeof hash === 'string' && /^[0-9a-f]{32}$/i.test(hash)) return 'flushCollectionHash'
  return undefined
}

/** A 1.x store's state that has another shape on 2.x: the 2.x store it is read from, and how its state translates. */
export interface MovedStoreState {
  /** The 2.x store's namespace. */
  from: string
  /** Makes the 1.x state over the 2.x one. It reads the 2.x state each time it is read, as a site can keep it. */
  state: (read: () => unknown) => unknown
}

/**
 * The 1.x namespaces whose state moved on 2.x.
 *
 * 1.x's views store kept each document under its view, its display, its language and its query. 2.x keeps one record,
 * keyed by all four. A site with no language prefix has its results under `undefined`, as 1.x kept them.
 */
export const MOVED_STORE_STATE: Readonly<Record<string, MovedStoreState>> = {
  'druxt/views': {
    from: 'druxtViews',
    state: (read) => ({ get results() {
      const results: Record<string, Record<string, Record<string, Record<string, unknown>>>> = {}
      for (const [key, value] of Object.entries((read() as { results?: Record<string, ViewResults> } | undefined)?.results || {})) {
        // The key is `<view>:<display>:<prefix>:<hash>`. Its prefix is percent-encoded, and empty for none.
        const [view, display, prefix, hash] = key.split(':') as [string, string, string, string]
        const language = prefix ? decodeURIComponent(prefix) : 'undefined'
        // A view's and a display's machine names are Drupal's. One a map keeps no value under is left out.
        if (![view, display, language, hash].every((part) => part && isMapKey(part))) continue
        const displays = ownValue(results, view) || (results[view] = {})
        const languages = ownValue(displays, display) || (displays[display] = {})
        const queries = ownValue(languages, language) || (languages[language] = {})
        queries[hash] = viewsDocument(value)
      }
      return results
    } }),
  },
}

/** The Vuex-shaped `$store`. */
export interface LegacyStore {
  /**
   * Each Pinia store's state, under its 1.x Vuex namespace, such as `$store.state.druxt` and
   * `$store.state.druxtRouter`.
   */
  readonly state: Record<string, unknown>

  /** The getters. 2.x stores have state and actions, and no getters, so a read gives undefined and warns. */
  readonly getters: Record<string, unknown>

  /**
   * Calls a Pinia action, as in `dispatch('druxt/getResource', payload)`.
   *
   * The action is found by its name, or through `MOVED_STORE_CALLS`.
   */
  dispatch: (type: string, payload?: unknown) => Promise<unknown>

  /**
   * Calls a Pinia action, as in `commit('druxt/addResource', payload)`.
   *
   * 2.x has no mutations, so a commit calls the action of that name.
   */
  commit: (type: string, payload?: unknown) => unknown

  /** Gets the Pinia store a 1.x namespace maps onto. `mapState()` and the other helpers use it. */
  store: (namespace: string) => Record<string, unknown> | undefined
}

/**
 * Creates the Vuex-shaped `$store`, on top of the Pinia stores that core registers under their 1.x namespaces.
 *
 * It answers `state.druxt`, `dispatch('druxt/getResource', …)` and `commit('druxtRouter/setRoute', …)`.
 *
 * - A 2.x store has actions where 1.x had mutations. So `commit` and `dispatch` both call the action of that name.
 * - The actions that moved are in `MOVED_STORE_CALLS`. Their payloads and results are translated.
 * - A call with no 2.x action throws. The error names what to do instead.
 *
 * @param pinia - The request's Pinia. With it, a call after an `await` on the server reads this request's stores,
 * and not the stores of whichever request last set the active Pinia. The plugin passes it.
 * @returns The store.
 *
 * @example @lang js
 * const { data } = await this.$store.dispatch('druxt/getResource', { type: 'node--page', id })
 * const route = this.$store.state.druxtRouter.route
 */
export const createLegacyStore = (pinia?: Pinia): LegacyStore => {
  const stores = getDruxtStores()
  // A namespace and an action are read as the registry's and the store's own. A 1.x call can name any text, and
  // every object inherits a member for one such as `constructor`.
  const instance = (namespace: string) => {
    const definition = ownValue(stores, namespace)
    return definition ? definition(pinia) as unknown as Record<string, unknown> : undefined
  }

  // Finds the store and the action a 1.x call means. It throws when 2.x has no such action. A call that kept its
  // name and takes another payload is translated as a moved one is.
  const resolve = (type: string): { store: Record<string, unknown>, action: string, moved?: Pick<MovedStoreCall, 'payload' | 'result'> } => {
    const moved = ownValue(MOVED_STORE_CALLS, type)
    // The action is what follows the last slash. A 1.x namespace can have one of its own, as `druxt/views` has.
    const cut = type.lastIndexOf('/')
    const [namespace, name] = moved?.to || ((cut < 0 ? [type] : [type.slice(0, cut), type.slice(cut + 1)]) as [string, string])
    const store = instance(namespace)
    const action = ownValue(store, name)
    if (store && typeof action === 'function') {
      // Each call that moved is on the list of what 2.x removed, which gives the warning its words.
      if (moved) warnRemoved(type as DruxtRemovedName)
      const payload = ownValue(LEGACY_PAYLOADS, type)
      return { store, action: name, moved: moved || (payload && { payload }) }
    }
    const gone = ownValue(GONE_STORE_CALLS, type)
    throw new Error(`[druxt/compat] $store has no "${type}": ${gone || (store ? `the ${namespace} store has no "${name}" action` : `no store is registered as "${namespace}"`)}.`)
  }

  // The state lists the registered namespaces as its keys, and reads each store's state when asked. A 1.x namespace
  // whose state moved is listed with them, when its 2.x store is registered.
  const stateOf = (namespace: string): unknown => (instance(namespace) as { $state?: unknown } | undefined)?.$state
  const movedState = (namespace: string): MovedStoreState | undefined => {
    const moved = ownValue(MOVED_STORE_STATE, namespace)
    return moved && Object.hasOwn(stores, moved.from) ? moved : undefined
  }
  const movedStates: Record<string, unknown> = {}
  const state = new Proxy({} as Record<string, unknown>, {
    get: (_target, namespace) => {
      if (typeof namespace !== 'string') return undefined
      const moved = movedState(namespace)
      return moved ? movedStates[namespace] ??= moved.state(() => stateOf(moved.from)) : stateOf(namespace)
    },
    has: (_target, namespace) => typeof namespace === 'string' && (Object.hasOwn(stores, namespace) || !!movedState(namespace)),
    ownKeys: () => [...Object.keys(stores), ...Object.keys(MOVED_STORE_STATE).filter((namespace) => !!movedState(namespace))],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  })

  const getters = new Proxy({} as Record<string, unknown>, {
    get: (_target, name) => {
      if (typeof name === 'string') warnCompat(`\`$store.getters["${name}"]\``, DRUXT_REMOVED.storeGetters.replacement)
      return undefined
    },
  })

  return {
    state,
    getters,
    dispatch: async (type, payload) => {
      warnRemoved('storeDispatch')
      const { store, action, moved } = resolve(type)
      const ignored = ignoredHash(type, payload)
      if (ignored) warnRemoved(ignored)
      const result = await (store[action] as (payload?: unknown) => unknown)(moved?.payload ? moved.payload(payload) : payload)
      return moved?.result ? moved.result(result) : result
    },
    commit: (type, payload) => {
      warnRemoved('storeCommit')
      const { store, action, moved } = resolve(type)
      const ignored = ignoredHash(type, payload)
      if (ignored) warnRemoved(ignored)
      const result = (store[action] as (payload?: unknown) => unknown)(moved?.payload ? moved.payload(payload) : payload)
      return moved?.result ? moved.result(result) : result
    },
    store: instance,
  }
}
