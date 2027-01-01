import { consola } from 'consola'
import { appendResponseHeader, createError, deleteCookie, getRequestHeader, getRequestHeaders, getRequestHost, getRequestIP, getRequestProtocol, removeResponseHeader, setCookie } from 'h3'
import type { H3Event } from 'h3'
import { AUTH_STORAGE_KEYS } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'
import { passSession, renewSession, watchSession } from '../../utils/refresh'
import { isDrupalPath } from '../../utils/session'
import { forwardedHeaders, hostname, proxyCookie, sessionHeaders } from './proxy'
import { forgetRedeemed } from './redeem'
import { clearSessionCookies, sessionConfig, sessionCookie, sessionCookieOptions } from './session'
import { shownFetch } from './shownFetch'

// A Drupal session, opened and closed by the site's server.
//
// Drupal's own pages read its session cookie and nothing else. A site that proxies those pages needs the session
// beside the tokens, and so does a sign-in that sends the visitor through Drupal's authorize step. druxt-auth 0.x
// opened the session from the browser, and kept the logout token where a script could read it. Here the server asks
// Drupal, relays Drupal's cookie to the browser, and keeps the logout token in a cookie of its own.

const logger = consola.withTag('druxt')

// Whether this process has warned of a request that names https while its front proxy is not trusted.
let warnedScheme = false

/**
 * Warns once when a Drupal session is opened for a request that names https in `X-Forwarded-Proto`, while
 * `proxy.trustForwarded` is off. Druxt then tells Drupal http, and Drupal names its session cookie for http. A page
 * proxy of the site's own that passes on the visitor's https names another cookie, and finds no session.
 *
 * @param event - The request.
 */
const warnUntrustedScheme = (event: H3Event): void => {
  if (warnedScheme || sessionConfig(event).trustForwarded) return
  if (!/^\s*https\s*(?:,|$)/i.test(getRequestHeader(event, 'x-forwarded-proto') || '')) return
  warnedScheme = true
  logger.warn('A Drupal session was opened for a request whose X-Forwarded-Proto names https, with druxt.proxy.trustForwarded off, so Drupal was told http. When TLS ends at a front proxy the site trusts, set druxt.proxy.trustForwarded, or a page proxy that passes on https finds no session.')
}

/** The cookie that keeps Drupal's logout token. It is httpOnly, and the proxy never sends it to Drupal. */
export const DRUPAL_LOGOUT_COOKIE = 'druxt.auth.logout_token'

// The logout tokens Drupal is being asked to end a browser's session with, each with whether a sign-in has replaced
// that session since. Kept in this process only, and for as long as Drupal takes to answer: with several processes, a
// sign-in that reaches another one is not seen.
const closing = new Map<string, Set<{ replaced: boolean }>>()

// The refreshes that Drupal is being asked for beside a Drupal session, by its logout token. Kept in this process only.
const refreshes = new Map<string, Set<Promise<unknown>>>()

/**
 * What tells the browser's session from every other browser's.
 *
 * It is the logout token of the Drupal session the site opened. A browser with none has the refresh token of its
 * session with the site, or the access token when it has no refresh token.
 *
 * @param event - The request.
 * @returns The key, or undefined for a browser with no session.
 */
const sessionKey = (event: H3Event): string | undefined =>
  [DRUPAL_LOGOUT_COOKIE, AUTH_STORAGE_KEYS.refreshToken, AUTH_STORAGE_KEYS.accessToken].map((name) => sessionCookie(event, name)).find(Boolean)

/** The paths of Drupal core's own routes. A `druxt.auth` option of the same name replaces one. */
const PATHS = {
  drupalLogin: '/user/login?_format=json',
  drupalLogout: '/user/logout?_format=json',
  passwordReset: '/user/password?_format=json',
  csrfToken: '/session/token',
  sessionLogout: undefined,
} as const

/** A Drupal session the server has just opened, before the browser is given it. */
export interface DrupalSession {
  /** The token Drupal's JSON logout wants. */
  logoutToken: string
  /** The `Set-Cookie` headers Drupal answered the login with. */
  cookies: string[]
  /** The session's cookie, as a `Cookie` header sends it. */
  cookie: string
}

/** Why no session was opened: the status and the body the route answers with. */
export interface DrupalSessionRefusal {
  status: number
  body: { error: string, message?: string }
}

