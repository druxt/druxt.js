import { headersHaveCredentials } from '@druxt/client'
import { DRUXT_API_BASE, trimEndSlashes } from '@druxt/core/routes'
import { decodeCookie } from '../../utils/session'

/**
 * A request path as a URL resolves it. Encoded slashes and dot segments are resolved.
 *
 * Undefined for a path that does not start with a slash, or does not parse.
 */
const resolvedPath = (path: string): string | undefined => {
  if (!path.startsWith('/')) return undefined
  try {
    const raw = path.split('?')[0]!.replace(/%2f/gi, '/').replace(/%5c/gi, '\\')
    // The path is put after a host, so a leading `//` cannot be read as a host.
    return new URL(`http://_${raw}`).pathname
  } catch {
    return undefined
  }
}

/** Whether a resolved path is at or below `DRUXT_API_BASE`. */
const inDruxtRoutes = (pathname: string): boolean => pathname === DRUXT_API_BASE || pathname.startsWith(`${DRUXT_API_BASE}/`)

/**
 * Whether a request is for a path below Druxt's own routes, under `DRUXT_API_BASE`.
 *
 * The proxy never sends such a request to Drupal, even when it proxies the namespace around those routes, such as
 * `/api/**`. A Druxt route takes its own methods. A request with another method, or for a path no Druxt route has,
 * would otherwise fall through to the proxy.
 *
 * @param path - The request's path and query.
 *
 * @example @lang ts
 * isDruxtRoute('/api/_druxt/auth/token') // true
 */
export const isDruxtRoute = (path: string): boolean => {
  const pathname = resolvedPath(path)
  return pathname !== undefined && inDruxtRoutes(pathname)
}

/**
 * Where the proxy sends a request.
 *
 * It is the same path and query on Drupal's base URL. That holds when the path is one of the proxied routes and is
 * not below Druxt's own routes.
 *
 * A route is a path, or ends in `/**` for the path and everything below it. It is written as the site configures it,
 * so a language prefix such as `français` matches the `fran%C3%A7ais` a browser sends.
 *
 * The path is compared as a URL would resolve it, with encoded slashes and dot segments resolved. So
 * `/jsonapi/%2e%2e/user/login` is not below `/jsonapi`, and a leading `//` is a path, never a host. Nitro's proxy
 * route rules did the same.
 *
 * @param path - The request's path and query.
 * @param baseUrl - Drupal's base URL, read at request time.
 * @param routes - The proxied routes.
 * @returns The URL on Drupal, or undefined when the path is not proxied.
 *
 * @example @lang ts
 * proxyTarget('/jsonapi/node/page?page[limit]=1', 'https://drupal.test', ['/jsonapi/**'])
 * // 'https://drupal.test/jsonapi/node/page?page[limit]=1'
 */
export const proxyTarget = (path: string, baseUrl: string, routes: readonly string[]): string | undefined => {
  const pathname = resolvedPath(path)
  if (pathname === undefined || inDruxtRoutes(pathname)) return undefined
  const matched = routes.some((route) => {
    const below = route.endsWith('/**')
    const written = below ? route.slice(0, -3) : route
    // The request's path is as a URL writes it, so the route's is too.
    const base = resolvedPath(written) ?? written
    return pathname === base || (below && pathname.startsWith(`${base}/`))
  })
  if (!matched) return undefined
  // The URL sent resolves the path's dot segments after Drupal's base path, so a path could leave it. It must resolve
  // to the base path with the checked path after it.
  let basePath: string
  try {
    basePath = trimEndSlashes(new URL(baseUrl).pathname)
  } catch {
    basePath = ''
  }
  if (basePath && resolvedPath(`${basePath}${path}`) !== `${basePath}${pathname}`) return undefined
  return `${trimEndSlashes(baseUrl)}${path}`
}

/**
 * A redirect's `Location` as the browser should follow it.
 *
 * A URL on Drupal's base URL becomes the same path on this site, which the proxy or the site answers. So does a path
 * from the root, such as `/cms/node/1`, below the base path of a Drupal that has one. Any other location is left as
 * Drupal sent it.
 *
 * On a site below a path, such as `/app/`, the moved path is below it too.
 *
 * @param location - The `Location` Drupal sent.
 * @param baseUrl - Drupal's base URL.
 * @param mount - The path the site is served below, its `app.baseURL`.
 *
 * @example @lang ts
 * proxyLocation('https://drupal.test/user/1?check_logged_in=1', 'https://drupal.test')
 * // '/user/1?check_logged_in=1'
 */
