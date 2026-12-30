import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import { consola } from 'consola'
import { requestPasswordReset } from '../utils/drupalSession'
import { requireSameOrigin, sessionConfig } from '../utils/session'

const logger = consola.withTag('druxt')

/**
 * POST /api/_druxt/auth/password: asks Drupal to mail an account its password reset link.
 *
 * The body names the account by one field, as Drupal's JSON route takes it: `{ "mail": "…" }` or `{ "name": "…" }`.
 * Only that field goes to Drupal.
 *
 * The route answers 204 with no body whatever Drupal answers. Drupal's own answer says whether the account exists,
 * and whether its flood control has stopped the request. Neither reaches the browser.
 *
 * - The request is made under Drupal's own host, with the visitor's address in `X-Forwarded-For`. Drupal's flood
 *   control then counts the visitor, where Drupal trusts the site's server as a proxy.
 * - Drupal is told the site's address by `druxt.siteUrl`, and writes the link for it. With none set it is told no
 *   address, whatever host the request names, and the link has Drupal's own.
 * - None of the browser's cookies goes to Drupal.
 * - A request from another site answers 403, and Drupal is asked nothing. So no other site's page mails a visitor.
 * - A body that names no account answers 400.
 * - A Drupal that gives no answer at all answers 502, which says nothing of the account.
 *
 * The build registers the route with `auth.passwordReset`.
 */
export default defineEventHandler(async (event) => {
  requireSameOrigin(event)
  if (!sessionConfig(event).auth.passwordReset) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  const body = ((await readBody(event)) || {}) as Record<string, unknown>
  const field = (['mail', 'name'] as const).find((name) => typeof body[name] === 'string' && body[name])
  if (!field) throw createError({ statusCode: 400, statusMessage: 'The request names no account' })

  const status = await requestPasswordReset(event, field, String(body[field]))
  if (status === undefined) throw createError({ statusCode: 502, statusMessage: 'Bad Gateway' })
  // These answers are no account's: the path is not Drupal's password route, or Drupal failed. The account is never
  // logged.
  if ((status >= 300 && status < 400) || status === 404 || status === 405 || status >= 500) {
    logger.warn(`Drupal answered the password reset request with a ${status}, so no reset link was mailed. Check that druxt.auth.passwordReset is the path of Drupal's JSON password route.`)
  }
  setResponseStatus(event, 204)
  return null
})
