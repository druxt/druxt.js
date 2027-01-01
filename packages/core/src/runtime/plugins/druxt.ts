import { AUTH_STORAGE_KEYS, DruxtClient } from '@druxt/client'
import { consola } from 'consola'
import { getRequestProtocol } from 'h3'
import { ref } from 'vue'
import type { Pinia } from 'pinia'
import type { AuthStorage, UserInfo } from '@druxt/client'
import { defineNuxtPlugin, useCookie, useRequestEvent, useRouter, useRuntimeConfig, useState } from '#app'
import { languages } from '#druxt/languages'
import { druxtClientOptions, siteLanguages } from '../utils/client-options'
import { browserBaseUrl } from '../utils/origin'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '../utils/drupal-settings'
import { forwardRequestHeaders, markVisitorRender, runtimeForwardHeaderNames } from '../utils/forward-headers'
import { passSession, renewSession, shareRefresh, watchRefresh } from '../utils/refresh'
import { decodeStoredCookie, secureSite, sessionMarkerStorage } from '../utils/session'
import { isSiteCallback, readSignedInUser } from '../utils/sign-in'
import type { DruxtPrivateConfig, DruxtPublicConfig } from '../types'

/**
 * The keys that hold a token, or what a refresh needs.
 *
 * They are hidden from the browser's scripts when the server holds the session.
 */
// A forwarded header list the runtime config cannot give, as `NUXT_DRUXT_FORWARD_HEADERS` may set it, warns once for
// the server process.
let forwardHeadersWarned = false
const warnForwardHeaders = (message: string): void => {
  if (forwardHeadersWarned) return
  forwardHeadersWarned = true
  consola.warn(message)
}

const HIDDEN = new Set<string>([AUTH_STORAGE_KEYS.accessToken, AUTH_STORAGE_KEYS.refreshToken, AUTH_STORAGE_KEYS.clientId, AUTH_STORAGE_KEYS.expiresAt])

/**
 * Token storage in cookies.
 *
 * With cookies, the session authenticates the server render, and a refresh on the server reaches the browser.
 *
 * The cookies are set on the site's own host, under the app's base URL. They are `SameSite=Lax`, and `Secure` when
 * the site is https.
 *
 * With `session` on, the server holds the session:
 *
 * - The server's tokens are httpOnly.
 * - The server keeps the browser's marker, `druxt.auth.session`. It holds the access token's expiry, and no token.
 * - In the browser only the marker is read. It is read from the document's cookies as they stand, because the
 *   server's routes change them. It is read again as each of the client's requests ends, so what depends on it,
 *   such as `loggedIn` in a computed, follows a session the server ended.
 * - In the browser nothing is written. The server owns every cookie.
 *
 * `restore()` puts back what the request's cookies held. Nuxt writes only a cookie that changed, so none is then written.
 *
 * With `exposeToken`, the tokens are readable by script, as @nuxtjs/auth-next stored them for druxt-auth 0.x.
 *
 * @param options - Whether the server holds the session, whether this is the server, and the cookies' flags.
 * @param options.session - Whether the server holds the session.
 * @param options.server - Whether this is the server.
 * @param options.path - The app's base URL.
 * @param options.secure - Whether the cookies are `Secure`.
 */
const cookieStorage = ({ session, server, path, secure }: { session: boolean, server: boolean, path: string, secure: boolean }): AuthStorage & { sync?: () => void, restore?: () => void } => {
  // The marker is read through a ref, so `loggedIn` in a computed follows it. `sync()` reads it again.
  if (session && !server) return sessionMarkerStorage(() => document.cookie, ref<string | undefined>())
  // The cookie refs are created now, in the plugin. A token is read later, in a request interceptor after an await,
  // where Nuxt's context is gone.
  const cookies = Object.fromEntries(Object.values(AUTH_STORAGE_KEYS)
    .map((key) => [key, useCookie<string | number | null | undefined>(key, {
      path, sameSite: 'lax', secure, httpOnly: session && HIDDEN.has(key), maxAge: 60 * 60 * 24 * 30,
      // A value that does not decode is no value. Nuxt would keep it as it came, and send it on as a token.
      decode: (value) => decodeStoredCookie(value) as string | number | null | undefined,
    })]))
  const cookie = (key: string) => cookies[key]!
  const sent = Object.entries(cookies).map(([key, { value }]) => [key, value] as const)
  // The browser's marker follows the access token and its expiry. It is `on` for a token with no expiry.
  const mark = () => {
    const token = cookie(AUTH_STORAGE_KEYS.accessToken).value
    cookie(AUTH_STORAGE_KEYS.session).value = token ? String(cookie(AUTH_STORAGE_KEYS.expiresAt).value || 'on') : null
  }
  return {
    get: (key) => cookie(key).value ?? undefined,
    set: (key, value) => {
      cookie(key).value = value
      if (session && (key === AUTH_STORAGE_KEYS.accessToken || key === AUTH_STORAGE_KEYS.expiresAt)) mark()
    },
    remove: (key) => {
      cookie(key).value = null
      if (session && (key === AUTH_STORAGE_KEYS.accessToken || key === AUTH_STORAGE_KEYS.expiresAt)) mark()
    },
    restore: () => {
      for (const [key, value] of sent) cookie(key).value = value
    },
  }
}

