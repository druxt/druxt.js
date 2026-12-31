import type { DruxtRouterRouteError } from '../router'

/** h3's reason phrases for the statuses that a route error carries. */
export const REASONS: Record<number, string> = { 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable' }

/** The message of an error that says nothing of Drupal's answer. */
const UNREACHABLE = 'The Drupal backend could not be reached.'

/**
 * What the router says of a 404 that did not come from Decoupled Router, as a Drupal without the module answers.
 *
 * It names no backend, so it is safe in any log.
 */
export const MODULE_HINT = 'Please ensure the Decoupled Router module is installed and configured correctly.'

/** A failed Decoupled Router request, as the client throws it. */
export interface RouteRequestError {
  message?: string
  response?: { status?: number, data?: { message?: string, errors?: { detail?: string }[] } }
}

/**
 * Builds the route error for a failed request.
 *
 * The message is safe to show. For a 4xx that Drupal answered, it is Drupal's own message, or else a reason phrase.
 * For any other failure, it says that the Drupal backend could not be reached.
 *
 * The client's text names the backend URL, so it becomes `details` only in development. Outside development the
 * field is not set, because the route is serialized into the page.
 *
 * A 404 that did not come from Decoupled Router has the router's hint to check the module. The message does not
 * hold it, so it is given apart, for the log.
 *
 * @param err - The error the request threw.
 * @param dev - Whether the app runs in development.
 * @returns The route error, whether Drupal answered with a 4xx, and the hint when the error has one.
 */
export const buildRouteError = (err: RouteRequestError, dev: boolean): { error: DruxtRouterRouteError, answered: boolean, hint?: string } => {
  const statusCode = err.response?.status || 500
  const answered = !!err.response && statusCode >= 400 && statusCode < 500
  if (answered) {
    const hint = err.response?.data?.errors?.[0]?.detail === MODULE_HINT ? MODULE_HINT : undefined
    return { answered, error: { statusCode, message: err.response?.data?.message || REASONS[statusCode] || 'Error' }, ...(hint ? { hint } : {}) }
  }
  return { answered, error: { statusCode, message: UNREACHABLE, ...(dev && err.message ? { details: err.message } : {}) } }
}
