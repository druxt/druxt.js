import { defineEventHandler, setResponseStatus } from 'h3'
import { closeDrupalSession } from '../utils/drupalSession'
import { clearSession, requireSameOrigin } from '../utils/session'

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
 *   kept, as the session may live on, and the next sign-in ends it.
 * - With no logout token, Drupal is asked nothing.
 */
export default defineEventHandler((event) => {
  requireSameOrigin(event)
  clearSession(event)
  setResponseStatus(event, 204)
  return closeDrupalSession(event).then(() => null)
})
