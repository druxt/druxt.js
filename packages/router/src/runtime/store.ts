import { defineStore } from 'pinia'
import { failureSummary } from '@druxt/client'
import { buildRouteError } from './utils/errors'
import type { RouteRequestError } from './utils/errors'
import { storedRoute } from './router'
import type { DruxtRouter, DruxtRouterRedirectTarget, DruxtRouterRoute, DruxtRouterRouteError } from './router'
import { isMapKey, ownValue, trimEndSlashes } from '@druxt/core/routes'

/** A stored route. It is a resolved route, or only the error that a failed lookup left. */
export type DruxtStoredRoute = Partial<DruxtRouterRoute>

/** The druxtRouter store's state. 1.x's deprecated `entities` is not ported. */
export interface DruxtRouterState {
  /** The active redirect, or undefined. */
  redirect?: string

  /** The active route. */
  route: DruxtStoredRoute

  /** The routes cache, by pathname. A path's query and hash are left off. */
  routes: Record<string, DruxtStoredRoute>
}

/**
 * Gets the key that the routes cache holds a path under.
 *
 * The key is the pathname, without the query, the hash or a trailing slash. Drupal resolves a path alone, so
 * `/about?page=2`, `/about/` and `/about` are one route, one entry and one request. The root stays `/`.
 *
 * @param path - A path, such as a Vue route's `fullPath`.
 * @returns The cache key.
 *
 * @example @lang js
 * druxtRoutePath('/about?page=2#top') // '/about'
 */
