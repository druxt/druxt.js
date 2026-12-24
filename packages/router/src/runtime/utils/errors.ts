import type { DruxtRouterRouteError } from '../router'

/** h3's reason phrases for the statuses that a route error carries. */
export const REASONS: Record<number, string> = { 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable' }

/** The message of an error that says nothing of Drupal's answer. */
const UNREACHABLE = 'The Drupal backend could not be reached.'

/** A failed Decoupled Router request, as the client throws it. */
export interface RouteRequestError {
  message?: string
  response?: { status?: number, data?: { message?: string } }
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
 * @param err - The error the request threw.
 * @param dev - Whether the app runs in development.
 * @returns The route error and whether Drupal answered with a 4xx.
 */
export const buildRouteError = (err: RouteRequestError, dev: boolean): { error: DruxtRouterRouteError, answered: boolean } => {
  const statusCode = err.response?.status || 500
  const answered = !!err.response && statusCode >= 400 && statusCode < 500
  if (answered) {
    return { answered, error: { statusCode, message: err.response?.data?.message || REASONS[statusCode] || 'Error' } }
  }
  return { answered, error: { statusCode, message: UNREACHABLE, ...(dev && err.message ? { details: err.message } : {}) } }
}