export const proxyLocation = (location: string, baseUrl: string, mount = ''): string => {
  const root = trimEndSlashes(mount)
  let base: URL
  let url: URL
  try {
    base = new URL(`${trimEndSlashes(baseUrl)}/`)
    url = new URL(location, base)
  } catch {
    return location
  }
  // A path from the root is Drupal's own. When Drupal or the site is below a path, it is not the path on this site.
  const rooted = (base.pathname !== '/' || root !== '') && /^\/(?![/\\])/.test(location)
  // Any other location is rewritten only when written as an absolute URL. A relative one also resolves on Drupal's
  // host here, but it is left as Drupal sent it.
  if (!rooted && !/^[a-z][a-z\d+.-]*:|^\/\//i.test(location)) return location
  if (url.origin !== base.origin || !(`${url.pathname}/`.startsWith(base.pathname))) return location
  // The path keeps one leading slash. A path such as `//elsewhere.test/x` on Drupal then stays on this site, and
  // does not name a host.
  return `${root}/${url.pathname.slice(base.pathname.length).replace(/^[/\\]+/, '')}${url.search}${url.hash}`
}

/** What the site knows about a request from its own connection, not from the request's headers. */
export interface ProxyClient {
  ip?: string
  host: string
  protocol: string
}

/** The headers for one hop that h3 leaves in a proxied request, in lower case. */
const HOP_HEADERS = ['te', 'trailer', 'proxy-authorization', 'proxy-authenticate', 'proxy-connection']

/**
 * The headers of Drupal's response that stop at the proxy.
 *
 * They are the headers for one hop: `Connection` and each header it names, and `Keep-Alive`, `Proxy-Authenticate`,
 * `Proxy-Connection`, `TE`, `Trailer`, `Transfer-Encoding` and `Upgrade`.
 *
 * @param connection - The response's `Connection` header.
 * @returns The names, in lower case.
 */
export const responseHopHeaders = (connection?: string | null): string[] =>
  [...new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', ...HOP_HEADERS, ...(connection || '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean)])]

/**
 * The headers to send Drupal.
 *
 * They are the request's own headers, with the forwarding headers replaced. A browser could forge those, so:
 *
 * - `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` are set from the site's own view of the request.
 * - Every other `X-Forwarded-*` header is dropped, such as `X-Forwarded-Port` and `X-Forwarded-Prefix`. So is
 *   `X-Real-IP`.
 * - `Forwarded` is dropped.
 *
 * Behind a front proxy the site trusts, `trustForwarded` changes this:
 *
 * - The inbound `X-Forwarded-For` chain is kept, and the client is added to it.
 * - The other `X-Forwarded-*` headers and `X-Real-IP` are kept.
 * - The caller passes the inbound host and protocol in `client`.
 * - `Forwarded` is still dropped.
 *
 * A header for this hop alone stops here, as a proxy's must. That is each header the request's `Connection` header
 * names, and `TE`, `Trailer`, `Proxy-Authorization`, `Proxy-Authenticate` and `Proxy-Connection`. h3 drops
 * `Connection` itself, `Keep-Alive`, `Transfer-Encoding` and `Upgrade` before the headers reach here.
 *
 * @param headers - The request's headers, as h3 passes them on to a proxy.
 * @param client - The client's address, and the host and protocol the site was reached on.
 * @param trustForwarded - Whether a trusted front proxy set the inbound forwarding headers.
 * @param connection - The request's `Connection` header, which h3 has dropped from `headers`.
 * @returns The headers, with lower-case names.
 *
 * @example @lang ts
 * forwardedHeaders({ 'x-forwarded-for': '1.2.3.4' }, { ip: '10.0.0.1', host: 'site.test', protocol: 'https' })
 * // { 'x-forwarded-for': '10.0.0.1', 'x-forwarded-host': 'site.test', 'x-forwarded-proto': 'https' }
 */
