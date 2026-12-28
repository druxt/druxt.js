import { defineEventHandler, setResponseStatus } from 'h3'
import { consola } from 'consola'
import { DRUPAL_LOGOUT_COOKIE, closeDrupalSession } from '../utils/drupalSession'
import { clearSession, requireSameOrigin, sessionCookie } from '../utils/session'

const logger = consola.withTag('druxt')

/**
 * POST /api/_druxt/auth/logout: clears the session's cookies.
 *
 * The browser cannot clear them, as they are httpOnly. Simple OAuth has no revocation endpoint, so the tokens are
 * forgotten, not revoked.
 *
 * A request from another site answers 403 and clears nothing, so no other site signs a visitor out.
 *
 * A Drupal session the site opened, with `auth.passwordSession` or `auth.credentials`, is ended too, with the logout
 * token its cookie keeps:
 *
 * - The visitor is signed out of the site whatever Drupal answers. A Drupal that cannot be reached is no reason to
 *   keep them signed in here.
 * - The logout token is dropped once Drupal has ended the session, or says it is gone. After any other answer it is
 *   kept, as the session may live on, and the next sign-in ends it. The server logs that the session was left open.
 * - An `auth.drupalLogout` set at runtime that is no path on Drupal is logged by its name. The build refuses one.
 * - With no logout token, Drupal is asked nothing.
 */
export default defineEventHandler((event) => {
  requireSameOrigin(event)
  clearSession(event)
  setResponseStatus(event, 204)
  const opened = !!sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  const left = (reason: string) => logger.error(`A Drupal session was left open at a sign-out: ${reason} The next sign-in in that browser asks Drupal to close it.`)
  return closeDrupalSession(event).then((closed) => {
    if (opened && !closed) left('Drupal could not be reached, or did not close it.')
  }, (error: Error) => left(error.message)).then(() => null)
})
