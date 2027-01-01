import { encodePrefix, headersHaveCredentials } from '@druxt/client'
import { DRUXT_API_BASE, trimEndSlashes } from '@druxt/core/routes'
import { decodeCookie } from '../../utils/session'

/**
 * A request path as a URL resolves it. Encoded slashes and dot segments are resolved.
 *
 * Each segment is in one spelling, decoded and then percent-encoded. A request and a route can write one path in more
 * than one: `fran%c3%a7ais`, `fran%C3%A7ais` and `français` are one segment, and so are `%65s` and `es`.
 *
 * Undefined for a path that does not start with a slash, or does not parse.
 */
const resolvedPath = (path: string): string | undefined => {
  if (!path.startsWith('/')) return undefined
  try {
    // An encoded slash and a backslash, encoded or not, are read as a slash, as a URL reads them.
    const raw = path.split('?')[0]!.replace(/%2f/gi, '/').replace(/%5c/gi, '\\').replace(/\\/g, '/')
    const spelled = raw.split('/').map(encodePrefix).join('/')
    // The path is put after a host, so a leading `//` cannot be read as a host.
    return new URL(`http://_${spelled}`).pathname
  } catch {
    return undefined
  }
}

/**
 * Gets the request's own path and query, below the app's base URL, as the browser wrote them.
 *
 * h3 decodes the path it routes by. A decoded `#` or `?` would end the path the proxy sends on, and a prefix Drupal
 * wrote percent-encoded would be sent in another spelling. So the proxy reads the request's own URL.
 *
 * @param original - The request's own URL, `event.node.req.originalUrl`.
 * @param routed - The path the server routed by, `event.path`. It is used without a URL of the request's own, and for
 *   one that is not below the base URL.
 * @param base - The app's base URL, such as `/app/`.
 * @returns The path and query.
 *
 * @example @lang ts
 * requestPath('/app/fran%C3%A7ais/jsonapi/node/page', '/français/jsonapi/node/page', '/app/')
 * // '/fran%C3%A7ais/jsonapi/node/page'
 */
