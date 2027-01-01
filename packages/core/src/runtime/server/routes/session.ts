import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import { endLastDrupalSession, keepDrupalSession, openDrupalSession } from '../utils/drupalSession'
import { endsSessions } from '../utils/redeem'
import { clearSession, holdsSession, requireSameOrigin, sessionConfig } from '../utils/session'

/**
 * POST /api/_druxt/auth/session: opens a Drupal session for a username and password, with `auth.credentials`.
 *
 * It is the first step of the sign-in with a username and password through the authorization code grant, as
 * druxt-auth 0.x made it. The browser then goes to Drupal's authorize step on the site's own origin. The proxy
 * passes that request on with the session's cookie, and a Consumer that authorizes automatically answers with the
 * code. No password grant and no secret are needed.
 *
 * The body is `{ "username": "…", "password": "…" }`. The route answers 204, with Drupal's session cookie set for
 * the site's host and the logout token in an httpOnly cookie. It answers no token: the code grant issues those.
 *
 * - Wrong credentials answer with Drupal's status and message, and set no cookie.
 * - A Drupal session already open in the browser, which the site did not open, answers 409 with the error
 *   `session_in_use`. One the site opened, and the visitor left at the authorize step, is ended first.
 * - A sign-in replaces the session the browser had with the site, so the cookies of one the server holds are
 *   cleared.
 * - A sign-in with no username or no password answers 400. It ends a Drupal session the site opened before it.
 * - A request from another site answers 403, and Drupal is asked nothing.
 */
export default defineEventHandler(endsSessions(async (event) => {
  requireSameOrigin(event)
  if (sessionConfig(event).auth.credentials !== true) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  const body = ((await readBody(event)) || {}) as Record<string, unknown>
  if (holdsSession(event)) clearSession(event)
  if (typeof body.username !== 'string' || !body.username || typeof body.password !== 'string' || !body.password) {
    // Refused here, and a sign-in all the same: the Drupal session the site opened before it ends.
    await endLastDrupalSession(event, 'sign-in')
    throw createError({ statusCode: 400, statusMessage: 'Invalid username or password' })
  }

  const opened = await openDrupalSession(event, { name: body.username, pass: body.password })
  if ('status' in opened) {
    setResponseStatus(event, opened.status)
    return opened.body
  }
  keepDrupalSession(event, opened)
  setResponseStatus(event, 204)
  return null
}))
