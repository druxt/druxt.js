import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import type { H3Event } from 'h3'
import { consola } from 'consola'
import { digest } from 'ohash'
import { AUTH_STORAGE_KEYS } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'
import { useRuntimeConfig } from '#imports'
import { watchRefresh } from '../../utils/refresh'
import { opensDrupalSession } from '../../utils/session'
import type { DruxtAuthSessionOptions, DruxtPrivateConfig, DruxtPublicConfig } from '../../types'
import { DRUPAL_LOGOUT_COOKIE, besideRefreshes, closeDrupalSession, endDrupalSession, endLastDrupalSession, keepDrupalSession, openDrupalSession, passDrupalSession, renewDrupalSession, replaceDrupalSession, watchDrupalSession } from '../utils/drupalSession'
import { COOKIE_LIMIT, DRUXT_E_TOKEN_COOKIE, clearSession, clearSessionCookies, holdsSession, requireSameOrigin, sessionCookie, setSession } from '../utils/session'
import type { DruxtOversizedCookie, DruxtSessionTokens } from '../utils/session'

const logger = consola.withTag('druxt')

/** The name the message gives the token an oversized cookie holds. */
const TOKEN_NAMES: Record<string, string> = {
  [AUTH_STORAGE_KEYS.accessToken]: 'access token',
  [AUTH_STORAGE_KEYS.refreshToken]: 'refresh token',
}

/**
 * The message that says why a token response was refused.
 *
 * It says which token, its cookie's size and the limit, and what to change in Drupal. It names no token's value.
 *
 * @param cookie - The cookie too large to set.
 * @param refresh - Whether the response was a refresh's. An oversized refresh ends the session.
 */
const oversizedMessage = ({ name, bytes }: DruxtOversizedCookie, refresh: boolean): string =>
  `${DRUXT_E_TOKEN_COOKIE}: Drupal's ${TOKEN_NAMES[name] || 'token response'} makes the ${name} cookie ${bytes} bytes, `
  + `past the ${COOKIE_LIMIT} bytes a browser keeps of one cookie, so ${refresh ? 'the refresh ended the session' : 'the sign-in was refused'}. `
  + 'In Drupal, make the Simple OAuth token smaller: give it fewer scopes or shorter-lived claims, or sign it with a smaller key.'

// The grants this route makes, and the fields each takes.
//
// The route attaches a confidential Consumer's secret when one is set. A grant it did not name would get that secret
// attached to whatever the caller asked for, so only these grants are made. druxt-auth 0.x's middleware did the same.
//
// It is a Map so a caller cannot name an inherited key, such as `constructor`.
const GRANTS = new Map<string, string[]>([
  ['password', ['username', 'password', 'scope']],
  ['refresh_token', ['refresh_token', 'scope']],
  ['authorization_code', ['code', 'code_verifier', 'redirect_uri']],
])

/** The fields of Drupal's answer that a browser that holds its own tokens is given. */
const TOKEN_FIELDS = ['access_token', 'refresh_token', 'token_type', 'expires_in', 'scope'] as const

/** Drupal's answer to a token request. */
interface Redeemed {
  status: number
  ok: boolean
  data: Record<string, unknown>
  /** When Drupal answered, in milliseconds. A token's `expires_in` counts from then. */
  at: number
}

// How long a redeemed refresh token's answer is kept, from when Drupal gave it, for a refresh that was sent before
// the browser had the new one.
const REDEEMED_FOR = 10_000

// The refresh tokens being redeemed or just redeemed, by a digest, with Drupal's answer. `settled` is when Drupal
// answered, and is unset until it does. `beside` is a digest of the logout token, for tokens the browser holds. Kept in
// this process only: with several processes, two refreshes that reach different ones are not joined.
const redeeming = new Map<string, { settled?: number, beside?: string, answer: Promise<Redeemed> }>()

