import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import type { JsonApiLinks, JsonApiResource } from '@druxt/client'
import { prefixPath } from '@druxt/client'
import { matchesResultsKey, resultsKey } from './resultsKey'
import type { DruxtViewQuery } from './query'
import type { DruxtViewResults } from './types'

/** The druxtViews store's state. */
export interface DruxtViewsState {
  /** The results cache, by `resultsKey()`. */
  results: Record<string, DruxtViewResults>
}

/** A store's last flush. Each flush is a new object. */
export interface DruxtViewsFlush {
  /** What the flush emptied. A flush of everything has none. */
  context?: FlushResultsContext
}

const flushes = new WeakMap<object, ShallowRef<DruxtViewsFlush>>()

/**
 * Gets a views store's flushes, as a ref a component can watch.
 *
 * It is kept beside the store and not in its state, so it is not sent in a page's payload.
 *
 * It holds the last flush alone. A component that watches it with `flush: 'sync'` hears each one, where another
 * watcher would miss the first of two in one tick.
 *
 * @param store - The views store.
 * @returns The last flush.
 */
export const viewsFlush = (store: object): ShallowRef<DruxtViewsFlush> => {
  let flush = flushes.get(store)
  if (!flush) {
    flush = shallowRef<DruxtViewsFlush>({})
    flushes.set(store, flush)
  }
  return flush
}

/**
 * Asks `getResults()` to reject when its request fails.
 *
 * It is a symbol, so no caller's option can name it. DruxtView sets it, to tell a refusal from any other failure.
 * Every other caller gets what 1.x's action answered: the results the store has, or nothing.
 */
export const REJECTS = Symbol('druxt.views.rejects')

// The results Drupal gave this browser or this server render, apart from the ones a page's payload carried.
const answers = new WeakSet<object>()

/**
 * Whether results were read from Drupal here, and not sent in the page.
 *
 * @param results - The results, raw.
 * @returns `true` for results that `getResults()` read.
 */
export const readHere = (results: object): boolean => answers.has(results)

/** What `getResults()` takes: the results to read. */
export interface GetResultsContext {
  viewId: string
  displayId: string
  query?: DruxtViewQuery
  /** The JSON:API language prefix, empty for the default language. */
  prefix?: string
  /** Reads past a stored entry, and replaces it. */
  bypassCache?: boolean
  /** Set by DruxtView alone: the read rejects when its request fails. */
  [REJECTS]?: boolean
}

/** What `flushResults()` takes: the results to empty. An empty context empties everything. */
export interface FlushResultsContext {
  viewId?: string
  displayId?: string
  prefix?: string
}

/** The `jsonapi_views` document, before the store reshapes it. */
interface ViewsDocument {
  data?: JsonApiResource[]
  included?: JsonApiResource[]
  meta?: { count?: number }
  links?: JsonApiLinks
}

// The results requests in flight, per store. Reads of the same results that overlap share one.
const reading = new WeakMap<object, Map<string, Promise<DruxtViewResults | undefined>>>()

// A counter for each store. A flush moves it on, so results fetched before the flush are not stored. It is kept per
// store, and so per request.
const generations = new WeakMap<object, number>()
const generation = (store: object): number => generations.get(store) || 0

// The reads that have started, numbered per store, and the number of the read whose results each key has.
const orders = new WeakMap<object, { last: number, stored: Map<string, number> }>()
const order = (store: object): { last: number, stored: Map<string, number> } => {
  let held = orders.get(store)
  if (!held) {
    held = { last: 0, stored: new Map() }
    orders.set(store, held)
  }
  return held
}

/**
 * The `druxtViews` Pinia store. It is a port of 1.x's Vuex module.
 *
 * @example @lang js
 * import { useDruxtViewsStore } from '@druxt/views/runtime'
 *
 * const { resources } = await useDruxtViewsStore().getResults({ viewId: 'frontpage', displayId: 'page_1' })
 */
