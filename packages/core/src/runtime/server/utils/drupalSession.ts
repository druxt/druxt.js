import { consola } from 'consola'
import { appendResponseHeader, createError, deleteCookie, getRequestHeader, getRequestHeaders, getRequestHost, getRequestIP, getRequestProtocol, removeResponseHeader, setCookie } from 'h3'
import type { H3Event } from 'h3'
import { trimEndSlashes } from '@druxt/core/routes'
import { isDrupalPath } from '../../utils/session'
import { forwardedHeaders, hostname, proxyCookie, sessionHeaders } from './proxy'
import { sessionConfig, sessionCookie, sessionCookieOptions } from './session'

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

// The token refreshes that wait on Drupal, by the logout token of the Drupal session beside each, with whether that
// session has ended, been replaced or been refreshed since. Kept in this process only, as `closing` is.
const watching = new Map<string, Set<{ passed: boolean }>>()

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

/**
 * Follows the browser's Drupal session while Drupal is asked to refresh the tokens beside it.
 *
 * A refused refresh ends that Drupal session. By then a sign-in or a sign-out can have ended it already, or another
 * tab's refresh can have succeeded. The browser's cookies are then not the refused refresh's to change.
 *
 * @param event - The refresh's request.
 * @returns A function to call once, when Drupal has answered. It says whether the Drupal session is still the refresh's.
 */
export const watchDrupalSession = (event: H3Event): (() => boolean) => {
  const token = sessionCookie(event, DRUPAL_LOGOUT_COOKIE) || ''
  const watch = { passed: false }
  const watches = watching.get(token) || new Set()
  watching.set(token, watches.add(watch))
  return () => {
    watches.delete(watch)
    if (!watches.size && watching.get(token) === watches) watching.delete(token)
    return !watch.passed
  }
}

/**
 * Tells the refreshes that wait on Drupal that the browser's Drupal session is no longer theirs to end.
 *
 * @param event - The request that ended, replaced or refreshed the session.
 */
export const passDrupalSession = (event: H3Event): void => {
  for (const watch of watching.get(sessionCookie(event, DRUPAL_LOGOUT_COOKIE) || '') || []) watch.passed = true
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
  const answer = await fetch(drupalUrl(event, 'drupalLogin'), {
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
 * Ends a Drupal session the site opened, with the logout token Drupal issued for it.
 *
 * Holding the token is what makes a session the site's to end. With no token, Drupal is asked nothing.
 *
 * The token is kept until the session is known to be gone. Drupal's 403 says it has ended already. A request that
 * failed any other way may have left it open, and the token is the only way back to it.
 *
 * Another sign-in in the browser can finish before Drupal answers. The browser's cookies are then that session's, so
 * the late answer changes none of them.
 *
 * @param event - The request.
 * @param opened - A session opened for this request, which the browser was never given. Without it, the session
 *   is the browser's: the one its cookies hold. Its cookies are then cleared too.
 * @returns Whether the session is now ended.
 * @throws A 500 that names `auth.drupalLogout`, when it is no path on Drupal and there is a session to end.
 */
export const closeDrupalSession = async (event: H3Event, opened?: DrupalSession): Promise<boolean> => {
  const token = opened ? opened.logoutToken : sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  if (!token) return false
  // Resolved before the request: an option that names no path is the site's mistake, and says so.
  const url = drupalUrl(event, 'drupalLogout')
  let answer: Response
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
    return false
  } finally {
    const closes = closing.get(token)
    closes?.delete(close)
    if (!closes?.size) closing.delete(token)
    // The cookies the route cleared as it began were the replaced session's too.
    if (close.replaced) removeResponseHeader(event, 'set-cookie')
  }
  if (!answer.ok && answer.status !== 403) return false
  if (!opened && !close.replaced) {
    relayCookies(event, answer.headers.getSetCookie())
    deleteCookie(event, DRUPAL_LOGOUT_COOKIE, sessionCookieOptions(event, true))
  }
  return true
}

/**
 * Opens a Drupal session with a user name and password, and refuses one that is not the site's own.
 *
 * Drupal refuses a second sign-in while a session is open, and that session may be another person's. One the site
 * opened is a sign-in the visitor left, so it is ended and the sign-in made again. Any other is ended only through
 * the site's own `auth.sessionLogout` route. Without one it stands, and the sign-in is refused. Carrying on would
 * sign the visitor in as whoever left it: on a shared browser, one person as another.
 *
 * The browser is given nothing yet. `keepDrupalSession()` gives it the session, once the sign-in it is for has
 * succeeded, and `closeDrupalSession()` ends it when that sign-in fails.
 *
 * @param event - The request.
 * @param credentials - The user name and the password, as Drupal's JSON login names them.
 * @param credentials.name - The user name.
 * @param credentials.pass - The password.
 * @returns The session, or why none was opened.
 */
export const openDrupalSession = async (event: H3Event, credentials: { name: string, pass: string }): Promise<DrupalSession | DrupalSessionRefusal> => {
  warnUntrustedScheme(event)
  let answer = await drupalLogin(event, credentials)
  if (answer !== 'existing') return answer
  // With a logout token, the session is taken for the site's own first. Drupal answers a token of another session as
  // it answers a session that has gone, so a session still open after that is not the site's.
  if (await closeDrupalSession(event)) {
    answer = await drupalLogin(event, credentials)
    if (answer !== 'existing') return answer
  }
  if (!(await endForeignSession(event))) return inUse()
  answer = await drupalLogin(event, credentials)
  return answer === 'existing' ? inUse() : answer
}

/**
 * Says that a sign-in has replaced the browser's session.
 *
 * A sign-out of that session may still wait on Drupal. Its late answer then changes none of the browser's cookies.
 *
 * @param event - The sign-in's request.
 */
export const replaceDrupalSession = (event: H3Event): void => {
  passDrupalSession(event)
  for (const close of closing.get(sessionCookie(event, DRUPAL_LOGOUT_COOKIE) || '') || []) close.replaced = true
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
 * Asks Drupal to mail an account its password reset link, through Drupal's JSON password route.
 *
 * The request is the visitor's, as `drupalHeaders()` makes one, with none of the browser's cookies.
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
      headers: { ...drupalHeaders(event, ''), 'content-type': 'application/json' },
      body: JSON.stringify({ [field]: value }),
      // A redirect that keeps the method would send the account's name on to its target. None is followed.
      redirect: 'manual',
    })
    return answer.status
  } catch {
    return undefined
  }
}
