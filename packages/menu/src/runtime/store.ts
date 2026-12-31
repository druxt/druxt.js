import { shallowRef, toRaw, watch } from 'vue'
import type { Ref, ShallowRef } from 'vue'
import { defineStore } from 'pinia'
import type { DruxtClient, JsonApiResource } from '@druxt/client'
import { isMapKey, ownValue } from '@druxt/core/routes'
import { forgetProbes, forgetSource, menuKey, menuRefused, readMenu, resolveSource, runtime } from './fetch'
import type { DruxtMenuLink, DruxtMenuQuerySettings, DruxtMenuSource, DruxtMenuSourceName } from './types'

/** The `druxtMenu` store's state. */
export interface DruxtMenuState {
  /** Each menu's links, flat, as the parsers give them. They are keyed by language prefix, then by `menuKey()`. */
  links: Record<string, Record<string, DruxtMenuLink[]>>
}

/**
 * What `get()` takes: the menu to read.
 *
 * @example @lang ts
 * const context: GetMenuContext = { name: 'main', prefix: 'es', query: { requiredOnly: true } }
 */
export interface GetMenuContext {
  /** The menu's machine name, such as `main`. */
  name: string
  /** The URL language's prefix, such as `es`. It is empty for the default language. */
  prefix?: string
  /** What the two JSON:API sources request. */
  query?: DruxtMenuQuerySettings
  /** `druxt.menu.source`, when the read's settings name one. Otherwise the plugin's setting applies. */
  source?: DruxtMenuSource
}

/**
 * What `flush()` takes: the prefix to empty. An empty context empties every prefix.
 *
 * @example @lang ts
 * useDruxtMenuStore().flush({ prefix: 'es' })
 */
export interface FlushMenuContext {
  prefix?: string
}

/**
 * What the menu plugin gives the store: the source setting, and the source `auto` resolved to.
 *
 * The resolved source is state that the payload carries.
 */
export interface DruxtMenuService {
  /** `druxt.menu.source`. */
  setting: DruxtMenuSource
  /** The source `auto` resolved to. It is undefined until the first read, and null when no source is readable. */
  source: Ref<DruxtMenuSourceName | null | undefined>
  /**
   * The tree helpers, for a module that reads a menu's tree or trail when this one is installed.
   *
   * Such a module takes them from here, not from an import of `@druxt/menu/tree`, so it runs with the menu package
   * not installed.
   */
  tree: DruxtMenuTreeHelpers
}

/** The tree helpers `$druxtMenu` carries. */
export interface DruxtMenuTreeHelpers {
  buildTree: typeof import('./tree').buildTree
  markTrail: typeof import('./tree').markTrail
  siblingsOf: typeof import('./tree').siblingsOf
  trailLinks: typeof import('./tree').trailLinks
}

// What a read in flight gives when the source was reset during it. Each caller then finds the source again.
const SOURCE_RESET = Symbol('druxt.menuSourceReset')

// A read in flight. A flush of its prefix, or a reset of the source, marks it stale, so it reads again before it stores
// anything.
interface Request { prefix: string, stale: boolean, promise: Promise<DruxtMenuLink[] | undefined | typeof SOURCE_RESET> }

// The reads in flight are kept per store, and so per request. They are kept out of the state, so they never reach
// the payload.
const inFlight = new WeakMap<object, Map<string, Request>>()
const requests = (store: object): Map<string, Request> => {
  if (!inFlight.has(store)) inFlight.set(store, new Map())
  return inFlight.get(store)!
}

// The stored lists of the menus Drupal refused. The page renders such a menu empty, and the next read asks again.
const refused = new WeakSet<object>()

// The stored lists this app read itself. Any other list came with the page.
const readLists = new WeakSet<object>()

/**
 * Whether a stored list is one this app read, and not one that came with the page.
 *
 * @param links - The list, as the store has it.
 */
export const menuReadHere = (links: DruxtMenuLink[]): boolean => readLists.has(toRaw(links))

// The last flush of each store, for a menu on the page that has no key to see its links go by.
const flushes = new WeakMap<object, ShallowRef<FlushMenuContext>>()

/**
 * The last flush of a menu store, as a ref that changes with each one.
 *
 * @param store - The menu store.
 */
