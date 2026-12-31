import { abortNavigation, addRouteMiddleware, createError, defineNuxtRouteMiddleware, navigateTo, prerenderRoutes, useNuxtApp, useRouter, useRuntimeConfig } from '#app'
import { loadPayload } from '#imports'
import { useDruxtSettings, useDruxtStaticBuild } from '@druxt/core/settings'
import { REASONS } from '../utils/errors'
import { isExternal } from '../utils/redirects'
import { loadPrerenderManifest, manifestPath } from '../utils/static'
import { druxtRoutePath, useDruxtRouterStore } from '../store'
import type { DruxtStoredRoute } from '../store'

/**
 * Gets the payload key that a prerendered page holds its resolved route under.
 *
 * With the route in the payload, client navigation to the page asks Drupal nothing.
 *
 * The key has the path as the store keys it, without a trailing slash. Nuxt loads one payload for `/about` and
 * `/about/`, so the route in it is under one key for both.
 */
const routeKey = (path: string): string => `druxt:route:${druxtRoutePath(path)}`

/**
 * Creates the 404 that a static build answers for a page it did not generate.
 *
 * It is fatal in the browser, so a client navigation shows the error page. It is not fatal on the server, where Nitro
 * hides a fatal error's message as a server error.
 */
const notFound = () => createError({ statusCode: 404, statusMessage: REASONS[404], message: REASONS[404], fatal: import.meta.client })

// Counts each navigation of an app, and each run of this middleware. A run that a newer navigation overtook sets
// nothing.
const started = new WeakMap<object, number>()

// Vue Router's `NavigationFailureType.duplicated`: a navigation to the page that is on screen already.
const DUPLICATED = 16

/** Counts a navigation or a run, and gives its number. */
const nextTurn = (nuxtApp: object): number => {
  const turn = (started.get(nuxtApp) || 0) + 1
  started.set(nuxtApp, turn)
  return turn
}

// The pages a static build is known to have generated, by store key, for each app: the one the browser opened, and
// each one whose payload gave its route.
const generated = new WeakMap<object, Set<string>>()

/**
 * The `druxt-router` route middleware, which is 1.x's DruxtRouter `middleware` option.
 *
 * It resolves the route, renders the Nuxt error page for a route error, and follows redirects.
 *
 * The route comes from the first of these that holds it:
 *
 * 1. The store.
 * 2. The target page's prerendered payload. A prerender writes each resolved route into its page's payload for that.
 * 3. Drupal.
 *
 * So client navigation on a static build asks Drupal for no route it prerendered, and works with no backend.
 *
 * On a static build, the prerender manifest names two things:
 *
 * - The redirect pages the build wrote, such as the front page's alias. They redirect with no backend, whatever
 *   answer of Drupal's the store has for the path.
 * - The pages the build generated. A page it did not generate, with Drupal out of reach, is a 404 and not a backend
 *   error. That holds for a page whose route the store has from Drupal too, unless the build is hybrid.
 *
 * It is off when `druxt.router.middleware` is `false` in `nuxt.config.ts`, or any other value that is set and falsy,
 * such as `0`.
 *
 * @param to - The route being navigated to.
 *
 * @example @lang js
 * export default defineNuxtConfig({
 *   druxt: {
 *     router: {
 *       middleware: false
 *     }
 *   }
 * })
 */
