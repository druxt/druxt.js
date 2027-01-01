import { appendResponseHeader, createError, defineEventHandler, getProxyRequestHeaders, getRequestHeader, getRequestHost, getRequestIP, getRequestProtocol, getRequestWebStream, getResponseHeader, getResponseHeaders, removeResponseHeader, sendProxy, sendRedirect, setResponseHeader } from 'h3'
import type { H3Event } from 'h3'
import routes from '#druxt/proxy-routes'
import { useRuntimeConfig } from '#imports'
import type { DruxtPrivateConfig } from '../../types'
import { forgetHttpCache, normalEndpoint } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'
import { fileHeaders, forwardedHeaders, hostname, isDruxtRoute, isSessionFormPost, proxyCookie, proxyLocation, proxyTarget, requestPath, responseHopHeaders, sendProxyBody, sentPath, sessionHeaders, takesNoToken, withoutToken, writtenResource } from '../utils/proxy'
import { holdsSession } from '../utils/session'
import { shownFetch } from '../utils/shownFetch'

/** The methods that send a body. Their body is streamed to Drupal. */
const payloadMethods = new Set(['PATCH', 'POST', 'PUT', 'DELETE'])

/**
 * The proxy to Drupal, for the paths the modules register with `addDruxtProxy()`.
 *
 * Those paths are the JSON:API under each language prefix, the files directory, the token and userinfo routes, and
 * the router's translate-path. `auth.credentials` adds Drupal's authorize step, and `auth.sessionProxy` its session
 * routes.
 *
 * The base URL is read from the runtime config for each request. So a build pointed at another Drupal with
 * `NUXT_PUBLIC_DRUXT_BASE_URL` sends the browser's requests to the same Drupal as the server's.
 *
 * The request:
 *
 * - The method and the headers pass through. The body streams through unbuffered.
 * - `Host`, `Accept` and `Accept-Encoding` are not passed, as with Nitro's proxy route rules. So Drupal sees its own
 *   host.
 * - A header for the hop to the site stops at the site. That is `Connection`, each header it names, and the
 *   hop-by-hop headers such as `TE` and `Proxy-Authorization`.
 * - Forwarding headers the browser sent are dropped. `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto`
 *   are set from the site's own view of the request.
 * - The private `druxt.proxy.trustForwarded` is for a front proxy that sets the forwarding headers. With it, the
 *   client is added to the inbound `X-Forwarded-For` chain, and the inbound host and protocol pass on.
 * - A `POST` to `/user/login`, `/user/logout` or `/user/password` without a `_format` query answers a 303 to the same
 *   path, and never reaches Drupal. It is the login form's post, sent before the page's scripts load.
 * - Each decision about the path reads the path Drupal is sent, with its dot segments resolved, as `sentPath()`
 *   gives it.
 * - A path below Druxt's own routes, `/api/_druxt`, answers 404 and never reaches Drupal. Without this, a request
 *   with a method its route does not take would fall through to a proxy at `/api/**`.
 *
 * Credentials:
 *
 * - Of the browser's cookies, only Drupal's session cookie goes to Drupal. It is found by the cache's pattern for
 *   its name, or by the site's `cache.sessionCookie`. No `Cookie` header goes when there is none.
 * - A request sent with `X-Druxt-Auth: none` goes without that cookie too, so Drupal answers it as an anonymous
 *   visitor's, unless it has an `Authorization` header of its own. `/oauth/token`, `/oauth/authorize` and Drupal's
 *   session routes keep the cookie.
 * - A request with the browser's own access token goes without that cookie, unless it has an `X-CSRF-Token` header. The
 *   routes named above keep the cookie here too.
 * - When the site's server holds the session, its access token goes as the `Authorization` header. It does not when
 *   the request sent its own, or asked for none with `X-Druxt-Auth: none`. Nor does it to `/oauth/token`,
 *   `/oauth/authorize`, or Drupal's session routes: `/user/login`, `/user/logout`, `/user/password` and
 *   `/session/token`.
 *
 * The response:
 *
 * - A redirect reaches the browser and is never followed here. A `Location` on Drupal's base URL is moved to this
 *   site.
 * - A cookie for Drupal's host is set for this site's host.
 * - A cookie for a path below Drupal's base path is set for the same path on this site.
 * - Below an `app.baseURL` such as `/app/`, a moved `Location` and a cookie's path are below it too.
 * - The response's encoding and length headers are recomputed.
 * - A header with the access token the proxy added in its value stays out, and so does such a cookie.
 * - A file of Drupal's gets `X-Content-Type-Options: nosniff`. One a browser opens as a document, such as HTML or an
 *   SVG, gets a `Content-Security-Policy` of `sandbox` as well, beside any policy the answer has.
 * - The rest come back as Drupal sent them.
 * - The body is written no faster than the browser takes it. So a large file is not queued in memory for a slow
 *   browser. When Drupal's body stops part way, the browser's connection is closed.
 * - A write that Drupal accepts, a `POST`, `PATCH` or `DELETE` to a JSON:API resource, drops entries from the
 *   content cache: those for that resource, its type's collections, every Views result and the route lookups. An
 *   anonymous render after an editor's save then reads the saved entity, in a listing too. Other processes' caches
 *   are Purge's job.
 *
 * The path sent on is the request's own, as the browser wrote it. So a language prefix reaches Drupal in the
 * spelling the request has, such as `fran%C3%A7ais`, and a `%23` in a prefix stays a `%23`.
 *
 * @param event - The request.
 * @param passOn - Whether a request the proxy does not take is passed on, with no answer. The proxy does that as a
 *   middleware, below a path the server's router cannot hold. As a route it answers such a request with an error.
 * @returns The proxied response, or nothing for a request that is passed on.
 */