export const forwardedHeaders = (headers: Record<string, string | undefined>, client: ProxyClient, trustForwarded = false, connection?: string): Record<string, string> => {
  const sent: Record<string, string> = {}
  const hop = new Set([...HOP_HEADERS, ...(connection || '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean)])
  let chain: string | undefined
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    if (hop.has(name.toLowerCase())) continue
    if (/^x-forwarded-for$/i.test(name)) chain = value
    if (/^(?:x-forwarded-(?:for|host|proto)|forwarded)$/i.test(name)) continue
    if (!trustForwarded && /^(?:x-forwarded-.+|x-real-ip)$/i.test(name)) continue
    sent[name.toLowerCase()] = value
  }
  const chained = trustForwarded && chain?.trim() ? [chain.trim(), client.ip].filter(Boolean).join(', ') : client.ip
  if (chained) sent['x-forwarded-for'] = chained
  sent['x-forwarded-host'] = client.host
  sent['x-forwarded-proto'] = client.protocol
  return sent
}

/**
 * A host without its port.
 *
 * `site.test:3000` gives `site.test`, and `[::1]:3000` gives `[::1]`. A bare IPv6 address is returned as it is.
 *
 * @param host - A host, with or without a port.
 *
 * @example @lang ts
 * hostname('[::1]:3000') // '[::1]'
 */
export const hostname = (host: string): string => {
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1) || host
  // More than one colon means an IPv6 address without brackets, which has no port.
  if (host.indexOf(':') !== host.lastIndexOf(':')) return host
  return host.replace(/:\d*$/, '')
}

/**
 * A `Set-Cookie` header with its `Domain` moved from Drupal's host to the site's host.
 *
 * Drupal's host is matched with or without a leading dot, and in any case. Any other domain is left as it is.
 *
 * A `Path` at or below Drupal's base path is moved to the same path on the site, so `/cms` becomes `/`. The browser
 * asks the site for `/jsonapi`, and would never send back a cookie for `/cms`. On a site below a path, such as
 * `/app/`, the moved path is below it too. Any other path is left as it is.
 *
 * @param cookie - One `Set-Cookie` header.
 * @param backend - Drupal's host name.
 * @param site - The site's host name.
 * @param basePath - The path of Drupal's base URL, such as `/cms`. Empty or `/` when Drupal is at the root.
 * @param mount - The path the site is served below, its `app.baseURL`.
 *
 * @example @lang ts
 * proxyCookie('s=1; Domain=.Drupal.test; Path=/', 'drupal.test', 'site.test')
 * // 's=1; Domain=site.test; Path=/'
 */
export const proxyCookie = (cookie: string, backend: string, site: string, basePath = '', mount = ''): string => {
  const base = trimEndSlashes(basePath)
  const root = trimEndSlashes(mount)
  return cookie
    .replace(/(;\s*domain=)([^;]*)/gi, (match, prefix: string, domain: string) =>
      domain.trim().replace(/^\./, '').toLowerCase() === backend.toLowerCase() ? `${prefix}${site}` : match)
    .replace(/(;\s*path=)([^;]*)/gi, (match, prefix: string, value: string) => {
      const path = value.trim()
      if (!path.startsWith('/') || !`${path}/`.startsWith(`${base}/`)) return match
      const below = path.slice(base.length)
      return `${prefix}${`${root}${below === '/' ? '' : below}` || '/'}`
    })
}

/** The part of Node's response that a body is written through. */
export interface ProxyBodyResponse {
  destroyed: boolean
  write: (chunk: Uint8Array) => boolean
  end: () => unknown
  once: (name: 'drain' | 'close', listener: () => void) => unknown
  off: (name: 'drain' | 'close', listener: () => void) => unknown
}

/**
 * Writes Drupal's response body to the browser, no faster than the browser takes it, and ends the response.
 *
 * When a write says the response's buffer is full, the next chunk is not read until it has drained. So a large file
 * from a fast Drupal is not queued in memory for a slow browser. h3's `sendProxy()` writes every chunk at once.
 *
 * When the browser goes away, the rest of the body is not read, and Drupal's response is cancelled.
 *
 * @param res - Node's response. Its status and headers are already set.
 * @param body - Drupal's response body, if it has one.
 */
export const sendProxyBody = async (res: ProxyBodyResponse, body?: AsyncIterable<Uint8Array> | null): Promise<void> => {
  for await (const chunk of body || []) {
    if (res.destroyed) break
    if (res.write(chunk)) continue
    // Waits for the buffer to drain, or for the browser to go away, whichever is first.
    await new Promise<void>((resolve) => {
      const done = () => {
        res.off('drain', done)
        res.off('close', done)
        resolve()
      }
      res.once('drain', done)
      res.once('close', done)
    })
  }
  res.end()
}

/** The prefix of the cookies Druxt keeps a session in. Only the site reads them. */
const SESSION_COOKIE = /^druxt\.auth\./

/**
 * Whether one cookie of a `Cookie` header is Drupal's session cookie.
 *
 * It uses the cache's test for one: Drupal's `S?SESS<hash>` name, or the site's `cache.sessionCookie` pattern in its
 * place. That test counts Druxt's own cookies too, so the caller takes those out first.
 */
const isDrupalSessionCookie = (part: string, sessionCookie?: string): boolean =>
  headersHaveCredentials({ cookie: part }, sessionCookie || undefined)

/**
 * The headers to send Drupal for the browser's session.
 *
 * Cookies:
 *
 * - Of the browser's cookies, only Drupal's own session cookie goes.
 * - The site's other cookies never reach Drupal, such as nuxt-auth-utils' `nuxt-session`. Nor do Druxt's session
 *   cookies, which are the site's.
 * - No `Cookie` header goes when no cookie is Drupal's.
 *
 * The access token:
 *
 * - When the site's server holds the session, its access token goes as the `Authorization` header. So the browser
 *   never holds the token.
 * - A request that sent its own `Authorization` keeps it.
 * - A request sent with `X-Druxt-Auth: none` gets no access token from the session. A request made without auth is
 *   sent that way. Drupal's own session cookie is the browser's, and is passed on as in every mode.
 * - `X-Druxt-Auth` is not passed on.
 * - A token cookie that does not decode, such as a bare `%`, is no token.
 *
 * @param headers - The headers to send, lower-cased, as `forwardedHeaders()` gives them.
 * @param session - Whether the site's server holds the session.
 * @param sessionCookie - The site's pattern for Drupal's session cookie name, `cache.sessionCookie`, if it set one.
 *
 * @example @lang ts
 * sessionHeaders({ cookie: 'druxt.auth.access_token=abc; SESS1=x; theme=dark' }, true)
 * // { cookie: 'SESS1=x', authorization: 'Bearer abc' }
 */
export const sessionHeaders = (headers: Record<string, string>, session: boolean, sessionCookie?: string): Record<string, string> => {
  const { cookie, 'x-druxt-auth': ask, ...rest } = headers
  let token: string | undefined
  const kept = (cookie || '').split(';').map((part) => part.trim()).filter((part) => {
    if (!part) return false
    const name = part.slice(0, part.indexOf('=') >>> 0).trim()
    if (SESSION_COOKIE.test(name)) {
      // A token that does not decode is no token. The request goes on without one.
      if (name === 'druxt.auth.access_token') token = decodeCookie(part.slice(part.indexOf('=') + 1))
      return false
    }
    return isDrupalSessionCookie(part, sessionCookie)
  })
  const sent: Record<string, string> = { ...(kept.length ? { cookie: kept.join('; ') } : {}), ...rest }
  if (session && token && ask !== 'none' && !Object.keys(rest).includes('authorization')) sent.authorization = `Bearer ${token}`
  return sent
}

/**
 * What a write through the proxy makes stale in the content cache.
 *
 * It returns a test of a URL the server cache keeps. The caller uses it after a successful `POST`, `PATCH` or `DELETE`
 * to a JSON:API resource. These entries are stale:
 *
 * - The resource's own documents, under every language prefix and query.
 * - The collections of its type, which may list it.
 * - Every JSON:API Views result. A Views result names no entity, and may list it.
 * - The route lookups, as a save can change an alias.
 *
 * Another resource's document stays. A write elsewhere, such as the token route, makes nothing stale. Caches on
 * other processes are Purge's job.
 *
 * The entries of every connection are tested, whatever their host. Two base URLs can be one Drupal's, as with a site
 * that has a domain for each section. An entry dropped without need is read again.
 *
 * The path is read as a URL resolves it, as Drupal gets it. So `/jsonapi/node/recipe/./<uuid>` is a write to that
 * recipe.
 *
 * @param path - The written path on the site, such as `/es/jsonapi/node/recipe/<uuid>`.
 * @param endpoint - The JSON:API endpoint, `/jsonapi`.
 * @returns The test, or undefined when the path is no JSON:API resource.
 *
 * @example @lang ts
 * const stale = writtenResource('/jsonapi/node/recipe/8aa2ce58-4b7f-4190-8c3d-e81b567efe85', '/jsonapi')
 * stale('https://drupal.example.com/jsonapi/node/recipe?page[limit]=10') // true
 */
export const writtenResource = (path: string, endpoint: string): ((url: string) => boolean) | undefined => {
  const pathname = resolvedPath(path) ?? ''
  const at = pathname.indexOf(`${endpoint}/`)
  if (at < 0) return undefined
  const [entity, bundle, id] = pathname.slice(at + endpoint.length + 1).split('/')
  if (!entity || !bundle) return undefined
  const collection = `${endpoint}/${entity}/${bundle}`
  return (url) => {
    // The kept URL's path as a URL resolves it, which is how Drupal read it. A dot segment in it names nothing.
    let stored: string
    try {
      stored = new URL(url, 'http://druxt.invalid').pathname
    } catch {
      stored = url.split(/[?#]/)[0] || ''
    }
    // A Views result names no entity, so any write may change any listing. Every Views result goes, and so does
    // every route lookup.
    if (stored.includes('/router/translate-path') || stored.includes(`${endpoint}/views/`)) return true
    if (id && url.includes(id)) return true
    // A response read with an include may hold the written resource in its `included`, which no URL names.
    if (id && new URLSearchParams((url.split('#')[0] || '').split('?')[1] || '').has('include')) return true
    // The type's collections go, under any prefix, with or without a trailing slash: the client keeps one in a URL,
    // and Drupal reads the path without it. Another resource's document stays.
    return trimEndSlashes(stored).endsWith(collection)
  }
}
