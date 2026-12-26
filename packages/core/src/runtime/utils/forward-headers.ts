import { getRequestHeaders, getResponseHeader, setResponseHeader } from 'h3'
import type { H3Event } from 'h3'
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