export const menuFlush = (store: object): ShallowRef<FlushMenuContext> => {
  if (!flushes.has(store)) flushes.set(store, shallowRef({}))
  return flushes.get(store)!
}

// A detection in flight. A flush of its prefix, or a reset of the source, marks it stale, so it detects again.
interface Detection { prefix: string, stale: boolean }

// The detections in flight, and the client's cache generation the source was found under, per store.
const sources = new WeakMap<object, { detections: Set<Detection>, generation: number }>()
const sourceOf = (store: object): { detections: Set<Detection>, generation: number } => {
  if (!sources.has(store)) sources.set(store, { detections: new Set(), generation: 0 })
  return sources.get(store)!
}

// Merges a stored resource with the fields another menu's read fetched for the same link. Neither is changed.
const mergeResources = (stored: JsonApiResource, fetched: JsonApiResource): JsonApiResource => ({
  ...stored,
  ...fetched,
  attributes: { ...stored.attributes, ...fetched.attributes },
  relationships: { ...stored.relationships, ...fetched.relationships },
})

/**
 * Stores a menu's links.
 *
 * Another menu of the prefix may hold the same link, read with other fields. That link then gets the fields of both,
 * in both menus.
 *
 * Links are replaced, never changed in place, because a read may share them with the server cache.
 *
 * A language prefix can be any path segment. The state can keep no menus under `__proto__`, `hasOwnProperty` or a
 * key Vue keeps for itself, such as `__v_raw`, so the links of such a prefix are returned and not stored.
 *
 * @param state - The store's state.
 * @param prefix - The language prefix.
 * @param key - The menu's key, from `menuKey()`.
 * @param links - The links, as `readMenu()` gave them.
 * @returns The stored links.
 */
const storeLinks = (state: DruxtMenuState, prefix: string, key: string, links: DruxtMenuLink[]): DruxtMenuLink[] => {
  // The prefix's menus are the state's own. Every object inherits a member for a prefix such as `constructor`.
  const menus = ownValue(state.links, prefix) || (isMapKey(prefix) ? (state.links[prefix] = {}) : {})

  const resources = new Map<string, JsonApiResource>()
  for (const menu of Object.values(menus)) {
    for (const link of menu) if (link.entity) resources.set(link.id, link.entity)
  }

  const merged = links.map((link) => {
    const other = link.entity && resources.get(link.id)
    return other ? { ...link, entity: mergeResources(other, link.entity!) } : link
  })

  for (const [otherKey, menu] of Object.entries(menus)) {
    if (otherKey === key) continue
    // The list is updated in place, because a list the store already returned is the one its caller reads. The
    // list is the store's own.
    menu.forEach((link, index) => {
      const fresh = link.entity && merged.find((item) => item.id === link.id && item.entity)
      if (fresh) menu[index] = { ...link, entity: mergeResources(link.entity!, fresh.entity!) }
    })
  }

  menus[key] = merged
  return menus[key]
}

/**
 * The `druxtMenu` Pinia store. It is a port of 1.x's Vuex module.
 *
 * It holds each menu's links by language prefix and key. Reads in flight are shared. A flush during a read makes it
 * read again before anything is stored.
 *
 * @example @lang ts
 * import { useDruxtMenuStore } from '@druxt/menu/runtime'
 *
 * const links = await useDruxtMenuStore().get({ name: 'main', prefix: 'es' })
 */
