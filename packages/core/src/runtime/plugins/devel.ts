import { toRaw, watch } from 'vue'
import { createDruxtDevtools, defineDruxtDevtoolsElement, watchDruxtDevtoolsSummary } from '@druxt/devtools'
import type { DruxtDevtoolsAction as ToolsAction, DruxtDevtoolsBlock as ToolsBlock, DruxtDevtoolsChannel, DruxtDevtoolsNote as ToolsNote, DruxtDevtoolsRequest } from '@druxt/devtools'
import type { UserInfo } from '@druxt/client'
import { defineNuxtPlugin, useRuntimeConfig, useState } from '#app'
import { DRUXT_API_BASE, trimEndSlashes } from '@druxt/core/routes'
import anchors, { site as siteAnchors } from '#build/druxt/anchors.mjs'
import { nuxtDevtools, vueDevtools } from '#build/druxt/devtools.mjs'
import { useDruxtDevtools } from '../devel/api'
import { connectionBlocks } from '../devel/utils/connection'
import { refreshDevtoolsSections, setDevtoolsOrigin } from '../devel/utils/sections'
import { anchorsSettings, moduleInstances, settingsWithTiers } from '../devel/utils/devtools'
import { installDruxtDevtools } from '../devel/utils/channel'
import { captureRequests, createPageGuard, recordRequest, requestKind, requestPath, setRequestRecorder } from '../devel/utils/requests'
import { DRUXT_DEVTOOLS_REQUESTS_KEY } from './devel-requests'
import { DRUXT_E_AUTH_SCOPE, watchScopeRefusals } from '../devel/utils/scope'
import type { DruxtDevtoolsAction, DruxtDevtoolsBlock, DruxtDevtoolsNote } from '../devel/types'
import { settingsOnly } from '../utils/drupal-settings'
import { useDruxtSettings, useDruxtSettingsTiers } from '../settings'

// Core has its own copies of the tools' types, for its public API. They must match `@druxt/devtools`' in both
// directions. A change to one that the other does not make fails the typecheck here.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
const typesMatch: [Same<DruxtDevtoolsBlock, ToolsBlock>, Same<DruxtDevtoolsAction, ToolsAction>, Same<DruxtDevtoolsNote, ToolsNote>] = [true, true, true]
void typesMatch

// Vue Router's `NavigationFailureType.cancelled`: a newer navigation replaced this one. It is written here, as a site
// with no pages may have no Vue Router to import it from.
const NAVIGATION_CANCELLED = 8

/** What the Nuxt DevTools tab's frame reads from the app, as `nuxtApp.$druxtDevtools`. */
export interface DruxtDevtoolsHost {
  /** The channel the tab connects its element to. */
  channel: DruxtDevtoolsChannel
  /** Defines `<druxt-devtools>` in the tab's window. */
  define: typeof defineDruxtDevtoolsElement
  /** Where the create action posts. */
  createEndpoint: string
  /** Opens a created file in the editor, through Vite's endpoint. */
  openInEditor: (file: string) => void
}

/**
 * The development tools plugin.
 *
 * It runs in the browser, in development only, and only with `@druxt/devtools` installed. It sets up:
 *
 * - The channel the Nuxt DevTools tab reads.
 * - The Vue DevTools inspector and timeline.
 * - The requests.
 * - The resolved settings.
 * - The connection, and who is signed in.
 * - A console summary.
 *
 * Nothing is added to the page.
 */