export const requestPath = (original: string | undefined, routed: string, base = ''): string => {
  if (!original || !original.startsWith('/')) return routed
  const mount = trimEndSlashes(base)
  if (!mount) return original
  const rest = original.slice(mount.length)
  if (!original.startsWith(mount) || !/^(?:$|[/?])/.test(rest)) return routed
  return rest.startsWith('/') ? rest : `/${rest}`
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
 * Whether a path holds a character that the URL parser reads as its own, so fetch would ask for another path.
 *
 * It ends the path at a `#`, takes out a tab or a line break anywhere, and takes a space or a control character off the
 * end. A browser percent-encodes each of them, or never sends it, so only a request written by hand has one.
 */
const rereadByUrl = (path: string): boolean => /[#\t\n\r]/.test(path) || path.charCodeAt(path.length - 1) <= 0x20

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
 * A path with a raw `#`, tab or line break, or a space at its end, is never proxied. fetch would ask for another path
 * than the one compared.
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
  if (rereadByUrl(path)) return undefined
  const pathname = resolvedPath(path)
  if (pathname === undefined || inDruxtRoutes(pathname)) return undefined
  const matched = routes.some((route) => {
    const below = route.endsWith('/**')
    const written = below ? route.slice(0, -3) : route
    // The request's path is as a URL writes it, so the route's is too. A route is a path alone: a `?` or a `#` in it
    // is part of a language prefix, and never starts a query or a fragment.
    const base = resolvedPath(written.replace(/\?/g, '%3F').replace(/#/g, '%23')) ?? written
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
  if (basePath && resolvedPath(`${basePath}${path}`) !== resolvedPath(`${basePath}${pathname}`)) return undefined
  return `${trimEndSlashes(baseUrl)}${path}`
}

/**
 * The path and query Drupal is sent, below its base path, in the one spelling the proxy decides by.
 *
 * fetch resolves the dot segments of the URL it is given, so a request for `/jsonapi/../oauth/authorize` reaches
 * Drupal's `/oauth/authorize`. Each decision about a request reads this path, never the request's own: which token
 * goes, whether a write makes the cache stale, and whether a form's post is turned back. Each segment is spelled as
 * `resolvedPath()` spells it, so an encoded and a plain spelling of one segment are one.
 *
 * @param target - The URL on Drupal, from `proxyTarget()`.
 * @param baseUrl - Drupal's base URL.
 * @returns The path and query.
 *
 * @example @lang ts
 * sentPath('https://drupal.test/jsonapi/../oauth/authorize?response_type=code', 'https://drupal.test')
 * // '/oauth/authorize?response_type=code'
 */
export const sentPath = (target: string, baseUrl: string): string => {
  const url = new URL(target)
  let basePath: string
  try {
    basePath = trimEndSlashes(new URL(baseUrl).pathname)
  } catch {
    basePath = ''
  }
  const below = basePath && url.pathname.startsWith(`${basePath}/`) ? url.pathname.slice(basePath.length) : url.pathname
  return `${resolvedPath(below) ?? below}${url.search}`
}

/** Drupal's session routes the proxy takes for a `POST` alone. Drupal's JSON routes at those paths need a `_format`. */
const SESSION_POSTS = new Set(['/user/login', '/user/logout', '/user/password'])

/**
 * Whether a request is a form's post to one of Drupal's session paths, which the proxy turns back to the site's page.
 *
 * Druxt's login page is at `/user/login`, and its form is sent there when the visitor submits before the page's
 * scripts load. Drupal's JSON login, logout and password routes take a `POST` with a `_format` query, such as
 * `?_format=json`, which a site's own code sends. A `POST` without one could only reach Drupal's own forms, with the
 * visitor's password, so it is never proxied.
 *
 * @param method - The request's method.
 * @param sent - The path and query Drupal would be sent, from `sentPath()`.
 *
 * @example @lang ts
 * isSessionFormPost('POST', '/user/login') // true
 * isSessionFormPost('POST', '/user/login?_format=json') // false
 */
export const isSessionFormPost = (method: string, sent: string): boolean => {
  if (method.toUpperCase() !== 'POST') return false
  const [pathname = '', query = ''] = sent.split('?')
  return SESSION_POSTS.has(trimEndSlashes(pathname) || '/') && !new URLSearchParams(query).has('_format')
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
 * A response header without the access token the proxy sent with the request.
 *
 * The browser does not have that token, so it is given no value with the token in it. Of a header with several
 * values, such as `Set-Cookie`, the others stay.
 *
 * @param value - The header's value, or its values.
 * @param token - The token the proxy added.
 * @returns The value, or undefined when none is left.
 *
 * @example @lang ts
 * withoutToken(['a=abc', 'theme=dark'], 'abc') // ['theme=dark']
 * withoutToken('Bearer abc', 'abc') // undefined
 */
export const withoutToken = <T extends string | string[] | number>(value: T, token: string): T | undefined => {
  if (!Array.isArray(value)) return String(value).includes(token) ? undefined : value
  const kept = value.filter((item) => !item.includes(token))
  return kept.length ? kept as T : undefined
}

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
  headersSent: boolean
  write: (chunk: Uint8Array) => boolean
  end: () => unknown
  destroy: () => unknown
  once: (name: 'drain' | 'close', listener: () => void) => unknown
  off: (name: 'drain' | 'close', listener: () => void) => unknown
}

/** Waits for the response's buffer to drain, or for the browser to go away, whichever is first. */
const drained = (res: ProxyBodyResponse) => new Promise<void>((resolve) => {
  const done = () => {
    res.off('drain', done)
    res.off('close', done)
    resolve()
  }
  res.once('drain', done)
  res.once('close', done)
})

/** Writes a body through the response, each chunk once the browser has taken the last. It does not end the response. */
const writeBody = async (res: ProxyBodyResponse, body?: AsyncIterable<Uint8Array> | null): Promise<void> => {
  const stream = body as (AsyncIterable<Uint8Array> & { getReader?: () => ReadableStreamDefaultReader<Uint8Array> }) | null | undefined
  if (typeof stream?.getReader === 'function') {
    // A read can wait on Drupal for as long as Drupal pauses. Cancelling the reader when the browser goes away ends
    // that read at once, and cancels Drupal's response.
    const reader = stream.getReader()
    const cancel = () => { reader.cancel().catch(() => {}) }
    res.once('close', cancel)
    try {
      while (!res.destroyed) {
        const { done, value } = await reader.read()
        if (done || res.destroyed) break
        if (!res.write(value)) await drained(res)
      }
      if (res.destroyed) await reader.cancel()
    }
    finally {
      res.off('close', cancel)
    }
    return
  }
  for await (const chunk of body || []) {
    if (res.destroyed) break
    if (!res.write(chunk)) await drained(res)
  }
}

/**
 * Writes Drupal's response body to the browser, no faster than the browser takes it, and ends the response.
 *
 * When a write says the response's buffer is full, the next chunk is not read until it has drained. So a large file
 * from a fast Drupal is not queued in memory for a slow browser. h3's `sendProxy()` writes every chunk at once.
 *
 * When the browser goes away, the rest of the body is not read, and Drupal's response is cancelled, even while a
 * read waits for Drupal's next chunk.
 *
 * When Drupal's body stops part way, the browser's connection is closed. The status has been sent by then, so that is
 * what tells the browser that the body is not whole.
 *
 * @param res - Node's response. Its status and headers are already set.
 * @param body - Drupal's response body, if it has one.
 * @throws The body's error, when nothing has been sent yet. The server then answers with an error page.
 */
export const sendProxyBody = async (res: ProxyBodyResponse, body?: AsyncIterable<Uint8Array> | null): Promise<void> => {
  try {
    await writeBody(res, body)
  } catch (error) {
    if (!res.headersSent) throw error
    res.destroy()
    return
  }
  res.end()
}

/**
 * Drupal's routes that a request is sent to with no access token: it asks for a token, or for the code of one, or it
 * is about Drupal's own session.
 */
const NO_TOKEN_ROUTES = ['/oauth/token', '/oauth/authorize', '/user/login', '/user/logout', '/user/password', '/session/token']

/**
 * Whether a proxied request goes to Drupal without the session's access token.
 *
 * A token request has no user's token. Drupal's authorize step reads Drupal's own session cookie: a token there
 * would have Drupal read the request as the token's, and a token Drupal no longer takes would refuse the sign-in.
 * Drupal's login, logout, password and CSRF token routes are about that same session, and take the cookie alone. So
 * does a path below one, such as `/user/logout/confirm`. A path that only starts like one is any other path.
 *
 * @param path - The request's path and query.
 *
 * @example @lang ts
 * takesNoToken('/oauth/authorize?response_type=code') // true
 */
export const takesNoToken = (path: string): boolean => {
  const pathname = path.split('?')[0]!
  return NO_TOKEN_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))
}

/** The prefix of the cookies Druxt keeps a session in. Only the site reads them. */
const SESSION_COOKIE = /^druxt\.auth\./

/**
 * Whether one cookie of a `Cookie` header is Drupal's session cookie.
 *
 * It uses the cache's test for one: Drupal's `S?SESS<hash>` name, or the site's `cache.sessionCookie` pattern in its
 * place. That test counts Druxt's own cookies too, so the caller takes those out first. It is given the cookie's name
 * alone, so a pattern such as `.*SESS.*` cannot run on into the value.
 */
const isDrupalSessionCookie = (name: string, sessionCookie?: string): boolean =>
  headersHaveCredentials({ cookie: `${name}=` }, sessionCookie || undefined)

/**
 * The headers to send Drupal for the browser's session.
 *
 * Cookies:
 *
 * - Of the browser's cookies, only Drupal's own session cookie goes, or each cookie whose name the site's
 *   `cache.sessionCookie` pattern matches.
 * - The site's other cookies never reach Drupal, such as nuxt-auth-utils' `nuxt-session`, unless that pattern
 *   matches them. Druxt's session cookies, which are the site's, never do.
 * - No `Cookie` header goes when no cookie is Drupal's.
 * - None goes with a request sent with `X-Druxt-Auth: none`. Drupal then answers it as an anonymous visitor's, unless
 *   the request has an `Authorization` header of its own, which is passed on.
 *
 * The access token:
 *
 * - When the site's server holds the session, its access token goes as the `Authorization` header. So the browser
 *   never holds the token. Drupal's session cookie then stays off the request: the token says who asks, and Drupal
 *   refuses a write that brings a session cookie without its CSRF token.
 * - A request that sent its own `Authorization` keeps it.
 * - When that is the browser's own access token, which its cookie holds too, Drupal's session cookie stays off as well.
 *   A request with an `X-CSRF-Token` keeps the cookie, as Drupal takes its write. So does a route that reads the cookie.
 * - A request sent with `X-Druxt-Auth: none` gets no access token from the session. A request made without auth is
 *   sent that way.
 * - `X-Druxt-Auth` is not passed on.
 * - A token cookie that does not decode, such as a bare `%`, is no token.
 *
 * @param headers - The headers to send, lower-cased, as `forwardedHeaders()` gives them.
 * @param session - Whether the site's server holds the session.
 * @param sessionCookie - The site's pattern for Drupal's session cookie name, `cache.sessionCookie`, if it set one.
 * @param readsCookie - Whether the request is for a route that reads Drupal's session cookie, as `takesNoToken()` says.
 *
 * @example @lang ts
 * sessionHeaders({ cookie: 'druxt.auth.access_token=abc; SESS1=x; theme=dark' }, true)
 * // { authorization: 'Bearer abc' }
 * sessionHeaders({ cookie: 'druxt.auth.access_token=abc; SESS1=x; theme=dark', 'x-druxt-auth': 'none' }, true)
 * // {}
 */
export const sessionHeaders = (headers: Record<string, string>, session: boolean, sessionCookie?: string, readsCookie = false): Record<string, string> => {
  const { cookie, 'x-druxt-auth': ask, ...rest } = headers
  // The request asks for none of the session's credentials. Drupal's session cookie would sign it in as the token
  // would. An `Authorization` header is the request's own, and stays.
  if (ask === 'none') return rest
  let token: string | undefined
  const kept = (cookie || '').split(';').map((part) => part.trim()).filter((part) => {
    if (!part) return false
    const name = part.slice(0, part.indexOf('=') >>> 0).trim()
    if (SESSION_COOKIE.test(name)) {
      // A token that does not decode is no token. The request goes on without one.
      if (name === 'druxt.auth.access_token') token = decodeCookie(part.slice(part.indexOf('=') + 1))
      return false
    }
    // A part with no `=` is no cookie.
    return part.includes('=') && isDrupalSessionCookie(name, sessionCookie)
  })
  // The token says who asks, so Drupal's session cookie stays off a request it goes on. Drupal asks a write for its
  // CSRF token whenever a session cookie comes with it, and would refuse every save.
  if (session && token && !Object.keys(rest).includes('authorization')) return { ...rest, authorization: `Bearer ${token}` }
  // The same goes for the token a browser holds and sends itself, unless the request brings the CSRF token too.
  const given = rest.authorization || ''
  const own = !!token && /^bearer /i.test(given) && given.slice('bearer '.length).trim() === token
  if (own && !readsCookie && !rest['x-csrf-token']) return rest
  return { ...(kept.length ? { cookie: kept.join('; ') } : {}), ...rest }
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
  // The endpoint is as the site wrote it, such as `/français`. The path is as a URL writes it, so the endpoint is too.
  const base = resolvedPath(endpoint) ?? endpoint
  const at = pathname.indexOf(`${base}/`)
  if (at < 0) return undefined
  const [entity, bundle, id] = pathname.slice(at + base.length + 1).split('/')
  if (!entity || !bundle) return undefined
  const collection = `${base}/${entity}/${bundle}`
  return (url) => {
    // The kept URL's path as a URL resolves it, which is how Drupal read it. A dot segment in it names nothing.
    let stored: string
    try {
      const { pathname: kept } = new URL(url, 'http://druxt.invalid')
      stored = resolvedPath(kept) ?? kept
    } catch {
      stored = url.split(/[?#]/)[0] || ''
    }
    // A Views result names no entity, so any write may change any listing. Every Views result goes, and so does
    // every route lookup.
    if (stored.includes('/router/translate-path') || stored.includes(`${base}/views/`)) return true
    if (id && url.includes(id)) return true
    // A response read with an include may hold the written resource in its `included`, which no URL names.
    if (id && new URLSearchParams((url.split('#')[0] || '').split('?')[1] || '').has('include')) return true
    // The type's collections go, under any prefix, with or without a trailing slash: the client keeps one in a URL,
    // and Drupal reads the path without it. Another resource's document stays.
    return trimEndSlashes(stored).endsWith(collection)
  }
}

/**
 * The `Content-Security-Policy` of a file that is another host's and is served from the site's own origin.
 *
 * An image in a page runs no script. A visitor who opens the file's URL gets it in a sandbox, so a script in an SVG
 * never runs with the site's cookies.
 */
export const FILE_POLICY = 'sandbox; default-src \'none\'; style-src \'unsafe-inline\''

/** The path of a file of Drupal's, in the public files of a site directory or in the private files. */
const FILE_PATH = /^\/(?:sites\/[^/]+\/files|system\/files)\//

/** The types a browser opens as a document of its own, where a script in it runs: HTML, and XML such as an SVG. */
const DOCUMENT_TYPE = /(?:^|,)\s*(?:text\/(?:html|xml|xsl)|application\/xml|[^\s;,]+\+xml)\s*(?:[;,]|$)/i

/**
 * The headers the proxy adds to a file of Drupal's.
 *
 * The browser takes the file's type as Drupal gives it, and never guesses another from its content. A file of a type
 * that opens as a document gets `FILE_POLICY` too. An image, a font, a PDF, a video or a download gets no policy, which
 * a browser's own viewer could refuse.
 *
 * @param sent - The path and query Drupal is sent, from `sentPath()`.
 * @param type - The `Content-Type` Drupal answered with, if any.
 * @returns The headers. Empty for a path that is no file's.
 *
 * @example @lang ts
 * fileHeaders('/sites/default/files/logo.png', 'image/png') // { 'x-content-type-options': 'nosniff' }
 */
export const fileHeaders = (sent: string, type?: string | null): Record<string, string> => {
  if (!FILE_PATH.test(sent.split('?')[0]!)) return {}
  return { 'x-content-type-options': 'nosniff', ...(DOCUMENT_TYPE.test(type || '') ? { 'content-security-policy': FILE_POLICY } : {}) }
}