/**
 * The URL of one of Drupal's routes, on Drupal's base URL.
 *
 * The request carries the visitor's session cookie, so it goes to Drupal alone. An option that names another host,
 * or no path, is refused with the option's name. Unset, the request would otherwise go to Drupal's front page, and
 * fail as a Drupal that cannot be reached.
 *
 * @param event - The request.
 * @param name - The option that names the route.
 * @throws A 500 that names the option, when it is not a path on Drupal.
 */
const drupalUrl = (event: H3Event, name: keyof typeof PATHS): string => {
  const { baseUrl, auth } = sessionConfig(event)
  const given = auth[name]
  const path = given === undefined || given === true ? PATHS[name] : given
  if (!isDrupalPath(path)) {
    throw createError({ statusCode: 500, statusMessage: `druxt.auth.${name} is not a path on Drupal.` })
  }
  return `${trimEndSlashes(baseUrl)}${path}`
}

/**
 * The headers of a request to Drupal for the visitor.
 *
 * They are what the proxy sends, so Drupal sees one visitor either way:
 *
 * - No `Host` is set, so Drupal sees its own host, and names its session cookie as it does for the proxy.
 * - The forwarding headers are set from the site's own view of the request. Drupal's flood control then counts the
 *   visitor's address, where it trusts the site's server as a proxy.
 * - Of the browser's cookies, only Drupal's own session cookie goes.
 *
 * @param event - The request.
 * @param cookie - The session to ask as, when it is not the one the browser sent.
 */
const drupalHeaders = (event: H3Event, cookie = getRequestHeader(event, 'cookie')): Record<string, string> => {
  const { trustForwarded: trust, sessionCookie: pattern } = sessionConfig(event)
  const inbound = Object.fromEntries(Object.entries(getRequestHeaders(event)).filter(([name]) => /^(?:x-forwarded-.+|x-real-ip)$/i.test(name)))
  const forwarded = forwardedHeaders(inbound, {
    ip: getRequestIP(event),
    host: getRequestHost(event, { xForwardedHost: trust }),
    protocol: getRequestProtocol(event, { xForwardedProto: trust }),
  }, trust)
  return { accept: 'application/json', ...sessionHeaders({ ...forwarded, ...(cookie ? { cookie } : {}) }, false, pattern) }
}

/**
 * Sets the cookies of one of Drupal's answers for the browser, on the site's host, as the proxy sets them.
 *
 * @param event - The request.
 * @param cookies - Drupal's `Set-Cookie` headers.
 */
const relayCookies = (event: H3Event, cookies: string[]): void => {
  if (!cookies.length) return
  const { baseUrl, trustForwarded, mount } = sessionConfig(event)
  const { hostname: backend, pathname: basePath } = new URL(baseUrl)
  const site = hostname(getRequestHost(event, { xForwardedHost: trustForwarded }))
  for (const cookie of cookies) appendResponseHeader(event, 'set-cookie', proxyCookie(cookie, backend, site, basePath, mount))
}

/** A name Drupal gives its session cookie. */
const DRUPAL_NAME = /^S?SESS/
/** A name a browser takes from a `Secure` cookie only: Drupal's own over https, or one with a prefix that says so. */
const SECURE_NAME = /^(?:SSESS|__(?:Secure|Host)-)/i

/**
 * Clears Drupal's session cookie from the browser, when Drupal did not.
 *
 * A browser tells cookies apart by name, domain and path, and it sends back the name alone. So the cookie is cleared
 * under each domain and path that `relayCookies()` or the proxy can have set it with:
 *
 * - The site's host alone, for a Drupal that names no domain, as on an address or a host with no dot.
 * - The site's host as the domain, which Drupal's own is written as.
 * - Each parent domain, for a Drupal whose `cookie_domain` is shared with the site. That one is passed on as it is. A
 *   browser ignores a domain that is a public suffix.
 * - The root path, and the path the site is served below.
 *
 * The cookie's name comes from the request. When the site's `cache.sessionCookie` pattern matches other cookies beside
 * one with Drupal's own name, only that one is cleared.
 *
 * @param event - The request.
 */