export const useDruxtMenuStore = defineStore('druxtMenu', {
  state: (): DruxtMenuState => ({
    links: {},
  }),

  actions: {
    /**
     * Gets a menu's links.
     *
     * They come from the store when it holds them, and are read from Drupal when it does not.
     *
     * Reads that ask at once share one request. A flush of the menu's prefix during the read makes it read again,
     * past the client's caches. It reads up to three times, so a flushed menu is never stored or returned.
     *
     * A flush, a reset of the source or a cache clear while `auto` asks Drupal makes it ask again in the same way. So
     * does a reset of the source during the read, and the menu is then read from the source found next.
     *
     * A menu Drupal refuses, with a 403 or a 404, is empty, and the next call asks for it again.
     *
     * @param context - The menu, its language prefix and query, and the source setting when the read names one.
     * @param client - The client to read with. It is the app's by default. A menu read with another one is not stored.
     * @returns The links, flat. Undefined when a flush landed during every attempt. Empty when a source failed to
     *   answer the detection.
     * @throws When the context has no `name`.
     *
     * @example @lang ts
     * const links = await useDruxtMenuStore().get({ name: 'main', prefix: 'es' })
     */
    async get(context: GetMenuContext, client?: DruxtClient): Promise<DruxtMenuLink[] | undefined> {
      const { name, prefix = '', query = {} } = context
      if (!name) throw new TypeError('get() needs a menu name')
      const druxt = client || this.$druxt
      const service = this.$druxtMenu as DruxtMenuService | undefined
      const setting = context.source ?? service?.setting ?? 'auto'

      // The store keeps the menus of the app's own client. Another client can read another backend, or read as another
      // visitor, so its menus are neither taken from the store nor put in it.
      if (this.$druxt && toRaw(druxt) !== toRaw(this.$druxt)) {
        // The app's source is the same for a client of the same backend.
        const known = setting === 'auto' && druxt.indexKey === this.$druxt.indexKey ? service?.source.value : undefined
        let source: DruxtMenuSourceName | undefined
        try {
          source = known || await resolveSource(druxt, setting, prefix, name)
        } catch {
          // A source failed to answer, so the menu is empty this time, as it is below.
          return []
        }
        return readMenu(druxt, { name, source, prefix, query, fresh: false })
      }

      // `auto` asks Drupal once. The answer goes to the browser in the state.
      const resolved = sourceOf(this)
      const generation = () => druxt.cacheGeneration || 0
      // Whether a detection or a read was overtaken. The read then goes past the client's caches, as after a flush.
      let overtaken = false
      // A round finds the source, then reads the links. A reset of the source during the read brings another round.
      for (let round = 0; round < 3; round += 1) {
        let source: DruxtMenuSourceName | undefined
        for (let attempt = 0; ; attempt += 1) {
          // The source found before a cache clear is forgotten, here and in the process hold.
          if (setting === 'auto' && resolved.generation !== generation()) this.resetSource()
          if (setting === 'auto' && service && service.source.value !== undefined) {
            source = service.source.value ?? undefined
            break
          }
          // Each attempt was overtaken, as for a read.
          if (attempt === 3) return undefined

          const detection: Detection = { prefix, stale: false }
          const asked = generation()
          const current = () => !detection.stale && asked === generation()
          resolved.detections.add(detection)
          try {
            source = await resolveSource(druxt, setting, prefix, name)
          } catch {
            // A source failed to answer, which development reported as DRUXT_E09002. Detection never throws at render.
            // The menu is empty this time, nothing is held or stored, and the next read detects again.
            if (current()) return []
          } finally {
            resolved.detections.delete(detection)
          }
          if (current()) {
            if (setting === 'auto' && service) service.source.value = source ?? null
            // A browser's client has no cache, and lets go of what an overtaken detection read. So what this one read
            // is the menu as it is now, and the read takes it. On a server the client's cache can hold an older one.
            if (!runtime.isServer()) overtaken = false
            break
          }
          overtaken = true
        }

        const key = menuKey(name, source, query)
        const stored = ownValue(ownValue(this.links, prefix), key)
        if (stored && !refused.has(toRaw(stored))) return stored

        const pending = requests(this)
        const requestKey = JSON.stringify([prefix, key])
        if (!pending.has(requestKey)) {
          const past = overtaken
          // The request is registered before it starts, so a flush during the first attempt still reaches it.
          const request: Request = { prefix, stale: false, promise: Promise.resolve(undefined) }
          pending.set(requestKey, request)
          request.promise = (async () => {
            for (let attempt = 0; attempt < 3; attempt += 1) {
              request.stale = false
              // After a flush, the read goes past the one the client may still hold, which predates the flush.
              const links = await readMenu(druxt, { name, source, prefix, query, fresh: past || attempt > 0 })
              if (!request.stale) {
                const kept = storeLinks(this, prefix, key, links)
                readLists.add(toRaw(kept))
                if (menuRefused(links)) refused.add(toRaw(kept))
                return kept
              }
              // A sign-in or a sign-out resets the source too. The next visitor's can be another one.
              if (setting === 'auto' && service && service.source.value !== (source ?? null)) return SOURCE_RESET
            }
            return undefined
          })()
          // Once settled, the request is removed, so the next call tries a failed read again.
          const clear = () => { if (pending.get(requestKey) === request) pending.delete(requestKey) }
          request.promise.then(clear, clear)
        }
        const links = await pending.get(requestKey)!.promise
        if (links !== SOURCE_RESET) return links
        overtaken = true
      }
      return undefined
    },

    /**
     * The key a menu read is stored under within its prefix, once its source is known.
     *
     * The source is the one the read or the site names, or the one `auto` resolved to.
     *
     * @param context - The menu, its query, and the source setting when the read names one.
     * @returns The key, from `menuKey()`. Undefined while `auto` has not resolved, as after a failed detection.
     */
    keyFor(context: GetMenuContext): string | undefined {
      const service = this.$druxtMenu as DruxtMenuService | undefined
      const setting = context.source ?? service?.setting ?? 'auto'
      if (setting !== 'auto') return menuKey(context.name, setting, context.query || {})
      const resolved = service?.source.value
      return resolved === undefined ? undefined : menuKey(context.name, resolved ?? undefined, context.query || {})
    },

    /**
     * Forgets the source `auto` resolved to, so the next read detects again.
     *
     * It is forgotten in the state and in the process hold. A detection in flight asks again, and a read of a menu's
     * links in flight is made again from the source found next. The browser calls this at a login or a logout, because
     * a signed-in visitor may read another source than an anonymous visitor.
     */
    resetSource(): void {
      const service = this.$druxtMenu as DruxtMenuService | undefined
      if (service) service.source.value = undefined
      const resolved = sourceOf(this)
      for (const detection of resolved.detections) detection.stale = true
      for (const request of requests(this).values()) request.stale = true
      resolved.generation = this.$druxt?.cacheGeneration || 0
      if (this.$druxt) forgetSource(this.$druxt)
    },

    /**
     * Empties the menus of a prefix, or of every prefix.
     *
     * A read in flight for a flushed prefix reads again. The source `auto` found is kept, and what it read to find it
     * is not.
     *
     * @param context - The prefix to empty. Every prefix when it names none.
     *
     * @example <caption>Every menu, as a login does</caption> @lang ts
     * useDruxtMenuStore().flush()
     */
    flush(context: FlushMenuContext = {}): void {
      const { prefix } = context
      for (const request of requests(this).values()) {
        if (prefix === undefined || request.prefix === prefix) request.stale = true
      }
      for (const detection of sourceOf(this).detections) {
        if (prefix === undefined || detection.prefix === prefix) detection.stale = true
      }
      if (this.$druxt) forgetProbes(this.$druxt, prefix)
      if (prefix === undefined) this.links = {}
      // A prefix the state keeps no menus under has none to empty.
      else if (isMapKey(prefix)) this.links[prefix] = {}
      // Set after the links are gone, so a menu that reads again on a flush does not read the old ones.
      menuFlush(this).value = { ...context }
    },
  },
})

/**
 * Flushes the menus when the visitor signs in or out in the browser.
 *
 * - The flush means a menu read for one visitor never shows to the next.
 * - The resolved source is forgotten too, so the next read detects again.
 * - The watcher is synchronous, so a read straight after the change never sees the earlier visitor's menu.
 * - On the server it does nothing. A render keeps its menus, because it reads them for one visitor only.
 *
 * @param store - The menu store.
 * @param loggedIn - Reads whether the visitor is signed in, reactively.
 * @returns The function that stops the watcher.
 *
 * @example @lang ts
 * watchDruxtMenuLogin(useDruxtMenuStore(), () => !!useNuxtApp().$druxt.auth?.loggedIn)
 */
export const watchDruxtMenuLogin = (store: { flush: (context?: FlushMenuContext) => void, resetSource?: () => void }, loggedIn: () => boolean): () => void => {
  if (runtime.isServer()) return () => {}
  return watch(loggedIn, (now, before) => {
    if (now === before) return
    store.flush()
    store.resetSource?.()
  }, { flush: 'sync' })
}

declare module 'pinia' {
  export interface PiniaCustomProperties {
    /** The menu plugin's setting and resolved source, for the menu store. */
    $druxtMenu?: DruxtMenuService
  }
}
