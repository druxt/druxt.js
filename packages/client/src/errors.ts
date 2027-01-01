// The errors the client throws, and the shape of the errors it reports.
import { shownMessage } from './shownUrl'
import type { DruxtError, DruxtResponse } from './types'

/** A failed request, with the response when there was one. */
export interface RequestError extends Error {
  response?: DruxtResponse<unknown>
}

/**
 * Thrown by `checkPermissions()` when Drupal omitted resources for lack of permissions.
 *
 * Its `response` has the shape of a failed request's, so `error()` can format it.
 */
export class DruxtPermissionsError extends Error {
  /** The permissions Drupal named. */
  permissions: string[]

  /** The link to Drupal's help on omitted resources, when Drupal sent it. */
  help?: string

  /** The omission in the shape of a failed request's response. */
  response: { statusText?: string, data: { errors: { detail: string }[] } }

  /**
   * @param detail - Drupal's explanation of the omission.
   * @param permissions - The permissions Drupal named.
   * @param help - Drupal's help link.
   */
  constructor(detail: string | undefined, permissions: string[], help?: string) {
    const required = [`Required permissions:\n - ${permissions.join('\n - ')}`, help && `See ${help}`]
      .filter(Boolean)
      .join('\n\n')
    super([detail, required].filter(Boolean).join('\n\n'))
    this.name = 'DruxtPermissionsError'
    this.permissions = permissions
    this.help = help
    this.response = { statusText: detail, data: { errors: [{ detail: required }] } }
  }
}

/**
 * The error for work that another session replaced before it finished.
 *
 * Two things reject with it:
 *
 * - A sign-in or a refresh that succeeded, when a later sign-in or a sign-out replaced its session while it ran.
 * - A request, when another session signed in before the request was sent.
 *
 * In both cases nothing was stored or sent, and the session that replaced it is kept.
 */
export interface DruxtSupersededError extends Error {
  superseded: true
}

/**
 * Whether a sign-in, a refresh or a request rejected because its session was replaced, not because it failed.
 *
 * A later sign-in, or a sign-out, replaces a sign-in or a refresh that is still running. Another session that signs
 * in replaces a request that is waiting on a refresh, so the request is never sent.
 *
 * @param error - What the sign-in, refresh or request rejected with.
 *
 * @example @lang js
 * try {
 *   await this.$druxt.auth.loginWithPassword({ username, password })
 * } catch (error) {
 *   if (!isSuperseded(error)) throw error
 * }
 */
export const isSuperseded = (error: unknown): error is DruxtSupersededError =>
  error instanceof Error && (error as Partial<DruxtSupersededError>).superseded === true

/**
 * What `DruxtClient.error()` formats: an error, or anything with a message or a response. The response is the
 * client's own, or one in Axios's shape, with the request's URL in its `config`.
 */
export interface ErrorLike {
  message?: string
  response?: DruxtError['response'] & { url?: string, config?: { url?: string } }
}

/** The standard reason phrase of each status Drupal, or a server in front of it, answers a failed request with. */
const REASON_PHRASES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  412: 'Precondition Failed',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
}

/**
 * Gets the standard reason phrase for a failed request's status.
 *
 * It is the same for every Drupal, where the response's own status text can be anything, or empty over HTTP/2.
 *
 * @param status - The response's status.
 * @returns The phrase, or undefined for a status that is not listed.
 *
 * @example @lang ts
 * reasonPhrase(403) // 'Forbidden'
 */
export const reasonPhrase = (status: number | undefined): string | undefined =>
  status === undefined ? undefined : REASON_PHRASES[status]

/**
 * Gets a failed request's status line and URL, for a server's log.
 *
 * An error with no status, as for a Drupal that could not be reached, gives its own message.
 *
 * @param error - The error the client threw.
 *
 * @example @lang ts
 * failureSummary(error) // '503: Service Unavailable (https://drupal.example/jsonapi)'
 */
export const failureSummary = (error: unknown): string => {
  const { message, response, druxt } = (error ?? {}) as { message?: string, response?: { status?: number, url?: string, config?: { url?: string } }, druxt?: { url?: string } }
  if (!response?.status) return message || String(error)
  const line = [response.status, reasonPhrase(response.status)].filter(Boolean).join(': ')
  const url = response.url || druxt?.url || response.config?.url
  return url ? `${line} (${shownMessage(url, url)})` : line
}