const clearDrupalCookie = (event: H3Event): void => {
  const { sessionCookie: pattern, trustForwarded, mount } = sessionConfig(event)
  const sent = sessionHeaders({ cookie: getRequestHeader(event, 'cookie') || '' }, false, pattern).cookie || ''
  const matched = [...new Set(sent.split('; ').filter(Boolean).map((part) => part.slice(0, part.indexOf('=')).trim()))]
  const own = matched.filter((name) => DRUPAL_NAME.test(name))
  const site = hostname(getRequestHost(event, { xForwardedHost: trustForwarded }))
  // An address has no parent domain, and a browser keeps a cookie for one under the host alone.
  const labels = /^[\d.]+$|:/.test(site) ? [] : site.split('.')
  const parents = labels.map((_label, index) => labels.slice(index).join('.')).filter((domain, index) => !index || domain.includes('.'))
  const options = sessionCookieOptions(event, true)
  for (const name of own.length ? own : matched) {
    const secure = options.secure || SECURE_NAME.test(name)
    for (const path of new Set(['/', trimEndSlashes(mount) || '/'])) {
      for (const domain of [undefined, ...parents]) deleteCookie(event, name, { ...options, path, secure, ...(domain ? { domain } : {}) })
    }
  }
}

/**
 * Follows the browser's session while Drupal is asked for a sign-in's login, or for the tokens beside a Drupal session:
 * a refresh, or a code's.
 *
 * A request that fails ends that session. By then a sign-in or a sign-out can have ended it already, or another tab's
 * refresh can have succeeded. The browser's cookies are then not the failed request's to change.
 *
 * A browser with no session has none to end. Any cookies it has by then are a newer sign-in's.
 *
 * @param event - The request.
 * @returns A function to call once, when Drupal has answered. It says whether the session is still the request's.
 */
export const watchDrupalSession = (event: H3Event): (() => boolean) => {
  const key = sessionKey(event)
  return key ? watchSession(key) : () => false
}

/**
 * Tells the requests that wait on Drupal that the browser's session is no longer theirs to end.
 *
 * @param event - The request that ended, replaced or refreshed the session.
 */
export const passDrupalSession = (event: H3Event): void => passSession(sessionKey(event))

/**
 * Has the requests that wait on Drupal follow the browser's session under the refresh token it has now.
 *
 * @param event - The refresh's request, with the refresh token it spent.
 * @param refreshToken - The one Drupal answered with.
 */
export const renewDrupalSession = (event: H3Event, refreshToken: string): void => renewSession(sessionKey(event), refreshToken)

/**
 * Has the browser's refreshes beside a Drupal session wait for each other, before a refused one ends that session.
 *
 * Tabs that send the same refresh token share one answer. A tab that has not seen the browser's newest tokens sends an
 * older one, and is refused. Its refusal can come first, while the other refresh goes on to keep the sign-in.
 *
 * @param event - The refresh's request.
 * @param asked - Settles once Drupal has answered this refresh, and its success has passed the session on.
 * @returns A function that waits for the browser's other refreshes, however they end, and for those that begin while it
 *   waits. With no logout token there is no Drupal session to end, and nothing to wait for.
 */
export const besideRefreshes = (event: H3Event, asked: Promise<unknown>): (() => Promise<void>) => {
  const token = sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  if (!token) return () => Promise.resolve()
  const running = refreshes.get(token) || new Set()
  refreshes.set(token, running.add(asked))
  const settled = () => {
    running.delete(asked)
    if (!running.size && refreshes.get(token) === running) refreshes.delete(token)
  }
  asked.then(settled, settled)
  return async () => {
    // The set is read again after each wait. Once it is empty, a refresh that begins has a set of its own.
    const others = () => [...refreshes.get(token) || []].filter((other) => other !== asked)
    for (let left = others(); left.length; left = others()) await Promise.allSettled(left)
  }
}

/** The answer for a Drupal session that is open already, and is not this site's to end. */
const inUse = (): DrupalSessionRefusal => ({
  status: 409,
  body: { error: 'session_in_use', message: 'A Drupal session is already open in this browser. Sign out of it before signing in with credentials.' },
})

/**
 * Starts a Drupal session through Drupal's JSON login.
 *
 * Drupal answers 403 when the browser has a session already. That session belongs to whoever left it there, so it
 * is reported, and never reused.
 *
 * The answer must have the account and a logout token. Anything else did not come from Drupal's login, such as a
 * page, and is no sign-in.
 *
 * @param event - The request.
 * @param credentials - The user name and the password.
 * @param credentials.name - The user name.
 * @param credentials.pass - The password.
 * @returns The session, `existing` for a session already open, or why Drupal opened none.
 */
