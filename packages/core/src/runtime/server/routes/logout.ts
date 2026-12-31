import { defineEventHandler, setResponseStatus } from 'h3'
import { consola } from 'consola'
import { DRUPAL_LOGOUT_COOKIE, endDrupalSession } from '../utils/drupalSession'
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
 * - Drupal's session cookie and the logout token are cleared from the browser whatever Drupal answers. So Drupal's own
 *   pages on the site do not go on as the visitor either. When Drupal did not end the session, the server logs it, and
 *   Drupal keeps the session until it expires.
 * - An `auth.drupalLogout` set at runtime that is no path on Drupal is logged by its name, and both cookies are kept
 *   for the next sign-in. The build refuses one.
 * - With no logout token, Drupal is asked nothing.
 */
export default defineEventHandler((event) => {
  requireSameOrigin(event)
  clearSession(event)
  setResponseStatus(event, 204)
  const opened = !!sessionCookie(event, DRUPAL_LOGOUT_COOKIE)
  const left = (reason: string) => logger.error(`A Drupal session was left open at a sign-out: ${reason}`)
  return endDrupalSession(event).then((closed) => {
    if (opened && !closed) left('Drupal could not be reached, or did not close it. Its cookies are cleared from the browser.')
  }, (error: Error) => left(`${error.message} The next sign-in in that browser asks Drupal to close it.`)).then(() => null)
})