const druxtRouterMiddleware = defineNuxtRouteMiddleware(async (to) => {
  const nuxtApp = useNuxtApp()
  // Any value that is set and falsy turns it off, as on 1.x: `false`, or the `0` an environment variable gives.
  const enabled = (useDruxtSettings().router as { middleware?: unknown } | undefined)?.middleware
  if (enabled !== undefined && !enabled) return

  const store = useDruxtRouterStore(nuxtApp.$pinia)

  // The visitor can go on to another page while this one waits for its payload, the manifest or Drupal. The active
  // route is then the newer page's. An error of this one is not shown over it, and a redirect is not followed.
  //
  // A page of the site's own can be without this middleware. So the first run in the browser adds a global one, which
  // counts each navigation from then on. A link to the page on screen also ends the navigation that is out, and Vue
  // Router runs no middleware for it.
  if (import.meta.client && !started.has(nuxtApp)) {
    addRouteMiddleware('druxt-router-turn', () => { nextTurn(nuxtApp) }, { global: true })
    useRouter().afterEach((_to, _from, failure) => {
      if (failure?.type === DUPLICATED) nextTurn(nuxtApp)
    })
  }
  const turn = nextTurn(nuxtApp)
  const overtaken = () => started.get(nuxtApp) !== turn

  // Whether the static build generated no page at this path. Drupal out of reach then makes it a 404.
  let unbuilt = false

  // In the browser, a route that the store lacks may be in the target page's prerendered payload, as on a static
  // build. The store keys a route by its pathname alone, so a query string or a trailing slash still names the route
  // it holds.
  //
  // A route in the store can also be Drupal's own answer, such as one that a `DruxtRouter` with a path of its own
  // looked up. On a static build the manifest still decides. The answer adds no page to a build that is not hybrid,
  // and a redirect page is followed on a hybrid one too. An error among those answers takes no page out of the build:
  // the page's payload is read as if the store had nothing.
  const { enabled: staticBuild, hybrid } = useDruxtStaticBuild()
  const key = druxtRoutePath(to.fullPath)
  const stored = store.routes[key]
  const held = stored !== undefined && !(staticBuild && stored.error && !nuxtApp.isHydrating)
  if (import.meta.client && !generated.has(nuxtApp)) generated.set(nuxtApp, new Set())
  const pages = generated.get(nuxtApp)
  if (held && nuxtApp.isHydrating) pages?.add(key)
  if (import.meta.client && (!held || (staticBuild && !pages!.has(key)))) {
    const payload = held ? null : await loadPayload(to.path).catch(() => null) as { data?: Record<string, unknown> } | null
    const route = payload?.data?.[routeKey(to.path)] as DruxtStoredRoute | undefined
    if (route) {
      store.addRoute({ path: to.fullPath, route })
      pages!.add(key)
    }
    if (overtaken()) return
    if (!route && staticBuild) {
      const manifest = await loadPrerenderManifest(useRuntimeConfig().app.baseURL || '/')
      if (overtaken()) return
      const path = manifestPath(to.path)

      // A redirect page that the build wrote, such as the front page's alias, is followed as the build followed it.
      const redirect = manifest?.redirects[path]
      if (redirect) return navigateTo(redirect, { redirectCode: 301, external: isExternal(redirect) })

      unbuilt = !!manifest && !manifest.routes.includes(path)

      // The manifest decides. A page the build did not generate is a 404, with no request to Drupal, which a static
      // site's visitors may not reach at all. With `druxt.static.hybrid`, Drupal is asked instead, for a static site
      // beside a live one.
      if (unbuilt && !hybrid) return abortNavigation(notFound())
    }
  }

  const result = await store.get(to.fullPath)
  if (overtaken()) return

  // A hybrid static build asked Drupal about a page it did not generate, and Drupal is out of reach. The page does not
  // exist here, so the error becomes a 404.
  if (unbuilt && result.error && result.error.statusCode >= 500) result.error = { statusCode: 404, message: REASONS[404]! }

  // A prerender keeps the route in the page's payload, for client navigation on the static build. It is keyed by the
  // path, as a page's payload is. A query string, a hash or a trailing slash does not change the page.
  if (import.meta.prerender && !result.error) nuxtApp.payload.data[routeKey(to.path)] = result.route

  if (result.error) {
    const { statusCode, message, details } = result.error

    // The text goes in `message`, never in `statusMessage`. h3 warns on a long `statusMessage` and will sanitize it.
    // Text that names the backend stays out of a production response.
    return abortNavigation(createError({
      statusCode,
      statusMessage: REASONS[statusCode] || 'Error',
      message: message || REASONS[statusCode] || 'Error',
      data: import.meta.dev && details ? { details } : undefined,
      // The error is fatal in the browser, so a client navigation shows the error page. Otherwise Nuxt cancels the
      // navigation silently. It is not fatal on the server, where Nitro hides a fatal error's message behind
      // "Server Error".
      fatal: import.meta.client,
    }))
  }

  if (result.redirect) {
    const { to, status } = result.redirect
    const external = isExternal(to)

    // A prerender writes the source as a meta refresh, so the target must be written too. Only a path of this site is
    // added. An external target is not ours to write.
    if (import.meta.prerender && !external) prerenderRoutes(to)

    // Nuxt refuses a navigation to another host unless it is marked external.
    return navigateTo(to, { redirectCode: status, external })
  }
})

export default druxtRouterMiddleware