const drupalLogin = async (event: H3Event, { name, pass }: { name: string, pass: string }): Promise<DrupalSession | 'existing' | DrupalSessionRefusal> => {
  const answer = await shownFetch(drupalUrl(event, 'drupalLogin'), {
    method: 'POST',
    headers: { ...drupalHeaders(event), 'content-type': 'application/json' },
    body: JSON.stringify({ name, pass }),
    // A redirect that keeps the method would send the password on to its target. None is followed.
    redirect: 'manual',
  })
  const data = await answer.json().catch(() => undefined) as { message?: unknown, current_user?: unknown, logout_token?: unknown } | undefined
  if (answer.status === 403 && /anonymous users/i.test(String(data?.message || ''))) return 'existing'
  // Drupal's own refusal: its status, and its message. The password is in neither.
  if (answer.status >= 400) {
    return { status: answer.status, body: { error: 'drupal_login_refused', ...(typeof data?.message === 'string' ? { message: data.message } : {}) } }
  }
  if (!answer.ok || !data?.current_user || typeof data.logout_token !== 'string' || !data.logout_token) {
    return { status: 502, body: { error: 'server_error', message: 'The Drupal login endpoint did not answer with a session.' } }
  }
  const cookies = answer.headers.getSetCookie()
  // The session's own cookie, for a request made as this session before the browser has it.
  const cookie = sessionHeaders({ cookie: cookies.map((line) => line.split(';')[0]!.trim()).join('; ') }, false, sessionConfig(event).sessionCookie).cookie || ''
  return { logoutToken: data.logout_token, cookies, cookie }
}

/**
 * Ends a Drupal session the site did not open, through a route of the site's own on Drupal.
 *
 * Drupal core has no such route: its JSON logout wants the token issued at login. A site that adds one names it
 * with `auth.sessionLogout`. The route is sent Drupal's CSRF token, read as the session it ends, in the header
 * core's own protection requires, and in the `token` query Drupal's JSON logout reads. So with the logout_token
 * module, whose route gives an open session that logout's token, Drupal's own JSON logout ends it.
 *
 * @param event - The request.
 * @returns Whether the route answered that the session is ended.
 */
const endForeignSession = async (event: H3Event): Promise<boolean> => {
  const { sessionLogout, sessionLogoutMethod, csrfToken } = sessionConfig(event).auth
  if (!sessionLogout) return false
  try {
    const headers = drupalHeaders(event)
    let url = drupalUrl(event, 'sessionLogout')
    if (csrfToken !== false && csrfToken !== null) {
      const answered = await fetch(drupalUrl(event, 'csrfToken'), { headers, redirect: 'manual' })
      if (!answered.ok) return false
      const token = (await answered.text()).trim()
      headers['x-csrf-token'] = token
      // A route protected as Drupal's JSON logout is reads the token from its `token` query, and one protected as
      // core's writes reads the header. So it goes in both, unless the path names a `token` of its own.
      const [path = '', query = ''] = url.split('?')
      const params = new URLSearchParams(query)
      if (!params.has('token')) {
        params.set('token', token)
        url = `${path}?${params}`
      }
    }
    const answer = await fetch(url, { method: String(sessionLogoutMethod || 'post').toUpperCase(), headers, redirect: 'manual' })
    if (!answer.ok) return false
    relayCookies(event, answer.headers.getSetCookie())
    return true
  } catch {
    return false
  }
}

/**
 * Whether Drupal's answer to a logout says that the session has ended.
 *
 * - Its JSON logout answers 204. A 2xx of another kind counts too, but no HTML page: a page is no answer to a logout.
 * - Its HTML logout answers with a 302 to the front page. The confirmation form it asks for instead is a 302 too, and
 *   leaves the session open. A redirect of the route itself, such as one to https, ended nothing either.
 * - A 403 is for a session that has gone, or for a token of another session.
 *
 * @param answer - Drupal's answer, with no redirect followed.
 * @param url - The URL Drupal was asked at. A `Location` can be a path from it, such as `logout/confirm`.
 */