export const druxtRoutePath = (path: string): string => trimEndSlashes(path.split(/[?#]/, 1)[0]!) || '/'

// Each store's generation. A flush moves it on, so a route whose fetch started before the flush is not stored. It is
// kept per store, and so per request.
const generations = new WeakMap<object, number>()
const generation = (store: object): number => generations.get(store) || 0

// Each store's count of `get()` calls. Only the latest call sets the active route and redirect.
const getCalls = new WeakMap<object, number>()

// The key of the path each store's active route was last set for.
const activeKeys = new WeakMap<object, string>()

// The lookups in flight, by pathname. Readers of one path share a request. They are kept per store, and so per
// request.
const inflight = new WeakMap<object, Map<string, Promise<DruxtStoredRoute>>>()
const lookups = (store: object): Map<string, Promise<DruxtStoredRoute>> => {
  if (!inflight.has(store)) inflight.set(store, new Map())
  return inflight.get(store)!
}

/**
 * The druxtRouter Pinia store, ported from 1.x's Vuex module.
 *
 * The deprecated `addEntity`, `getEntity` and `getResources` are not ported.
 *
 * @example @lang js
 * import { useDruxtRouterStore } from '@druxt/router/runtime'
 *
 * const store = useDruxtRouterStore()
 */
export const useDruxtRouterStore = defineStore('druxtRouter', {
  state: (): DruxtRouterState => ({
    redirect: undefined,
    route: {},
    routes: {},
  }),

  actions: {
    /**
     * Sets the active redirect.
     *
     * @param redirect - The redirect path, if any.
     *
     * @example @lang js
     * useDruxtRouterStore().setRedirect(redirect)
     */
    setRedirect(redirect?: string): void {
      this.redirect = redirect
    },

    /**
     * Adds a route to the routes cache.
     *
     * The cache holds pathnames only. Decoupled Router's JSON:API links, and a canonical URL on the backend, are
     * dropped.
     *
     * A path with no leading slash can be any text. The state can keep no route under `__proto__`, `hasOwnProperty`
     * or a key Vue keeps for itself, such as `__v_raw`, so a route with such a path is not stored.
     *
     * @param payload - The route path and the route object.
     * @param payload.path - The route path.
     * @param payload.route - The route object.
     *
     * @example @lang js
     * useDruxtRouterStore().addRoute({ path, route })
     */
    addRoute({ path, route }: { path?: string, route?: DruxtStoredRoute }): void {
      if (typeof path !== 'string' || typeof route === 'undefined') return
      // The state can keep no route under some keys, such as `__proto__`. Such a route is not stored.
      const key = druxtRoutePath(path)
      if (isMapKey(key)) this.routes[key] = storedRoute(route)
    },

    /**
     * Removes routes from the routes cache.
     *
     * @param payload - The `path` to remove, or every route when omitted.
     *
     * @example @lang js
     * useDruxtRouterStore().flushRoutes({ path: '/about' })
     */
    flushRoutes({ path }: { path?: string } = {}): void {
      generations.set(this, generation(this) + 1)
      // A read after a flush makes a request of its own.
      lookups(this).clear()
      if (path) delete this.routes[druxtRoutePath(path)]
      else this.routes = {}
    },

    /**
     * Sets the active route by path, or from a route object.
     *
     * @param payload - The route path, or an object with the `path` and its `route`.
     * @param payload.path - The route path.
     * @param payload.route - The route object, for a route the cache does not hold.
     *
     * @example @lang js
     * useDruxtRouterStore().setRoute('/')
     *
     * @example @lang js
     * // A route the cache does not hold, such as one fetched before a flush.
     * useDruxtRouterStore().setRoute({ path, route })
     */
    setRoute(payload?: string | { path?: string, route?: DruxtStoredRoute }): void {
      // A path on its own names a route the cache must already hold.
      const { path, route } = typeof payload === 'string'
        ? { path: payload, route: ownValue(this.routes, druxtRoutePath(payload)) }
        : (payload || {})
      if (typeof path !== 'string' || typeof route === 'undefined') return
      activeKeys.set(this, druxtRoutePath(path))
      this.route = route
    },

    /**
     * Gets a path's route and redirect, and sets them as the active route and redirect.
     *
     * When the route has an error with a status code, such as a 403 or a 404, it sets neither the active route nor
     * the redirect. Neither does a call that a later one overtook, nor one that ends after `setRoute()` made another
     * path's route the active one: each call still returns its own route.
     *
     * @param path - The router path.
     * @returns `{ redirect, route }`, or `{ error, route }` for a route with such an error.
     *
     * @example @lang js
     * const { redirect, route } = await useDruxtRouterStore().get('/')
     *
     * @example @lang js
     * // A missing path returns the error, for the caller to render.
     * const { error } = await useDruxtRouterStore().get('/missing')
     * if (error) throw createError({ statusCode: error.statusCode, message: error.message })
     */
    async get(path: string): Promise<{ error?: DruxtRouterRouteError, redirect?: DruxtRouterRedirectTarget, route: DruxtStoredRoute }> {
      const call = (getCalls.get(this) || 0) + 1
      getCalls.set(this, call)
      const active = activeKeys.get(this)
      const route = await this.getRoute(path)

      if (route.error && typeof route.error.statusCode !== 'undefined') {
        return { error: route.error, route }
      }

      const redirect = this.$druxtRouter().getRedirect(path, route)
      // A call that another started after answers last. The active route stays the later call's. A page can also set
      // its route itself, as a `DruxtRouter` on a page of the site's own does. A new path is then a newer page's.
      const now = activeKeys.get(this)
      const moved = now !== active && now !== druxtRoutePath(path)
      if (getCalls.get(this) === call && !moved) {
        this.setRoute({ path, route })
        this.setRedirect(redirect?.to)
      }
      return { redirect, route }
    },

    /**
     * Gets a route from Decoupled Router, and caches it in the store by pathname.
     *
     * A query or a hash on the path is left off, because Drupal resolves the path alone. Readers of one path share the
     * request while its lookup is in flight.
     *
     * A failed lookup gives a route with only an `error`. It is cached only when the backend answered with a 4xx, so
     * a transient failure is tried again.
     *
     * A 404 that did not come from Decoupled Router, as a Drupal without the module answers, also logs a warning to
     * check that the module is installed.
     *
     * @param path - The route path.
     * @returns The route.
     *
     * @example @lang js
     * const route = await useDruxtRouterStore().getRoute('/')
     */
    getRoute(path: string): Promise<DruxtStoredRoute> {
      const key = druxtRoutePath(path)
      // A path with no leading slash can be named after a member every object inherits, such as `constructor`. The
      // cache answers for a route it holds as its own, and Drupal is asked for any other.
      const held = ownValue(this.routes, key)
      if (typeof held !== 'undefined') return Promise.resolve(held)

      const requests = lookups(this)
      const shared = requests.get(key)
      if (shared) return shared

      const since = generation(this)
      const lookup = (async (): Promise<DruxtStoredRoute> => {
        let route: DruxtStoredRoute
        try {
          route = await this.$druxtRouter().getRoute(key)
        } catch (caught) {
          const { error, answered, hint } = buildRouteError(caught as RouteRequestError, !!import.meta.dev)

          // The failure's URL names the backend. So a production server logs it and does not serve it. The browser
          // logs nothing.
          if (!answered && !import.meta.dev && import.meta.server) this.$druxtRouter().druxt?.log?.warn(failureSummary(caught))
          // A Drupal without Decoupled Router answers every lookup with a 404. The route error's message does not say
          // why, so the router's hint is logged. It names no backend, and is logged wherever the lookup ran.
          if (hint) this.$druxtRouter().druxt?.log?.warn(hint)
          route = { error }

          // Only a 4xx from the backend is stored, so a transient failure is tried again.
          if (!answered) return route
        }

        if (since === generation(this)) this.addRoute({ path: key, route })
        return route
      })().finally(() => {
        if (requests.get(key) === lookup) requests.delete(key)
      })

      requests.set(key, lookup)
      return lookup
    },
  },
})

declare module 'pinia' {
  export interface PiniaCustomProperties {
    $druxtRouter: () => DruxtRouter
  }
}