export const proxyRequest = (event: H3Event, passOn = false) => {
  const baseUrl = String((useRuntimeConfig(event).public.druxt as { baseUrl?: string } | undefined)?.baseUrl || '')
  // Nitro takes the app's base URL off the path before this handler. So it goes back on what the browser follows.
  const mount = useRuntimeConfig(event).app?.baseURL || ''
  const path = requestPath(event.node.req.originalUrl, event.path, mount)
  if (passOn && (isDruxtRoute(path) || !proxyTarget(path, baseUrl, routes))) return undefined
  // A base URL that does not parse is the deployment's fault, not the request's, so the answer is a 502.
  let backend: string
  let basePath: string
  try {
    ({ hostname: backend, pathname: basePath } = new URL(baseUrl))
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway', message: 'The Drupal base URL is not a valid URL.' })
  }
  // Druxt's own routes belong to the site, whatever the method. None of their paths reaches Drupal.
  if (isDruxtRoute(path)) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  const target = proxyTarget(path, baseUrl, routes)
  if (!target) throw createError({ statusCode: 400, statusMessage: 'Bad Request' })
  // Every decision below reads the path Drupal is sent, with its dot segments resolved as fetch resolves them.
  const sent = sentPath(target, baseUrl)
  // A form's post to the login page, sent before its scripts load, goes back to the page and never to Drupal.
  if (isSessionFormPost(event.method, sent)) return sendRedirect(event, `${trimEndSlashes(mount)}${path}`, 303)

  // A front proxy's forwarding headers are trusted only when the deployment says so. A browser can send them too.
  const proxy = (useRuntimeConfig(event).druxt as Partial<DruxtPrivateConfig> | undefined)?.proxy
  const trust = proxy?.trustForwarded === true
  // The public host. It is the cookie domain too.
  const host = getRequestHost(event, { xForwardedHost: trust })
  // The session's access token is read from its httpOnly cookie and sent as the `Authorization` header, so the
  // browser never holds it. A token request gets none, as it carries no user's token. Nor does Drupal's authorize
  // step or one of its session routes, which read Drupal's own session cookie.
  // That is decided on the path Drupal is sent, in one spelling, so an encoded spelling of such a route is one too,
  // and so is a path whose dot segments lead to one.
  const noToken = takesNoToken(sent)
  const forwarded = forwardedHeaders(getProxyRequestHeaders(event), {
    ip: getRequestIP(event),
    host,
    protocol: getRequestProtocol(event, { xForwardedProto: trust }),
  }, trust, getRequestHeader(event, 'connection'))
  // Such a route reads Drupal's session cookie whoever asks. A signed-out client asks for no credentials on every
  // request, and that must not take the cookie off a sign-in or a sign-out.
  if (noToken) delete forwarded['x-druxt-auth']
  const headers = sessionHeaders(forwarded, holdsSession(event) && !noToken, proxy?.sessionCookie, noToken)
  // The token the proxy added, if it did. A request's own `Authorization` header is one the browser has.
  const added = headers.authorization !== getRequestHeader(event, 'authorization') ? headers.authorization?.replace(/^Bearer /, '') : undefined
  const stream = payloadMethods.has(event.method)
  const site = hostname(host)
  return sendProxy(event, target, {
    fetch: shownFetch as typeof fetch,
    fetchOptions: {
      method: event.method,
      headers,
      redirect: 'manual',
      ...(stream ? { body: getRequestWebStream(event), duplex: 'half' } : {}),
    } as RequestInit,
    onResponse: async (event, response) => {
      if (stream && response.ok) {
        // The endpoint can be set at runtime, as it is typed. It is read in the one spelling the build writes.
        const stale = writtenResource(sent, normalEndpoint((useRuntimeConfig(event).public.druxt as { endpoint?: string } | undefined)?.endpoint))
        if (stale) forgetHttpCache('content', stale)
      }
      // A header for the hop from Drupal stops here. h3 has copied each one to the response by now.
      for (const name of responseHopHeaders(response.headers.get('connection'))) removeResponseHeader(event, name)
      if (added) {
        for (const [name, value] of Object.entries(getResponseHeaders(event))) {
          const kept = value === undefined ? undefined : withoutToken(value, added)
          if (kept === undefined) removeResponseHeader(event, name)
          else if (kept !== value) setResponseHeader(event, name, kept)
        }
      }
      // The `Location` is read from the response as it stands, so one that was just removed stays out.
      const location = getResponseHeader(event, 'location')
      if (location) setResponseHeader(event, 'location', proxyLocation(String(location), baseUrl, mount))
      const cookies = getResponseHeader(event, 'set-cookie')
      if (cookies) setResponseHeader(event, 'set-cookie', (Array.isArray(cookies) ? cookies : [String(cookies)]).map((cookie) => proxyCookie(cookie, backend, site, basePath, mount)))
      // A file of Drupal's is on the site's own origin here. A policy it has already stays, as a browser keeps to both.
      const { 'content-security-policy': policy, ...fixed } = fileHeaders(sent, response.headers.get('content-type'))
      for (const [name, value] of Object.entries(fixed)) setResponseHeader(event, name, value)
      if (policy) appendResponseHeader(event, 'content-security-policy', policy)
      // The headers are final by now. h3 would write the body without waiting for the browser. So the body is written
      // and the response ended here, and h3 then sends nothing more.
      await sendProxyBody(event.node.res, response.body as AsyncIterable<Uint8Array> | null)
    },
  })
}

export default defineEventHandler((event) => proxyRequest(event))