const endsSession = (answer: Response, url: string): boolean => {
  if (answer.status === 302 || answer.status === 303) {
    try {
      const { pathname } = new URL(answer.headers.get('location') || '', url)
      return pathname !== new URL(url).pathname && !/\/logout\/confirm\/?$/.test(pathname)
    } catch {
      // A redirect to no address says nothing of the session.
      return false
    }
  }
  return answer.status === 403 || (answer.ok && !/html/i.test(answer.headers.get('content-type') || ''))
}

/**
 * Ends a Drupal session the site opened, with the logout token Drupal issued for it.
 *
 * Holding the token is what makes a session the site's to end. With no token, Drupal is asked nothing.
 *
 * The browser's cookies for the session are cleared whatever Drupal answers, so Drupal's own pages on the site do not
 * go on as the visitor who left it. When Drupal cannot be reached, or answers with an error or a page, it keeps the
 * session until it expires. An `auth.drupalLogout` that is no path asks Drupal nothing, and clears nothing.
 *
 * Drupal answers 403 for a session that has ended, and for a token of another session. That other one can be a
 * session the site did not open, so its cookie stays unless `signedOut` is set.
 *
 * Another sign-in in the browser can finish before Drupal answers. The browser's cookies are then that session's, so
 * the late answer changes none of them.
 *
 * @param event - The request.
 * @param opened - A session opened for this request, which the browser was never given. Without it, the session
 *   is the browser's: the one its cookies hold. Its cookies are then cleared too.
 * @param signedOut - Whether Drupal's cookie is cleared on a 403 too, for a visitor who is signed out all the same.
 * @returns Whether the session is now ended.
 * @throws A 500 that names `auth.drupalLogout`, when it is no path on Drupal and there is a session to end.
 */