/**
 * Redeems a refresh token once, for every request that asks within a short time.
 *
 * Drupal takes a refresh token once. Two requests with one token would otherwise get one new session and one refusal,
 * and the refusal would clear the cookies the other had set.
 *
 * A request joins one that Drupal has not answered yet, however long that takes. The answer is then kept for ten
 * seconds when it decided the token: a new session, or a refusal with a 400 or a 401. Any other answer redeemed
 * nothing, such as a 503, and so does a request that never reached Drupal. Neither is kept, and the next request asks
 * again. `forgetRedeemed()` drops the kept answers sooner, when the browser's Drupal session ends.
 *
 * @param key - A digest that names the Drupal, the Consumer and the refresh token. For tokens the browser holds, it names
 *   the browser's Drupal session too.
 * @param redeem - Asks Drupal. It is not called for a request that is given another's answer.
 * @param beside - A digest of the logout token of the browser's Drupal session, for `forgetRedeemed()`.
 */
const redeemOnce = (key: string, redeem: () => Promise<Redeemed>, beside?: string): Promise<Redeemed> => {
  const now = Date.now()
  for (const [held, { settled }] of redeeming) {
    if (settled !== undefined && now - settled > REDEEMED_FOR) redeeming.delete(held)
  }
  const held = redeeming.get(key)
  if (held) return held.answer
  const answer = redeem()
  const entry: { settled?: number, beside?: string, answer: Promise<Redeemed> } = { answer, beside }
  redeeming.set(key, entry)
  const forget = () => {
    if (redeeming.get(key) === entry) redeeming.delete(key)
  }
  answer.then((redeemed) => {
    if (redeemed.ok || redeemed.status === 400 || redeemed.status === 401) entry.settled = Date.now()
    else forget()
  }, forget)
  return answer
}

/**
 * Forgets the answers kept for a browser whose Drupal session ends, so a tab that repeats a spent refresh token is not
 * given the tokens of the sign-in that is over.
 *
 * @param beside - The digest the answers were kept with.
 */
const forgetRedeemed = (beside: string): void => {
  for (const [key, held] of redeeming) if (held.settled !== undefined && held.beside === beside) redeeming.delete(key)
}

/**
 * Ends a session whose refresh failed: its cookies are cleared, and the Drupal session the site opened with it is
 * closed. Left open, that session would sign the next person at the browser in to Drupal's own pages as this one. So
 * its cookies are cleared too when Drupal does not close it.
 *
 * @param event - The request.
 */
const endSession = async (event: H3Event): Promise<void> => {
  clearSessionCookies(event)
  // The build refuses an `auth.drupalLogout` that is no path. The session ends here with one set at runtime too.
  await endDrupalSession(event).catch(() => false)
}

/**
 * POST /api/_druxt/auth/token: the token requests the browser makes for the password grant.
 *
 * A confidential Consumer's secret is added here, where the browser never sees it. It comes from the private runtime
 * config or `DRUXT_AUTH_CLIENT_SECRET`. With no secret, as for a public Consumer, none is sent and Drupal decides.
 *
 * When the browser holds the tokens, the answer is the token fields of Drupal's: `access_token`, `refresh_token`,
 * `token_type`, `expires_in` and `scope`.
 *
 * A refused request answers with Drupal's status, and only its error and message. With `auth.password: false` the
 * password grant is refused with a 400.
 *
 * When the site's server holds the session, as behind the proxy with `exposeToken` off, the route does more:
 *
 * - It also makes the authorization code grant.
 * - It keeps the tokens in httpOnly cookies on the site, and answers none of them.
 * - It refreshes with the refresh token and the Consumer that its cookies hold. A refused refresh clears the
 *   session.
 * - A refresh that Drupal answers after a sign-in or a sign-out has ended its session answers 409 with the error
 *   `session_ended`. It sets and clears no cookie, so a newer session is kept.
 * - A sign-in, by password or by code, ends the session the browser had as it asks Drupal. So a sign-in that fails
 *   leaves no session. A Drupal session the site opened for the one before ends with it. One that `auth.credentials`
 *   opened for the code stays when the code signs in, and ends when it does not. The browser's cookies for a Drupal
 *   session that ends are cleared whatever Drupal answers.
 * - Its answer sets the session, so it takes requests from the site's own pages only. A request whose `Origin` names
 *   another site answers 403. So does one with no `Origin` whose `Sec-Fetch-Site` names another site. Drupal is not
 *   asked, and no cookie is changed.
 *
 * A token too large for a browser's cookie, past 4096 bytes, sets no cookie. The route answers 502 with
 * `DRUXT_E01007`, because the deployment's Drupal issued a token the site cannot keep. An oversized refresh ends
 * the session.
 *
 * With `auth.passwordSession`, the password grant opens a Drupal session too, as druxt-auth 0.x's did:
 *
 * - The session is opened first, through Drupal's JSON login. Wrong credentials are refused there, with Drupal's
 *   status, and Drupal is asked for no token.
 * - A Drupal session already open in the browser, which the site did not open, answers 409 with the error
 *   `session_in_use`.
 * - A grant that fails ends the session again, so a refused sign-in leaves nothing behind.
 * - The browser gets Drupal's session cookie, and the logout token is kept in an httpOnly cookie for the sign-out.
 * - The route sets cookies then, so it takes requests from the site's own pages only, whoever holds the tokens.
 * - A session that ends on a refresh Drupal refused takes the Drupal session with it, whoever holds the tokens. A
 *   Drupal session that a sign-in replaced meanwhile stays, and so does one whose tokens another tab refreshed.
 * - When the browser holds the tokens, tabs that refresh one sign-in with the same refresh token each get Drupal's one
 *   answer, so all of them stay signed in. The kept logout token tells the browser from any other. A refused refresh
 *   still waits for the browser's other refreshes, as a tab can send an older refresh token.
 */