/**
 * The core plugin: creates the Druxt client and provides it as `$druxt`.
 *
 * On the server it also seeds the public tier of settings from Drupal into state, and fetches the signed-in user.
 *
 * In the browser, on a site with `druxt.auth`:
 *
 * - It fetches the signed-in user when the page came with none, as a page with no server render does.
 * - It finishes a sign-in on a callback page of the site's own, with `useDruxtAuth().handleCallback()`.
 */
export default defineNuxtPlugin({
  name: 'druxt',
  enforce: 'pre',
  async setup(nuxtApp) {
    const config = useRuntimeConfig()
    // A page written without Drupal's address gives the browser the site's own origin. Its requests go there.
    const published = config.public.druxt as unknown as DruxtPublicConfig
    const browser = import.meta.client && published.baseUrlHidden ? { ...published, baseUrl: browserBaseUrl(published.baseUrl, window.location.origin) } : published
    const options = druxtClientOptions(browser, import.meta.server
      ? { server: true, clientSecret: (config.druxt as Partial<DruxtPrivateConfig> | undefined)?.auth?.clientSecret || process.env.DRUXT_AUTH_CLIENT_SECRET }
      : { server: false, origin: window.location.origin, base: config.app.baseURL })
    if (options.auth && 'clientId' in options.auth) {
      const publicConfig = config.public.druxt as unknown as DruxtPublicConfig
      // The private config is read on the server only. The browser has no `druxt` key there, and Nuxt warns when
      // one is read.
      const trust = import.meta.server && (config.druxt as Partial<DruxtPrivateConfig> | undefined)?.proxy?.trustForwarded === true
      const event = import.meta.server ? useRequestEvent() : undefined
      const protocol = event ? getRequestProtocol(event, { xForwardedProto: trust }) : window.location.protocol
      // Nuxt writes the cookies in these two hooks, which run in the order they were added. So these are added before
      // the cookies are made.
      let finish = (): void | Promise<void> => {}
      if (event) {
        nuxtApp.hook('app:rendered', () => finish())
        nuxtApp.hook('app:error', () => finish())
      }
      const storage = cookieStorage({
        session: !!(publicConfig.auth as { session?: boolean } | undefined)?.session,
        server: !!import.meta.server,
        path: config.app.baseURL || '/',
        secure: secureSite(publicConfig.siteUrl, protocol),
      })
      options.auth.storage = storage
      // The render may refresh the session, and its page brings the browser the new cookies. A sign-in or a sign-out in
      // another tab can finish first. The browser's cookies are then not this session's, so the page changes none.
      // Otherwise a sign-in that waits on Drupal follows the session to its new tokens, or is told that it ended here.
      // A session that Drupal refused takes the Drupal session beside it along, as at the token route.
      const key = () => String(storage.get(AUTH_STORAGE_KEYS.refreshToken) || storage.get(AUTH_STORAGE_KEYS.accessToken) || '')
      const shared = event?.context.druxtRenderSession?.()
      const held = event && key()
      if (held) {
        const ended = watchRefresh(held)
        finish = async () => {
          // A streamed page can call both hooks.
          finish = () => {}
          const now = key()
          let passed = ended() || !!shared?.passed()
          if (!passed && !now) {
            passSession(held)
            // Drupal is asked to end its session, and the browser can sign in again meanwhile.
            if (shared) passed = await shared.end(watchRefresh(held))
          }
          if (passed) storage.restore?.()
          else if (now && now !== held) renewSession(held, now)
        }
      }
      // Each server render has a client of its own. Renders for one browser share one refresh of its session, and the
      // token route shares it with them. Without the server's plugin, the renders share among themselves.
      if (import.meta.server) {
        const { clientId } = options.auth
        const share: typeof shareRefresh = shared
          ? (_session, start) => shared.refresh(String(storage.get(AUTH_STORAGE_KEYS.clientId) || clientId), String(storage.get(AUTH_STORAGE_KEYS.refreshToken)), start)
          : shareRefresh
        options.auth.refresh = { ...options.auth.refresh, share }
      }
    }

    // The client logs through Nuxt's own logger, so its messages read like the rest of the app's.
    options.logger = consola.withTag('DruxtClient')
    // In development, a response that Drupal omitted resources from warns once per resource type.
    options.warnOmitted ??= import.meta.dev
    // Each langcode's URL prefix, as the build read them, and the site's default language. A module's language then
    // reaches Drupal under the prefix it is served at, such as `spanish` for `es` on a site that configures one. A
    // request without a langcode goes under the default language's prefix.
    Object.assign(options, siteLanguages(languages, published))
    const druxt = new DruxtClient(options.baseUrl, options)
    // Only the server's answers change the session's marker, so the browser reads it again as each request ends.
    const sync = (options.auth as { storage?: { sync?: () => void } } | undefined)?.storage?.sync
    if (sync) druxt.onRequest((event) => {
      if (event.type === 'end') sync()
    })

    if (import.meta.server) {
      const event = useRequestEvent()
      // The visitor's headers the site forwards, none by default, go with each of this render's requests.
      // A prerendered page is served to every visitor, so it forwards none.
      // `NUXT_DRUXT_FORWARD_HEADERS` can set the list at runtime, as a string. A value that cannot be read warns once.
      const forwarded = runtimeForwardHeaderNames((config.druxt as Partial<DruxtPrivateConfig> | undefined)?.forwardHeaders, warnForwardHeaders)
      if (event && !import.meta.prerender) forwardRequestHeaders(event, druxt, forwarded)
      // A response rendered for one visitor says so from the start, which covers an error and a streamed page. It says
      // so again as the render ends, over a `Cache-Control` the page set meanwhile.
      if (event && !import.meta.prerender) {
        const sessionCookie = (config.druxt as Partial<DruxtPrivateConfig> | undefined)?.proxy?.sessionCookie
        const mark = () => markVisitorRender(event, !!druxt.auth?.loggedIn, sessionCookie)
        mark()
        nuxtApp.hook('app:rendered', mark)
        nuxtApp.hook('app:redirected', mark)
      }

      // The public tier of settings from Drupal. It is the one set for this request, or else the one stored at
      // server start. It goes into the state `useDruxtSettings()` reads, which the payload carries.
      const fromDrupal = event?.context.druxtSettings?.default?.public ?? (await event?.context.druxtStoredSettings?.('default'))?.public
      if (fromDrupal) useState(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = fromDrupal

      // The signed-in user, fetched once per server render, as auth-next did.
      if (druxt.auth?.loggedIn) {
        const user = useState<unknown>('druxt-auth-user', () => null)
        user.value = (await druxt.auth.getUser().catch(() => undefined)) ?? null
      }
    }

    if (import.meta.client && druxt.auth) {
      // The signed-in user, when no server render read it for this page. It is not waited for: the page hydrates
      // as it was rendered, and shows the user once Drupal has answered.
      void readSignedInUser(druxt.auth, useState<UserInfo | null>('druxt-auth-user', () => null))

      // A page of the site's own at the callback path finishes the sign-in too, as with druxt-auth 0.x. A
      // sign-in Drupal refused ends there, with the Drupal session it opened. Druxt's own callback page does it
      // itself. A failure is the developer's to read: the page is the site's to write.
      const router = useRouter()
      nuxtApp.hook('app:mounted', async () => {
        const callback = (druxt.options.auth as { callback?: string } | undefined)?.callback
        const route = router.currentRoute.value
        if (!callback || !isSiteCallback(route, router.resolve(callback).path)) return
        const { useDruxtAuth } = await import('../auth')
        await nuxtApp.runWithContext(() => useDruxtAuth().handleCallback(route.query))
          .catch((error: unknown) => druxt.log.warn(`The sign-in could not be finished on the site's callback page: ${(error as Error)?.message || error}`))
      })
    }

    return { provide: { druxt } }
  },
})

// The client and Pinia are declared here, because Nuxt does not always infer a module's plugin provides into the
// app's types.
declare module '#app' {
  interface NuxtApp {
    $druxt: DruxtClient
    $pinia: Pinia
  }
}
