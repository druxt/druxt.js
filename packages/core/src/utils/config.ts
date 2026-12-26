import { createDefu } from 'defu'
import { connectionsFrom } from '@druxt/client'
import type { DruxtConfig } from '@druxt/client'
import type { DruxtOptions } from '../module'
import type { DruxtPrivateConfig, DruxtPublicConfig } from '../runtime/types'

/**
 * Whether the pages can leave Drupal's address out, because nothing in the browser uses it.
 *
 * That needs all three of these:
 *
 * - No request goes from the browser to Drupal. The site is a static build that is not `hybrid` and has no `auth`, or a
 *   server with `proxy.api`.
 * - No file URL is made on it. `filesUrl` is set, or a static build copies the files with `static.files`, or a server
 *   proxies them with `proxy.files`.
 * - No visitor is sent to it to sign in. There is no `auth`, or `auth.authorizeUrl` is of the site's own choosing. A
 *   static build's sign-in goes from the browser to Drupal, so it keeps the address whatever `authorizeUrl` says.
 *
 * @param options - The module's options, normalised.
 * @param staticBuild - The static mode, resolved.
 * @returns Whether the address can be left out.
 * @internal
 */
export const hidesBaseUrl = (options: Pick<DruxtOptions, 'proxy' | 'filesUrl' | 'auth'>, staticBuild: { enabled: boolean, files: boolean, hybrid: boolean }): boolean => {
  const quiet = staticBuild.enabled ? !staticBuild.hybrid && !options.auth : !!options.proxy?.api
  const files = !!options.filesUrl || (staticBuild.enabled ? staticBuild.files : !!options.proxy?.files)
  const signIn = !options.auth || !!(options.auth as { authorizeUrl?: string }).authorizeUrl
  return quiet && files && signIn
}

/**
 * Splits the site's `druxt` options once, into the public and the private runtime config.
 *
 * The private config gets:
 *
 * - Every secret.
 * - The server's `proxy.trustForwarded`.
 * - The proxy's pattern for Drupal's session cookie, `cache.sessionCookie`. The proxy reads it with the cache off too,
 *   as in development.
 *
 * Everything else goes into the public config.
 *
 * The private keys all exist, and are empty unless set, so Nuxt can set each from its environment variable at runtime.
 *
 * The build's credentials stay in the build. Only `build.auth.scope` reaches the private config. The server's own
 * credentials come from `NUXT_DRUXT_BUILD_AUTH_*` or `DRUXT_BUILD_*` at runtime.
 *
 * @param options - The module's options, normalised.
 * @param sessionCookie - The site's `cache.sessionCookie`, read before development turns the cache off.
 * @returns The public and private config, and the connection names that 2.0 ignores.
 * @internal
 */
export const splitDruxtConfig = (options: DruxtOptions, sessionCookie = (options.cache || undefined)?.sessionCookie): { public: DruxtPublicConfig, private: DruxtPrivateConfig, ignored: string[] } => {
  const { build, connections, auth, cache, ...rest } = options
  void connections
  const out: Record<string, unknown> = { ...rest }
  // A deployment's trust in its front proxy is the server's alone. It never reaches the browser.
  let trustForwarded = false
  if (options.proxy) {
    const { trustForwarded: trust, ...publicProxy } = options.proxy
    trustForwarded = trust === true
    out.proxy = publicProxy
  }
  let clientSecret = ''
  if (auth) {
    const { clientSecret: secret, ...publicAuth } = auth
    clientSecret = secret || ''
    out.auth = publicAuth
  }
  let cacheSecret = ''
  if (cache === false) out.cache = false
  else if (cache) {
    const { secret, ...publicCache } = cache
    cacheSecret = secret || ''
    out.cache = publicCache
  }
  return {
    public: out as unknown as DruxtPublicConfig,
    private: {
      auth: { clientSecret },
      cache: { secret: cacheSecret },
      proxy: { trustForwarded, sessionCookie: sessionCookie || '' },
      build: { auth: { clientId: '', clientSecret: '', username: '', password: '', scope: build?.auth?.scope || '' } },
    },
    ignored: connectionsFrom(options as unknown as DruxtConfig).ignored,
  }
}

// A list the root block sets is used whole, as 1.x's merge took it. `defu` would join the two lists.
const rootFirst = createDefu((merged, key, value) => {
  if (!Array.isArray(value)) return false
  ;(merged as Record<PropertyKey, unknown>)[key] = value
  return true
})

/**
 * Puts the root `druxt` block over the options that `@nuxt/kit` hands the module.
 *
 * Kit merges the options given with the module's entry in `modules` over the root block. 1.x merged them under it, as
 * `{ ...moduleOptions, ...druxt }`. So each value the root block sets is put back on top, at any depth. An option that
 * only the entry gives is used as it is.
 *
 * @param options - The options as kit merged them. They are changed in place.
 * @param root - The root `druxt` block of the Nuxt config.
 *
 * @example @lang ts
 * // modules: [['@druxt/core', { endpoint: '/api', proxy: { api: true } }]], druxt: { endpoint: '/jsonapi' }
 * rootOptionsFirst(options, nuxt.options.druxt) // { endpoint: '/jsonapi', proxy: { api: true } }
 */
export const rootOptionsFirst = <T extends object>(options: T, root: Partial<T> | undefined): void => {
  if (root) Object.assign(options, rootFirst(root, options))
}