export default defineEventHandler(async (event) => {
  const session = holdsSession(event)
  if (session) requireSameOrigin(event)
  const body = ((await readBody(event)) || {}) as Record<string, string | undefined>
  // The grant is a string. A list of one would read as its item here, and then match none of the checks below.
  const fields = typeof body.grant_type === 'string' ? GRANTS.get(body.grant_type) : undefined
  if (!fields) throw createError({ statusCode: 400, statusMessage: 'Unsupported grant type' })

  const config = useRuntimeConfig(event)
  const { baseUrl: backend, auth } = config.public.druxt as unknown as DruxtPublicConfig
  // A base URL set at runtime keeps the slashes at its end, which the module trims from one set at build.
  const baseUrl = trimEndSlashes(backend)
  if (!auth) throw createError({ statusCode: 500, statusMessage: 'The password grant is not configured.' })
  // `auth.password: false` turns the password grant off. The route stays, for the session's code grant and refresh.
  // The grant is refused here, before any secret is attached.
  if (body.grant_type === 'password' && auth.password === false) throw createError({ statusCode: 400, statusMessage: 'Unsupported grant type' })
  const secret = (config.druxt as Partial<DruxtPrivateConfig> | undefined)?.auth?.clientSecret || process.env.DRUXT_AUTH_CLIENT_SECRET
  // The code grant is made in the browser. It is sent here only for a session the server holds.
  if (body.grant_type === 'authorization_code' && !session) throw createError({ statusCode: 400, statusMessage: 'Unsupported grant type' })
  // A Drupal session is opened beside the password sign-in. Its cookies are set here, whoever holds the tokens.
  const drupalSession = body.grant_type === 'password' && (auth as { passwordSession?: boolean }).passwordSession === true
  // A refresh of tokens the browser holds ends that Drupal session when Drupal refuses it, and clears its cookies.
  const besideDrupal = !session && body.grant_type === 'refresh_token' && opensDrupalSession(auth as DruxtAuthSessionOptions)
  if ((drupalSession && !session) || besideDrupal) requireSameOrigin(event)

  // A sign-in replaces the session the browser had. That session ends here, as Drupal is asked, just as druxt-auth
  // 0.x forgot the stored tokens first. A sign-in that Drupal refuses, or whose tokens the site cannot keep, then
  // never leaves the browser signed in as the last user.
  const signsIn = session && body.grant_type !== 'refresh_token'
  // The Drupal session the site opened for that sign-in ends too, or Drupal's own pages would go on as the last user.
  // A password sign-in that opens one of its own ends it below. For a code, it is the last sign-in's when the browser
  // still holds that one's tokens. The route that opens one for the code clears them, so with none it is the code's.
  const signedIn = !!(sessionCookie(event, AUTH_STORAGE_KEYS.accessToken) || sessionCookie(event, AUTH_STORAGE_KEYS.refreshToken))
  const closesLast = signsIn && !drupalSession && (body.grant_type === 'password' || signedIn)
  if (signsIn) clearSession(event)
  if (closesLast) await endLastDrupalSession(event, 'sign-in')

  // A sign-in with no user name or no password is a sign-in too, and one Drupal is not asked about. It comes after
  // the line above, so it ends the session before it as any other refused sign-in does. That takes the Drupal session
  // the site opened with it, which the browser would go on sending.
  if (body.grant_type === 'password' && (!body.username || !body.password)) {
    if (drupalSession) await endLastDrupalSession(event, 'sign-in')
    throw createError({ statusCode: 400, statusMessage: 'Invalid username or password' })
  }

  // The Drupal session comes first, so wrong credentials and another person's session are refused before Drupal is
  // asked for a token. The browser is given the session only once the grant has succeeded.
  const opened = drupalSession ? await openDrupalSession(event, { name: String(body.username), pass: String(body.password) }) : undefined
  if (opened && 'status' in opened) {
    setResponseStatus(event, opened.status)
    return opened.body
  }
  // A grant that fails ends the Drupal session it was opened for. Left open, it would outlive a sign-in the site
  // reports as failed. So would the one `auth.credentials` opened for the code. That one is the browser's, and stays
  // when another sign-in replaced it while Drupal was asked.
  const besideCode = signsIn && !drupalSession && !closesLast
  let closes: boolean | undefined
  const abandon = async (): Promise<void> => {
    if (opened) await closeDrupalSession(event, opened)
    else if (besideCode && closes) await endDrupalSession(event).catch(() => false)
  }

  // The confidential Consumer. The secret belongs to this one.
  const confidential = auth.passwordClientId || auth.clientId
  const given: Record<string, string | undefined> = { ...body }
  let clientId = body.grant_type === 'authorization_code' ? auth.clientId : confidential
  if (session && body.grant_type === 'refresh_token') {
    // The refresh token and the Consumer come from the session's own cookies, never from what the browser says.
    given.refresh_token = sessionCookie(event, AUTH_STORAGE_KEYS.refreshToken)
    if (!given.refresh_token) {
      // A session with no refresh token, as a Consumer without the refresh grant issues it, can't go on once its
      // access token is refused. Its cookies go, the marker among them, so the browser stops reading as signed in.
      await endSession(event)
      throw createError({ statusCode: 401, statusMessage: 'No session to refresh' })
    }
    const issuer = sessionCookie(event, AUTH_STORAGE_KEYS.clientId)
    if (issuer && [auth.clientId, auth.passwordClientId].includes(issuer)) clientId = issuer
  }

  const params = new URLSearchParams({
    ...Object.fromEntries(fields.filter((field) => given[field] !== undefined).map((field) => [field, String(given[field])])),
    grant_type: String(body.grant_type),
    // `client_id` is set last, so a caller cannot name another Consumer for this secret.
    client_id: clientId,
    ...(secret && clientId === confidential ? { client_secret: secret } : {}),
  })

  const redeem = async (): Promise<Redeemed> => {
    const answer = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
      // A redirect that keeps the method would send the body, with its secret, password or refresh token, on to its
      // target. None is followed.
      redirect: 'manual',
    })
    const at = Date.now()
    if (answer.status >= 300 && answer.status < 400) {
      return { status: 502, ok: false, data: { error: 'server_error', error_description: 'The token endpoint answered with a redirect, which is not followed.' }, at }
    }
    // JSON that is no object, such as `null`, has no fields. It is read as an answer with none.
    const data = await answer.json().catch(() => ({})) as unknown
    return { status: answer.status, ok: answer.ok, data: (data && typeof data === 'object' ? data : {}) as Record<string, unknown>, at }
  }
  // The session's refresh is followed, as a sign-in or a sign-out can end the session while Drupal is asked.
  const refreshed = session && body.grant_type === 'refresh_token' ? watchRefresh(String(given.refresh_token)) : undefined
  const watched = besideDrupal || besideCode ? watchDrupalSession(event) : undefined
  let ended: boolean | undefined
  // A refresh token is redeemed once. Refreshes that overlap, as two tabs send, share Drupal's one answer. Asked apart, one
  // would be refused, and that tab would clear the tokens the browser holds, the other's new ones among them. Tokens the
  // browser holds are shared only with a request that has the httpOnly logout token of the same browser.
  const logoutToken = besideDrupal ? sessionCookie(event, DRUPAL_LOGOUT_COOKIE) : undefined
  const beside = logoutToken && digest(logoutToken)
  // A refresh that succeeds passes the Drupal session on as Drupal answers, before a refused one looks at it. Only the
  // request that asked Drupal does. One given a kept answer says nothing of a newer refresh that still waits.
  const redeemAndPass = async (): Promise<Redeemed> => {
    const answer = await redeem()
    if (besideDrupal && answer.ok && typeof answer.data.access_token === 'string') passDrupalSession(event)
    return answer
  }
  const asked = refreshed || logoutToken
    ? redeemOnce(digest(JSON.stringify([baseUrl, clientId, given.refresh_token, logoutToken])), redeemAndPass, beside)
    : redeemAndPass()
  const others = besideDrupal ? besideRefreshes(event, asked) : undefined
  const response = await asked.then(async (answer) => {
    // Another tab's refresh can still keep the sign-in, so a refused one waits for it. One of several refused together
    // ends the Drupal session.
    if (others && (answer.status === 400 || answer.status === 401)) {
      await others()
      closes = watched?.()
      if (closes) {
        passDrupalSession(event)
        if (beside) forgetRedeemed(beside)
      }
    }
    return answer
  }).finally(() => {
    ended = refreshed?.()
    closes ??= watched?.()
  }).catch(async (error: unknown) => {
    await abandon()
    throw error
  })
  // The session ended while Drupal was asked, so the browser's cookies are no longer its own. It is given none of the
  // refresh's tokens, and a newer session's cookies stay. A 409 is no refusal, on which the client would forget the
  // newer session's marker.
  if (ended) {
    setResponseStatus(event, 409)
    return { error: 'session_ended', message: 'The session ended while it was refreshed.' }
  }
  setResponseStatus(event, response.status)
  const { data } = response
  // A kept answer has the seconds that are left.
  const left = data.expires_in == null ? undefined : Math.max(0, Number(data.expires_in) - Math.floor((Date.now() - response.at) / 1000))
  if (!response.ok || typeof data.access_token !== 'string') await abandon()
  if (response.ok && session && typeof data.access_token === 'string') {
    // The expiry counts from Drupal's answer. A kept answer, given again, is that much nearer its expiry.
    const oversized = setSession(event, data as unknown as DruxtSessionTokens, clientId, response.at)
    if (oversized) {
      const refresh = body.grant_type === 'refresh_token'
      // The session ends. Its old cookies would pair a spent refresh token with a stale access token.
      if (refresh) await endSession(event)
      await abandon()
      const message = oversizedMessage(oversized, refresh)
      logger.error(message)
      setResponseStatus(event, 502)
      return { error: 'server_error', message }
    }
    if (opened) keepDrupalSession(event, opened)
    else if (signsIn) replaceDrupalSession(event)
    else if (typeof data.refresh_token === 'string') renewDrupalSession(event, data.refresh_token)
    // The browser learns when the session expires. It never gets a token.
    return Object.fromEntries(Object.entries({ token_type: data.token_type, expires_in: left }).filter(([, value]) => value !== undefined))
  }
  // A 200 with no token, such as an HTML page, signed nobody in.
  if (response.ok && session) {
    setResponseStatus(event, 502)
    return { error: 'server_error', message: 'The token endpoint answered with no access token.' }
  }
  if (response.ok) {
    if (opened && typeof data.access_token === 'string') keepDrupalSession(event, opened)
    const fields: Record<string, unknown> = logoutToken ? { ...data, expires_in: left } : data
    return Object.fromEntries(TOKEN_FIELDS.filter((name) => fields[name] !== undefined).map((name) => [name, fields[name]]))
  }
  // A refresh token that Drupal refused is spent, so the session ends. The client forgets tokens the browser holds.
  if (response.status === 400 || response.status === 401) {
    if (session && body.grant_type === 'refresh_token') await endSession(event)
    else if (besideDrupal && closes) await endDrupalSession(event).catch(() => false)
  }
  // Only Drupal's error and its message are returned, without a hint or any other detail.
  return Object.fromEntries(Object.entries({ error: data.error, message: data.error_description || data.message })
    .filter(([, value]) => typeof value === 'string'))
})
