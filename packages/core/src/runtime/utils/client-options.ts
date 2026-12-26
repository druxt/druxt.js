import { clientOptions, isMapKey, samePrefix } from '@druxt/client'
import type { DruxtAuthOptions, DruxtClientOptions, DruxtConfig } from '@druxt/client'
import { DRUXT_API_BASE, trimEndSlashes } from '@druxt/core/routes'
import type { DruxtAuthSessionOptions, DruxtPublicConfig } from '../types'
import { opensDrupalSession } from './session'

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
          // The confidential Consumer's requests go through the server route that holds the secret. A Drupal session
          // the server opened is ended by its sign-out route, which `useDruxtAuth().logout()` calls.
          : {
              ...(auth.password ? { passwordTokenUrl: `${routes}/auth/token` } : {}),
              ...(opensDrupalSession(auth as DruxtAuthSessionOptions) ? { logoutUrl: `${routes}/auth/logout` } : {}),
            }),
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

/**
 * Gets the client's language options: each langcode's URL prefix, and the site's default language.
 *
 * The build's languages come first, and the site's `prefixes` and `defaultLangcode` options go over them. The default
 * language is the first of:
 *
 * - The `defaultLangcode` option.
 * - The langcode the `prefixes` option serves with no prefix.
 * - The language the build marked as the default, which Drupal answers an unprefixed request in.
 *
 * It is the one place the two options are read at runtime, on the server and in the browser. Each can be set when the
 * site starts, with `NUXT_PUBLIC_DRUXT_PREFIXES` and `NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE`. Such a value replaces the
 * built one as it is typed, so it is read as the build reads the option: only a map counts, and in it only a string.
 *
 * @param built - The site's languages, as the build read them.
 * @param config - The public `druxt` config, for its `prefixes` and `defaultLangcode`.
 * @returns The prefix of each langcode, and the default language's langcode. Each is undefined when the site has none,
 *   so a site with no languages gets no map.
 */
export const siteLanguages = (
  built: Array<{ langcode: string, prefix: string, default?: true }>,
  config: { prefixes?: unknown, defaultLangcode?: unknown } | undefined,
): { prefixes: Record<string, string> | undefined, defaultLangcode: string | undefined } => {
  const set = config?.prefixes
  const given = Object.fromEntries(Object.entries(set && typeof set === 'object' && !Array.isArray(set) ? set : {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && isMapKey(entry[0])))
  const prefixes = languagePrefixes(built, given)
  const chosen = typeof config?.defaultLangcode === 'string' && config.defaultLangcode ? config.defaultLangcode : undefined
  const unprefixed = Object.keys(given).find((langcode) => given[langcode] === '')
  return {
    prefixes: Object.keys(prefixes).length ? prefixes : undefined,
    defaultLangcode: chosen || unprefixed || built.find((language) => language.default)?.langcode,
  }
}

/**
 * Lists the URL prefixes the client has that the build registered nothing for.
 *
 * The page routes, the proxy's paths and the prerendered paths are written at build, from the build's languages. A
 * prefix set when the site starts has none of them until the site is built again.
 *
 * @param built - The site's languages, as the build read them.
 * @param prefixes - The client's prefixes, from `siteLanguages()`.
 * @returns The prefixes no built language is served under, compared decoded. A language with no prefix needs none.
 */
export const unbuiltPrefixes = (built: Array<{ langcode: string, prefix: string }>, prefixes: Record<string, string> | undefined): string[] =>
  [...new Set(Object.values(prefixes || {}))].filter((prefix) => prefix && !built.some((language) => samePrefix(language.prefix, prefix)))

// The code of the warning for a language prefix that was set after the build.
const DRUXT_E_UNBUILT_PREFIX = 'DRUXT_E01011'

/**
 * Writes the warning for language prefixes that were set after the build.
 *
 * @param prefixes - The prefixes, from `unbuiltPrefixes()`.
 * @returns The message, with its code.
 */
export const unbuiltPrefixesWarning = (prefixes: string[]): string =>
  `${DRUXT_E_UNBUILT_PREFIX}: the site was started with ${prefixes.length > 1 ? 'language prefixes' : 'a language prefix'} the build did not have, ${prefixes.map((prefix) => `/${prefix}`).join(', ')}, from NUXT_PUBLIC_DRUXT_PREFIXES. Requests to Drupal and links use ${prefixes.length > 1 ? 'them' : 'it'}, but the site has no page route and no proxied path there. Build the site again with druxt.prefixes set to the same prefixes.`

