import { useStorage } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import type { DruxtClient, JsonApiResource } from '@druxt/client'
import { createDruxtConfigHold, useDruxtAnonymousClient, useDruxtServerClient } from '@druxt/core/server'
import type { DruxtConfigHold } from '@druxt/core/server'
import { DATE_FORMAT_TYPE } from '../../utils/date-formats'

/** The process's hold of Drupal's date formats, by language prefix. */
type DateFormatHold = DruxtConfigHold<JsonApiResource[]>

// One hold for each process. Runtime config gives one baseUrl, and the storage keys carry the build.
let hold: DateFormatHold | undefined
/**
 * How long a failed sign-in stands, in seconds.
 *
 * The anonymous read made in its place is held that long. Then the sign-in is tried again.
 */
export const SIGN_IN_RETRY = 60

/**
 * A date format as the hold keeps it: its type, id, machine name and pattern, which is what the formatters read.
 *
 * A server render puts a held format in the core store, and the page's payload carries the store. So the hold keeps
 * no other attribute, such as one that only a user who may read the configuration sees.
 */
const formatOf = ({ type, id, attributes }: JsonApiResource): JsonApiResource => {
  const { drupal_internal__id: name, pattern } = (attributes || {}) as { drupal_internal__id?: unknown, pattern?: unknown }
  return { type, id, attributes: { ...(name !== undefined ? { drupal_internal__id: name } : {}), ...(pattern !== undefined ? { pattern } : {}) } }
}

/** Reads Drupal's date formats for a language prefix, through a client. Empty when the index does not list them. */
const readWith = async (client: DruxtClient, prefix: string): Promise<JsonApiResource[]> => {
  if (!await client.getIndex(DATE_FORMAT_TYPE, prefix)) return []
  const pages = await client.getCollectionAll(DATE_FORMAT_TYPE, undefined, prefix)
  return pages.flatMap((page) => (page.data as JsonApiResource[]).map(formatOf))
}

/**
 * Gets the process's date format hold. It is made on first use.
 *
 * The hold reads through the server's client:
 *
 * - With the build credentials set, the client is signed in as the build is. It then sees the patterns Drupal shows
 *   only to a user who may read the configuration.
 * - Without them, it reads as a visitor would.
 * - When the sign-in fails, it reads as a visitor and holds that read for `SIGN_IN_RETRY` seconds. Renders in between
 *   do not sign in again. After that it signs in afresh.
 */
export const useDateFormatHold = (): DateFormatHold => {
  if (!hold) {
    const config = useRuntimeConfig()
    hold = createDruxtConfigHold<JsonApiResource[]>({
      storage: useStorage('druxt'),
      name: 'date-formats',
      buildId: (config.app as { buildId?: string }).buildId || 'dev',
      failureMaxAge: SIGN_IN_RETRY,
      read: async (prefix) => {
        let client: DruxtClient
        try {
          client = await useDruxtServerClient()
        } catch {
          return { value: await readWith(await useDruxtAnonymousClient(), prefix), maxAge: SIGN_IN_RETRY }
        }
        return { value: await readWith(client, prefix) }
      },
    })
  }
  return hold
}