export default defineNuxtPlugin({
  name: 'druxt-devel',
  dependsOn: ['druxt'],
  setup(nuxtApp) {
    const channel = createDruxtDevtools()
    const config = useRuntimeConfig()
    const client = nuxtApp.$druxt

    // The page is emitted first, then the server render's requests from the payload, then the browser's as they
    // come. The server rendered this page, so its requests all show now. Later, they show again only on the page
    // each was made for.
    //
    // The page's start on the browser's clock is set before the channel is installed, as that runs the tasks that
    // waited, and a timeline event among them is timed from it. It is the start of the latest navigation.
    let origin = performance.now()
    setDevtoolsOrigin(origin)
    installDruxtDevtools(channel, window.location.pathname + window.location.search)
    const serverRequests = useState<DruxtDevtoolsRequest[]>(DRUXT_DEVTOOLS_REQUESTS_KEY, () => [])
    const replayServerRequests = (page?: string) => {
      for (const request of serverRequests.value) {
        if (page === undefined || request.page === page) channel.emit({ type: 'request', request })
      }
    }
    replayServerRequests()
    let count = 0
    setRequestRecorder(client, (record) => {
      channel.emit({ type: 'request', request: { id: `browser:${++count}`, side: 'browser', start: performance.now() - origin, duration: 0, ...record } })
    })
    captureRequests(client, () => origin)
    // When the navigation in flight began, on the browser's clock. A guard's requests begin before the page changes,
    // and are for the page the navigation reaches. A request that began earlier is the page's before it, or that of a
    // navigation this one replaced, whenever it ends. Nuxt calls the hook before its route middleware. A site with no
    // pages has no such hook, and its middleware runs after this guard.
    let began: number | undefined
    nuxtApp.hook('page:loading:start', () => { began = performance.now() })
    nuxtApp.$router.beforeEach(() => { began ??= performance.now() })
    // A read that the sign-in's scope refused, and that an anonymous visitor may make. It is named once in the
    // console, with the setting that fixes it.
    let scopeNoted = false
    watchScopeRefusals(client, (path) => {
      const summary = `${DRUXT_E_AUTH_SCOPE}: Drupal refused ${path} to the signed-in visitor, and gives it to an anonymous one. On Simple OAuth 6 a token holds only the roles its scopes name: set druxt.auth.scope to the scopes of the roles your editors need.`
      channel.emit({ type: 'quiet', error: { id: 'auth-scope', component: 'DruxtAuth', summary } })
      if (!scopeNoted) console.warn(`[druxt] ${summary}`)
      scopeNoted = true
    })
    // The guard reports a new page from the first navigation after hydration that goes to another page. Hydration's
    // own navigation keeps the server render's requests. So does a navigation to the page already shown, such as
    // to a hash in it. The page shown is the router's, read once mounted, so the app's base URL is not part of it.
    let isNewPage: ReturnType<typeof createPageGuard> | undefined
    nuxtApp.hook('app:mounted', () => { isNewPage = createPageGuard(nuxtApp.$router.currentRoute.value.fullPath) })
    // A new page starts its own list. The server render's requests show on the page they were made for. A
    // navigation back to it, by the visitor or the app, shows them again. Any other page never does.
    //
    // The page changes once the navigation has gone through. One that a guard refuses, or that fails, shows no page.
    // `failure` is typed here, as a site with no pages has a router whose `afterEach` names two arguments.
    nuxtApp.$router.afterEach((to, _from, failure?: unknown) => {
      // A cancelled navigation ends after the one that replaced it began. That one's requests are still to come.
      if ((failure as { type?: number } | undefined)?.type === NAVIGATION_CANCELLED) return
      const since = began
      began = undefined
      if (failure) return
      const path = isNewPage?.(to.fullPath)
      if (!path) return
      // The requests this navigation's guards made, read before the page event clears the list.
      const during = since === undefined
        ? []
        : channel.snapshot().requests.filter((request) => request.side === 'browser' && request.start >= since - origin)
      const last = origin
      origin = performance.now()
      setDevtoolsOrigin(origin)
      channel.emit({ type: 'page', path })
      replayServerRequests(path)
      // On the new page's clock, a guard's request began before the page did.
      for (const request of during) channel.emit({ type: 'request', request: { ...request, start: request.start + last - origin } })
    })
    // Module sections read their data again on each page, and as modules report.
    let pending: ReturnType<typeof setTimeout> | undefined
    channel.subscribe((event) => {
      if (event.type !== 'page' && !event.type.startsWith('module:')) return
      clearTimeout(pending)
      pending = setTimeout(() => refreshDevtoolsSections(channel), 100)
    })
    // The schema and date format routes are the site's own. They are fetched with `$fetch`, not the client, so they
    // are read from the browser's resource timing.
    if (typeof PerformanceObserver === 'function') {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
          if (!['schema', 'date-formats'].some((route) => entry.name.includes(`${DRUXT_API_BASE}/${route}/`))) continue
          const status = (entry as PerformanceResourceTiming & { responseStatus?: number }).responseStatus
          recordRequest(client, { kind: requestKind(entry.name), path: requestPath(entry.name), source: 'network', start: entry.startTime - origin, duration: entry.duration, ...(status ? { status } : {}) })
        }
      })
      try {
        observer.observe({ type: 'resource', buffered: true })
      } catch {
        // A browser without resource timing lists the client's requests only.
      }
    }

    // The resolved settings, each with the tier it came from. They are emitted again whenever Drupal's tier changes.
    // After them come the anchors state the build settled, and the modules that required it.
    const settings = useDruxtSettings()
    const { drupal, site } = useDruxtSettingsTiers()
    watch(drupal, () => {
      channel.emit({ type: 'settings', settings: [...settingsWithTiers({ ...settings }, { drupal: settingsOnly(toRaw(drupal.value)), site }), ...anchorsSettings(anchors, siteAnchors)] })
    }, { immediate: true, deep: true })

    // The connection the browser uses, and who is signed in. It is shown again as a sign-in or a sign-out changes it.
    const { siteUrl } = config.public.druxt as { siteUrl?: string }
    const user = useState<UserInfo | null>('druxt-auth-user', () => null)
    const connection = useDruxtDevtools().section({ id: 'connection', label: 'Connection' }, () => connectionBlocks(client, { siteUrl, user: user.value }))
    watch(() => [client.auth?.loggedIn, user.value], () => connection.refresh())

    // Vue DevTools, when its API is installed. It is loaded on demand, without holding the app up. It reads what was
    // reported before it loaded from the snapshot.
    if (vueDevtools) {
      import('../devel/utils/vue-devtools')
        .then(({ setupDruxtVueDevtools }) => setupDruxtVueDevtools(nuxtApp.vueApp, channel, moduleInstances()))
        .catch((error) => console.warn('[druxt] Vue DevTools could not be set up:', error))
    }

    // Without DevTools, or alongside it, the console says what the tools would. With inline messages, the page says
    // it instead.
    if (settings.develMessages !== 'inline') watchDruxtDevtoolsSummary(channel, nuxtDevtools ? { open: 'Nuxt DevTools > Druxt' } : {})

    const host: DruxtDevtoolsHost = {
      channel,
      define: defineDruxtDevtoolsElement,
      // The tab posts with the browser's own `fetch()`, which does not add the app's base URL as `$fetch` does.
      get createEndpoint() {
        return `${trimEndSlashes(config.app.baseURL)}${DRUXT_API_BASE}/template`
      },
      // Vite's open-in-editor endpoint, which is not below the base URL. Nothing is lost if there is none.
      openInEditor: (file) => { fetch(`/__open-in-editor?file=${encodeURIComponent(file)}`).catch(() => {}) },
    }
    return { provide: { druxtDevtools: host } }
  },
})
