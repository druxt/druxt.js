import { getRequestHeaders, getResponseHeader, setResponseHeader } from 'h3'
import type { H3Event } from 'h3'
import { headersHaveCredentials } from '@druxt/client'
import type { DruxtClient } from '@druxt/client'

/** The most characters a forwarded value may have. A longer value is not forwarded. */
export const FORWARDED_LENGTH = 256

const SIGN_IN = 'for a signed-in visitor\'s requests, use Druxt\'s own sign-in, druxt.auth'
const PER_REQUEST = 'the client sets it for each request it sends'
const HOP = 'it applies to one connection only'

/** The request headers that are never forwarded, in lower case, with what to use instead. */
const NEVER_FORWARDED: Readonly<Record<string, string>> = {
  'cookie': SIGN_IN,
  'authorization': SIGN_IN,
  'proxy-authorization': SIGN_IN,
  'x-csrf-token': SIGN_IN,
  'host': 'Drupal is sent its own host, and the site\'s own origin is druxt.siteUrl',
  'content-length': PER_REQUEST,
  'content-type': PER_REQUEST,
  'connection': HOP,
  'keep-alive': HOP,
  'transfer-encoding': HOP,
  'te': HOP,
  'trailer': HOP,
  'upgrade': HOP,
}

// A header name, as HTTP writes one.
const TOKEN = /^[\w!#$%&'*+.^`|~-]+$/

/**
 * Reads `druxt.forwardHeaders` into the names a server render forwards.
 *
 * - Unset, `false` or an empty list forwards nothing.
 * - A list names the headers to forward. Its names are put in lower case, each once.
 *
 * It throws `DRUXT_E01010` for a name that is never forwarded, such as `Cookie`, and says what to use instead. It
 * throws for a value that is not a list of header names.
 *
 * @param setting - The site's `druxt.forwardHeaders`.
 * @returns The names, in lower case.
 *
 * @example @lang ts
 * forwardHeaderNames(['Accept-Language', 'X-Site-Region']) // ['accept-language', 'x-site-region']
 */
export const forwardHeaderNames = (setting: unknown): string[] => {
  if (setting === undefined || setting === false) return []
  if (!Array.isArray(setting) || !setting.every((name) => typeof name === 'string' && TOKEN.test(name))) {
    throw new Error(`[druxt] druxt.forwardHeaders is ${JSON.stringify(setting)}. Set it to a list of request header names, such as ['accept-language'], or to false.`)
  }
  const refused = (setting as string[]).filter((name) => name.toLowerCase() in NEVER_FORWARDED)
  if (refused.length) {
    throw new Error(`[druxt] DRUXT_E01010: ${refused.map((name) => `druxt.forwardHeaders lists \`${name}\`, which is not forwarded: ${NEVER_FORWARDED[name.toLowerCase()]}.`).join(' ')} Remove ${refused.length > 1 ? 'them' : 'it'} from the list.`)
  }
  return [...new Set((setting as string[]).map((name) => name.toLowerCase()))]
}

/**
 * Reads the names in `cache.vary` that a server render forwards to Drupal.
 *
 * 0.26.0 forwarded every header of the visitor's request on a server render, so a header the cache varies by reached
 * Drupal, such as `Accept-Language` on a site that picks the language from the browser. Druxt 2 forwards the headers
 * `cache.vary` names, beside those `druxt.forwardHeaders` lists, by the same rules.
 *
 * A name that is never forwarded, such as `Cookie`, is left out, and `warn` is called. A value that is not a list
 * gives none, as the cache reads none from it.
 *
 * @param vary - The site's `cache.vary`.
 * @param warn - Called with a message for each name it leaves out.
 * @returns The names, in lower case.
 *
 * @example @lang ts
 * varyHeaderNames(['Accept-Language', 'Cookie'], console.warn) // ['accept-language']
 */
export const varyHeaderNames = (vary: unknown, warn: (message: string) => void): string[] => {
  if (!Array.isArray(vary)) return []
  const names = vary.filter((name): name is string => typeof name === 'string' && TOKEN.test(name))
  const refused = names.filter((name) => name.toLowerCase() in NEVER_FORWARDED)
  if (refused.length) warn(`[druxt] ${refused.map((name) => `cache.vary lists \`${name}\`, which a server render does not forward to Drupal: ${NEVER_FORWARDED[name.toLowerCase()]}.`).join(' ')}`)
  return [...new Set(names.map((name) => name.toLowerCase()).filter((name) => !(name in NEVER_FORWARDED)))]
}

/**
 * Reads the forwarded header names from the runtime config, where `NUXT_DRUXT_FORWARD_HEADERS` can set them.
 *
 * - A list, as the build writes it, gives its names in lower case, each once.
 * - A string is read as a comma-separated list, as an environment variable is written. An empty one forwards none.
 * - `false` forwards none, and so does no value, as when the site sets none.
 * - A name that is never forwarded, such as `Cookie`, is left out, and `warn` is called.
 * - Any other value forwards none, and `warn` is called.
 *
 * @param value - The runtime config's `druxt.forwardHeaders`.
 * @param warn - Called with a message for a value it cannot read, or a name it leaves out.
 * @returns The names, in lower case.
 *
 * @example @lang ts
 * runtimeForwardHeaderNames('accept-language,x-site-region', console.warn) // ['accept-language', 'x-site-region']
 */
export const runtimeForwardHeaderNames = (value: unknown, warn: (message: string) => void): string[] => {
  // The build always writes the list. A runtime config without it forwards none, as before.
  if (value === false || value === undefined) return []
  const names: unknown = typeof value === 'string' ? value.split(',').map((name) => name.trim()).filter(Boolean) : value
  if (!Array.isArray(names) || !names.every((name) => typeof name === 'string' && TOKEN.test(name))) {
    warn(`[druxt] druxt.forwardHeaders is ${JSON.stringify(value)} at runtime, so no header is forwarded. Set NUXT_DRUXT_FORWARD_HEADERS to request header names separated by commas, such as accept-language,x-site-region, or to false.`)
    return []
  }
  const refused = (names as string[]).filter((name) => name.toLowerCase() in NEVER_FORWARDED)
  if (refused.length) warn(`[druxt] ${refused.map((name) => `druxt.forwardHeaders lists \`${name}\` at runtime, which is not forwarded: ${NEVER_FORWARDED[name.toLowerCase()]}.`).join(' ')}`)
  return [...new Set((names as string[]).map((name) => name.toLowerCase()).filter((name) => !(name in NEVER_FORWARDED)))]
}

/**
 * Gets the headers of a visitor's request to forward to Drupal.
 *
 * - Only a listed header the visitor sent is forwarded, trimmed. One sent empty is not.
 * - A value longer than `FORWARDED_LENGTH` characters is not forwarded.
 * - A header that is never forwarded, such as `Cookie`, is not, whatever the list says.
 *
 * @param headers - The visitor's request headers, with lower-case names.
 * @param names - The names to forward, in lower case.
 * @returns The headers to forward.
 *
 * @example @lang ts
 * visitorHeaders({ 'accept-language': ' es ', cookie: 'a=1' }, ['accept-language']) // { 'accept-language': 'es' }
 */
export const visitorHeaders = (headers: Record<string, string | string[] | undefined>, names: readonly string[]): Record<string, string> => {
  const forwarded: Record<string, string> = {}
  for (const name of names) {
    if (name in NEVER_FORWARDED) continue
    const sent = headers[name]
    if (sent === undefined) continue
    const value = [sent].flat().join(', ').trim()
    if (value && value.length <= FORWARDED_LENGTH) forwarded[name] = value
  }
  return forwarded
}

/**
 * Gets a response's `Vary` with each name added after the ones it has.
 *
 * A name it has already, in any case, is not added again. A `Vary` of `*` stays as it is.
 *
 * @param vary - The response's `Vary`, if it has one.
 * @param names - The names to add.
 * @returns The new `Vary`.
 *
 * @example @lang ts
 * withVary('Origin', ['accept-language']) // 'Origin, accept-language'
 */
export const withVary = (vary: string | string[] | number | undefined, names: readonly string[]): string => {
  const listed = [vary ?? []].flat().join(',').split(',').map((name) => String(name).trim()).filter(Boolean)
  const has = new Set(listed.map((name) => name.toLowerCase()))
  if (has.has('*')) return listed.join(', ')
  return [...listed, ...names.filter((name) => !has.has(name))].join(', ')
}

/**
 * Forwards the listed headers of a visitor's request with every request the server render's client sends to Drupal.
 *
 * The rendered page then says with `Vary` that it depends on each listed header, so a cache in front of the site
 * keeps one page for each value.
 *
 * Nothing is forwarded for one of Nitro's prerenders, which marks its requests with `X-Nitro-Prerender`. A prerendered
 * page is served to every visitor.
 *
 * @param event - The visitor's request.
 * @param client - The client the server render reads Drupal with.
 * @param names - The names to forward, in lower case, from `forwardHeaderNames()`.
 */
export const forwardRequestHeaders = (event: H3Event, client: DruxtClient, names: readonly string[]): void => {
  if (!names.length) return
  const headers = getRequestHeaders(event)
  if (headers['x-nitro-prerender'] !== undefined) return
  const forwarded = visitorHeaders(headers, names)
  if (Object.keys(forwarded).length) client.forwardHeaders(forwarded)
  setResponseHeader(event, 'vary', withVary(getResponseHeader(event, 'vary'), names))
}

// The cookies of a session Druxt keeps for the browser, whether its server holds the tokens or the browser does.
const DRUXT_COOKIE = /(?:^|;\s*)druxt\.auth\.[\w.-]+=/

/**
 * Whether a render is for one visitor, from the cookies the browser sent.
 *
 * It is when the browser sends a cookie of a session Druxt keeps, `druxt.auth.*`, or Drupal's session cookie, which
 * the cache's test finds: `S?SESS<hash>`, or the site's `cache.sessionCookie` pattern.
 *
 * @param cookie - The request's `Cookie` header.
 * @param sessionCookie - The site's pattern for Drupal's session cookie name, if it set one.
 *
 * @example @lang ts
 * rendersForVisitor('theme=dark; druxt.auth.access_token=abc') // true
 */
export const rendersForVisitor = (cookie: string | undefined, sessionCookie?: string): boolean =>
  !!cookie && (DRUXT_COOKIE.test(cookie) || headersHaveCredentials({ cookie }, sessionCookie || undefined))

// The directives that let a cache keep a response, or serve it after it expires, and the two that are always set.
const SHARED_DIRECTIVES = new Set(['public', 'private', 'no-store', 'max-age', 's-maxage', 'stale-while-revalidate', 'stale-if-error', 'immutable'])

/**
 * Gets the `Cache-Control` of a page rendered for one visitor: `private, no-store`.
 *
 * Each directive the response has already that asks a cache for less, such as `no-cache`, is kept after them. Those
 * that let a cache keep the page, such as `public` and `max-age`, are dropped.
 *
 * @param value - The response's `Cache-Control`, if it has one.
 *
 * @example @lang ts
 * privateCacheControl('public, max-age=60, no-transform') // 'private, no-store, no-transform'
 */
export const privateCacheControl = (value: string | string[] | number | undefined): string => {
  const kept = [value ?? []].flat().join(',').split(',').map((directive) => String(directive).trim()).filter(Boolean)
    .filter((directive) => !SHARED_DIRECTIVES.has(directive.split('=')[0]!.trim().toLowerCase()))
  return ['private', 'no-store', ...kept].join(', ')
}

/**
 * Marks a server render's page as one visitor's when it is, as `rendersForVisitor()` reads the request's cookies, or
 * the client is signed in.
 *
 * The page then says `Cache-Control: private, no-store`, from `privateCacheControl()`, and adds `Cookie` to its
 * `Vary`. A cache in front of the site then keeps neither the page nor the token cookies a refresh sets. A page
 * rendered for any other visitor is left as it was, for a cache to keep as before.
 *
 * @param event - The visitor's request.
 * @param signedIn - Whether the render's client is signed in.
 * @param sessionCookie - The site's pattern for Drupal's session cookie name, if it set one.
 */
export const markVisitorRender = (event: H3Event, signedIn: boolean, sessionCookie?: string): void => {
  // A streamed page has sent its headers before the render ends.
  if (event.node.res.headersSent) return
  if (!signedIn && !rendersForVisitor(getRequestHeaders(event).cookie, sessionCookie)) return
  setResponseHeader(event, 'cache-control', privateCacheControl(getResponseHeader(event, 'cache-control')))
  setResponseHeader(event, 'vary', withVary(getResponseHeader(event, 'vary'), ['cookie']))
}
