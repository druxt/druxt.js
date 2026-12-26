import { clientOptions } from '@druxt/client'
import type { DruxtAuthOptions, DruxtClientOptions, DruxtConfig } from '@druxt/client'
import { DRUXT_API_BASE, trimEndSlashes } from '@druxt/core/routes'
import type { DruxtPublicConfig } from '../types'

// This file imports nothing from `#imports`, because the plugin and the unit tests both use it.

/** Which side the client is for, and what that side adds. */
export type DruxtClientSide =
  | { server: true, clientSecret?: string }
  | { server: false, origin: string, base?: string }

/**
 * The client's options for one side, from the public config.
 *
 * - The browser goes through the proxy when `proxy.api` is on, under the app's base URL. The server talks to Drupal
 *   directly.
 * - On the server, auth gets the secret from the private config.
 * - In the browser, the password grant goes through the server route that holds the secret.
 * - Module settings never reach the client.
 *
 * @param config - The public `druxt` config.
 * @param side - The side, and its secret, or its origin and the app's base URL.
 * @internal
 */
export const druxtClientOptions = (config: DruxtPublicConfig, side: DruxtClientSide): DruxtClientOptions & { baseUrl: string } => {
  const options = clientOptions(config as unknown as DruxtConfig)
  // The module trims the URL at build. A URL set at runtime, such as with NUXT_PUBLIC_DRUXT_BASE_URL, replaces that
  // value as it is typed, so the slashes at its end are left out here too.
  options.baseUrl = trimEndSlashes(options.baseUrl)
  if (side.server && options.proxy?.api) options.proxy = { ...options.proxy, api: false }
  // The site serves the proxy under the app's base URL, as it serves its own routes. The browser asks for it there.
  const base = side.server ? '' : trimEndSlashes(side.base || '/')
  if (base && options.proxy?.api) options.proxy = { ...options.proxy, base }
  const auth = config.auth
  if (auth && options.auth) {
    // The site's server answers its own routes under the app's base URL, so the browser asks for them there.
    const routes = side.server ? '' : `${side.origin}${base}${DRUXT_API_BASE}`
    options.auth = {
      ...options.auth,
      // To sign in at Drupal, the browser leaves for Drupal's own origin.
      authorizeUrl: auth.authorizeUrl || `${options.baseUrl}/oauth/authorize`,
      ...(side.server
        // The server goes straight to Drupal with the secret. The secret stays on the server, which holds the
        // tokens.
        ? { clientSecret: side.clientSecret, session: false }
        // The server holds the session. Every grant and the sign-out go through its routes, which keep the tokens.
        // The password grant goes through them only when it is offered.
        : auth.session
          ? {
              session: true,
              tokenUrl: `${routes}/auth/token`,
              ...(auth.password === false ? {} : { passwordTokenUrl: `${routes}/auth/token` }),
              logoutUrl: `${routes}/auth/logout`,
            }
          // The confidential Consumer's requests go through the server route that holds the secret.
          : auth.password ? { passwordTokenUrl: `${routes}/auth/token` } : {}),
    } as DruxtAuthOptions
  }
  return options
}

/**
 * Gets each langcode's URL prefix for a client: the ones the build read, with the site's `prefixes` option over them.
 *
 * The option names only the languages it corrects. So it is put over the map language by language, and a language
 * it leaves out keeps the prefix the build read.
 *
 * @param languages - The site's languages, as the build read them.
 * @param given - The `prefixes` option, when the site sets one.
 * @returns The prefix of each langcode. It is empty for a language served with none.
 */
export const languagePrefixes = (languages: Array<{ langcode: string, prefix: string }>, given?: Record<string, string>): Record<string, string> =>
  ({ ...Object.fromEntries(languages.map((language) => [language.langcode, language.prefix])), ...given })