export const useDruxtViewsStore = defineStore('druxtViews', {
  state: (): DruxtViewsState => ({
    results: {},
  }),

  actions: {
    /**
     * Empties the results the context names.
     *
     * A context with no `viewId` empties everything. With one, each argument given narrows the flush on its own, so a
     * view and a prefix empty that language of every display of the view.
     *
     * @param context - The view, display and language prefix to empty.
     *
     * @example @lang js
     * // Every view's results.
     * useDruxtViewsStore().flushResults()
     *
     * // One display's results.
     * useDruxtViewsStore().flushResults({ viewId: 'promoted_items', displayId: 'block_1' })
     *
     * // One language of a view.
     * useDruxtViewsStore().flushResults({ viewId: 'promoted_items', prefix: 'es' })
     */
    flushResults(context: FlushResultsContext = {}): void {
      generations.set(this, generation(this) + 1)

      const flush = viewsFlush(this)
      if (!context.viewId) {
        this.results = {}
        flush.value = {}
        return
      }

      for (const key of Object.keys(this.results)) {
        if (matchesResultsKey(key, context)) delete this.results[key]
      }
      // Set after the results are gone, so a view that reads again on a flush does not read the old copy.
      flush.value = { context }
    },

    /**
     * Gets a view's results.
     *
     * They come from the store when it holds them, and from Drupal when it does not.
     *
     * A request that fails does not reject, as on 1.x. The answer is then the results the store has, as after a read
     * past them with `bypassCache`, or undefined.
     *
     * @param context - The view, display, query and language prefix.
     * @returns The results, or undefined when Drupal's answer has no `data` or its request failed.
     * @throws When `viewId` or `displayId` is empty.
     *
     * @example @lang js
     * const { resources, count } = await useDruxtViewsStore().getResults({
     *   viewId: 'promoted_items',
     *   displayId: 'block_1',
     *   bypassCache: true,
     * })
     */
    async getResults(context: GetResultsContext): Promise<DruxtViewResults | undefined> {
      const { viewId, displayId, query, prefix = '', bypassCache = false } = context
      if (!viewId) throw new TypeError('getResults() needs a view id')
      if (!displayId) throw new TypeError('getResults() needs a display id')

      const key = resultsKey(viewId, displayId, prefix, query)
      const stored = this.results[key]
      if (stored && !bypassCache) return stored

      const since = generation(this)
      // A view's filter and its page can change in one step, and each change reads. Reads that overlap share the
      // one request. A bypass, and a read after a flush, are requests of their own.
      const requests = reading.get(this) || reading.set(this, new Map()).get(this)!
      const requestKey = JSON.stringify([key, bypassCache, since])
      let request = requests.get(requestKey)
      if (!request) {
        const started = this.readResults(context, key, since).finally(() => {
          if (requests.get(requestKey) === started) requests.delete(requestKey)
        })
        requests.set(requestKey, started)
        request = started
      }
      // 1.x answered a failed request with the results it had stored, or `false`. Each caller of a shared request
      // gets its own answer.
      return context[REJECTS] ? request : request.catch(() => this.results[key])
    },

    /**
     * Reads a view's results from Drupal, and stores them unless a flush or a newer read overtook this one.
     *
     * @param context - The results to read.
     * @param key - The key the results are stored under.
     * @param since - The store's generation when the read began.
     */
    async readResults(context: GetResultsContext, key: string, since: number): Promise<DruxtViewResults | undefined> {
      const { viewId, displayId, query, prefix = '', bypassCache = false } = context
      const reads = order(this)
      const number = ++reads.last
      const endpoint = (this.$druxt.options?.endpoint as string | undefined) || '/jsonapi'
      // The prefix a language is served at, which a site can set apart from its langcode.
      const href = `${prefixPath(this.$druxt.urlPrefix(prefix))}${endpoint}/views/${viewId}/${displayId}`
      // A bypass is passed on to the client, so the server cache does not answer with a stale copy.
      const options = bypassCache ? { bypassCache: true } : undefined
      const { data } = await this.$druxt.get<ViewsDocument>(this.$druxt.buildQueryUrl(href, query), options)
      if (!data?.data) return undefined

      const results: DruxtViewResults = {
        resources: data.data,
        included: data.included,
        count: data.meta?.count,
        links: data.links,
      }
      answers.add(results)

      // A read that started later has answered already, as one past the store does, or one after a flush. Its results
      // are the newer ones, so they stay, and this read answers with them. A later read that failed stored nothing,
      // and stops nothing.
      const stored = this.results[key]
      if (stored && number < (reads.stored.get(key) || 0)) return stored
      // A response that arrives after a flush is returned but not stored, because it may be stale.
      if (since !== generation(this)) return results
      reads.stored.set(key, number)
      this.results[key] = results
      return results
    },
  },
})