export const closeDrupalSession = async (event: H3Event, opened?: DrupalSession, signedOut = false): Promise<boolean> => {
  const token = opened ? opened.logoutToken : sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  if (!opened) forgetRedeemed(event, token)
  // With no logout token, the caller ends the browser's session with the site alone.
  if (!token) {
    passDrupalSession(event)
    return false
  }
  // Resolved before the request: an option that names no path is the site's mistake, and says so.
  const url = drupalUrl(event, 'drupalLogout')
  let answer: Response | undefined
  const close = { replaced: false }
  if (!opened) passDrupalSession(event)
  if (!opened) closing.set(token, (closing.get(token) || new Set()).add(close))
  try {
    answer = await fetch(`${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: drupalHeaders(event, opened?.cookie),
      redirect: 'manual',
    })
  } catch {
    // Drupal could not be reached, so there is no answer.
  } finally {
    const closes = closing.get(token)
    closes?.delete(close)
    if (!closes?.size) closing.delete(token)
    // The cookies the route cleared as it began were the replaced session's too.
    if (close.replaced) removeResponseHeader(event, 'set-cookie')
  }
  const ended = !!answer && endsSession(answer, url)
  if (!opened && !close.replaced) {
    // Drupal clears its cookie itself with the 2xx that ends the session, and with no other answer for certain.
    if (answer?.status === 403 ? signedOut : !(ended && answer?.ok)) clearDrupalCookie(event)
    if (answer && ended) relayCookies(event, answer.headers.getSetCookie())
    deleteCookie(event, DRUPAL_LOGOUT_COOKIE, sessionCookieOptions(event, true))
  }
  return ended
}

/**
 * Ends the browser's Drupal session for a visitor who is signed out, whatever Drupal answers. A sign-in that ends the
 * session before it signs that visitor out too.
 *
 * Drupal is asked to end the session the site opened, as `closeDrupalSession()` asks it. When Drupal cannot be
 * reached, or answers with an error, the session's cookie and the logout token are cleared from the browser all the
 * same. Drupal's own pages on the site then do not go on as that visitor. Drupal keeps the session until it expires.
 *
 * With no logout token, the session is not one the site opened. Drupal is asked nothing, and its cookie stays.
 *
 * @param event - The request.
 * @returns Whether Drupal ended the session.
 * @throws A 500 that names `auth.drupalLogout`, when it is no path on Drupal and there is a session to end.
 */
export const endDrupalSession = (event: H3Event): Promise<boolean> => closeDrupalSession(event, undefined, true)

/**
 * Ends a session whose refresh failed: its cookies are cleared, and the Drupal session the site opened with it is
 * closed. Left open, that session would sign the next person at the browser in to Drupal's own pages as this one. So
 * its cookies are cleared too when Drupal does not close it.
 *
 * The token route and the server render both end one here. In a page whose headers are sent, no cookie can change, and
 * Drupal is asked all the same.
 *
 * @param event - The request.
 */
export const endSession = async (event: H3Event): Promise<void> => {
  if (!event.node.res?.headersSent) clearSessionCookies(event)
  forgetRedeemed(event, sessionCookie(event, AUTH_STORAGE_KEYS.refreshToken))
  // The build refuses an `auth.drupalLogout` that is no path. The session ends here with one set at runtime too.
  await endDrupalSession(event).catch(() => false)
}

/**
 * Logs that Drupal kept a session the site opened, at the request that should have ended it. Drupal's cookie and the
 * logout token are cleared from the browser by then.
 *
 * @param when - What the visitor did.
 */
const logLeftOpen = (when: 'sign-in' | 'sign-out'): void => {
  logger.error(`A Drupal session was left open at a ${when}: Drupal could not be reached, or did not close it. Its cookies are cleared from the browser.`)
}

/**
 * Ends the browser's Drupal session as `endDrupalSession()` does, for a visitor who signs out, or in over it. It never
 * fails the request, and logs when Drupal keeps the session.
 *
 * @param event - The request.
 * @param when - What the visitor did.
 */
export const endLastDrupalSession = async (event: H3Event, when: 'sign-in' | 'sign-out'): Promise<void> => {
  const opened = !!sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  try {
    if (!await endDrupalSession(event) && opened) logLeftOpen(when)
  } catch (error) {
    // An option that names no path asks Drupal nothing, and keeps the cookies.
    logger.error(`A Drupal session was left open at a ${when}: ${(error as Error).message} The next sign-in in that browser asks Drupal to close it.`)
  }
}

/**
 * Asks Drupal for the session of a sign-in, and ends the one before when Drupal fails to answer.
 *
 * A request that never reaches Drupal, or an answer with a server error, says nothing of the session the site opened
 * for the sign-in before. That sign-in is over all the same, so its Drupal session ends with it.
 *
 * Another sign-in in the browser can finish before the request fails. The browser's cookies are then that one's, so
 * this one changes none of them.
 *
 * @param event - The request.
 * @param credentials - The user name and the password.
 * @param credentials.name - The user name.
 * @param credentials.pass - The password.
 * @returns What `drupalLogin()` returns.
 * @throws What the request failed with, when Drupal can't be reached.
 */
const firstLogin = async (event: H3Event, credentials: { name: string, pass: string }): ReturnType<typeof drupalLogin> => {
  const watched = watchDrupalSession(event)
  let failed = true
  try {
    const answer = await drupalLogin(event, credentials)
    failed = typeof answer === 'object' && 'status' in answer && answer.status >= 500
    return answer
  } finally {
    const own = watched()
    // With no logout token, the answer leaves nothing of the session the browser had, whatever Drupal said.
    if (own && !sessionCookie(event, DRUPAL_LOGOUT_COOKIE)) passDrupalSession(event)
    if (failed && own) await endLastDrupalSession(event, 'sign-in')
    // The cookies the route cleared as it began were the replaced session's too.
    else if (failed) removeResponseHeader(event, 'set-cookie')
  }
}

/**
 * Opens a Drupal session with a user name and password, and refuses one that is not the site's own.
 *
 * Drupal refuses a second sign-in while a session is open, and that session may be another person's. One the site
 * opened is a sign-in the visitor left, so it is ended and the sign-in made again. When Drupal does not end it, its
 * cookies are cleared from the browser, and the next sign-in can open its own. Any other is ended only through the
 * site's own `auth.sessionLogout` route. Without one it stands, and the sign-in is refused. Carrying on would
 * sign the visitor in as whoever left it: on a shared browser, one person as another.
 *
 * When Drupal can't be reached for the login, or fails to answer it, a session the site opened before is ended too, as
 * `endLastDrupalSession()` ends one.
 *
 * The browser is given nothing yet. `keepDrupalSession()` gives it the session, once the sign-in it is for has
 * succeeded, and `closeDrupalSession()` ends it when that sign-in fails.
 *
 * @param event - The request.
 * @param credentials - The user name and the password, as Drupal's JSON login names them.
 * @param credentials.name - The user name.
 * @param credentials.pass - The password.
 * @returns The session, or why none was opened.
 * @throws What the login request failed with, when Drupal can't be reached.
 */
export const openDrupalSession = async (event: H3Event, credentials: { name: string, pass: string }): Promise<DrupalSession | DrupalSessionRefusal> => {
  warnUntrustedScheme(event)
  let answer = await firstLogin(event, credentials)
  if (answer !== 'existing') return answer
  // With a logout token, the session is taken for the site's own first. Drupal answers a token of another session as
  // it answers a session that has gone, so a session still open after that is not the site's.
  if (await closeDrupalSession(event)) {
    answer = await drupalLogin(event, credentials)
    if (answer !== 'existing') return answer
  } else if (sessionCookie(event, DRUPAL_LOGOUT_COOKIE)) {
    logLeftOpen('sign-in')
  }
  if (!(await endForeignSession(event))) return inUse()
  answer = await drupalLogin(event, credentials)
  return answer === 'existing' ? inUse() : answer
}

/**
 * Says that a sign-in has replaced the browser's session.
 *
 * A sign-out of that session may still wait on Drupal. Its late answer then changes none of the browser's cookies. The
 * answers kept for that session's refreshes are forgotten.
 *
 * @param event - The sign-in's request.
 */
export const replaceDrupalSession = (event: H3Event): void => {
  passDrupalSession(event)
  const token = sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  forgetRedeemed(event, token)
  for (const close of closing.get(token || '') || []) close.replaced = true
}

/**
 * Gives the browser a Drupal session the server opened.
 *
 * Drupal's cookie is set for the site's host, as the proxy sets one. The logout token goes into an httpOnly cookie,
 * for the sign-out.
 *
 * @param event - The request.
 * @param session - The session.
 */
export const keepDrupalSession = (event: H3Event, session: DrupalSession): void => {
  replaceDrupalSession(event)
  relayCookies(event, session.cookies)
  setCookie(event, DRUPAL_LOGOUT_COOKIE, session.logoutToken, sessionCookieOptions(event, true))
}

/**
 * The headers of a password reset request to Drupal.
 *
 * Drupal writes the mailed link for the address it is told it was asked at. So the request names the site by
 * `druxt.siteUrl`, its host and its scheme. A deployment that sets none gets no such header, and the link has Drupal's
 * own address. Nothing the request says of its own address goes on, such as its `Host` or a front proxy's
 * `X-Forwarded-Host` and `X-Forwarded-Port`.
 *
 * The visitor's address goes as `drupalHeaders()` sends it, for Drupal's flood control. No cookie does.
 *
 * @param event - The request.
 */
const passwordResetHeaders = (event: H3Event): Record<string, string> => {
  const headers = Object.fromEntries(Object.entries(drupalHeaders(event, ''))
    .filter(([name]) => name === 'x-forwarded-for' || !name.startsWith('x-forwarded-')))
  try {
    const { host, protocol } = new URL(sessionConfig(event).siteUrl)
    if (host && /^https?:$/.test(protocol)) return { ...headers, 'x-forwarded-host': host, 'x-forwarded-proto': protocol.slice(0, -1) }
  } catch {
    // Unset, or no URL: the deployment names no address.
  }
  return headers
}

/**
 * Asks Drupal to mail an account its password reset link, through Drupal's JSON password route.
 *
 * The request is the visitor's, with none of the browser's cookies. The site's address in it is `druxt.siteUrl`, as
 * `passwordResetHeaders()` says.
 *
 * @param event - The request.
 * @param field - The field Drupal looks the account up by.
 * @param value - The account's user name, or its mail address.
 * @returns The status Drupal answered with, which says whether the account exists. Undefined when Drupal gave no
 *   answer.
 * @throws A 500 that names `auth.passwordReset`, when it is no path on Drupal.
 */
export const requestPasswordReset = async (event: H3Event, field: 'mail' | 'name', value: string): Promise<number | undefined> => {
  const url = drupalUrl(event, 'passwordReset')
  try {
    const answer = await fetch(url, {
      method: 'POST',
      headers: { ...passwordResetHeaders(event), 'content-type': 'application/json' },
      body: JSON.stringify({ [field]: value }),
      // A redirect that keeps the method would send the account's name on to its target. None is followed.
      redirect: 'manual',
    })
    return answer.status
  } catch {
    return undefined
  }
}
