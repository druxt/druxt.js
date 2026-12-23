import type { DruxtDecoupledSettingsDocument } from '../../utils/decoupled-settings'

/** The resource the `decoupled_settings` Drupal module serves, under the JSON:API endpoint. */
export const DECOUPLED_SETTINGS_RESOURCE = '/decoupled/settings'

/** Where the proxied files' URLs on Drupal are held, in Nitro's `druxt` storage. */
export const DRUXT_SETTINGS_ASSETS_KEY = 'decoupled-settings:assets'

/** The part of a Druxt client the read uses. */
export interface DecoupledSettingsReader {
  get: (url: string, options?: { headers?: Record<string, string>, bypassCache?: boolean }) => Promise<{ data: { data?: { attributes?: unknown } } }>
}

/**
 * What a read of the decoupled settings found.
 *
 * - `missing`: Drupal has no such resource, so the `decoupled_settings` module is not installed.
 * - `refused`: Drupal refused the reader.
 * - `unreachable`: Drupal did not answer, or answered with something else.
 */
export type DecoupledSettingsRead =
  | { status: 'read', document: DruxtDecoupledSettingsDocument }
  | { status: 'missing' | 'refused' | 'unreachable', message?: string }

/**
 * Reads the resolved settings for a Consumer, named with the `X-Consumer-ID` header as the consumers module reads it.
 *
 * It reads past the client's cache. It never throws: each failure is an answer.
 *
 * @param client - A Druxt client, such as the server's.
 * @param options - The read's options.
 * @param options.consumerId - The Consumer's client id. None reads the site's global values.
 * @param options.endpoint - The JSON:API endpoint, `/jsonapi` unless set.
 * @returns The document, or why there is none.
 */
export const readDecoupledSettings = async (client: DecoupledSettingsReader, { consumerId, endpoint = '/jsonapi' }: { consumerId?: string, endpoint?: string } = {}): Promise<DecoupledSettingsRead> => {
  const headers: Record<string, string> = consumerId ? { 'X-Consumer-ID': consumerId } : {}
  try {
    const response = await client.get(`${endpoint.replace(/\/$/, '')}${DECOUPLED_SETTINGS_RESOURCE}`, { headers, bypassCache: true })
    const attributes = response.data?.data?.attributes as Partial<DruxtDecoupledSettingsDocument> | undefined
    if (!attributes || typeof attributes.settings !== 'object' || !attributes.settings) return { status: 'missing' }
    return { status: 'read', document: { consumer: attributes.consumer ?? null, settings: attributes.settings, theme: attributes.theme ?? null } }
  } catch (caught) {
    const failure = caught as { message?: string, status?: number, statusCode?: number, response?: { status?: number } }
    // The status, from wherever the client's error holds it.
    const status = failure.status ?? failure.statusCode ?? failure.response?.status
    if (status === 404 || status === 410) return { status: 'missing' }
    if (status === 401 || status === 403) return { status: 'refused' }
    return { status: 'unreachable', message: failure.message }
  }
}
