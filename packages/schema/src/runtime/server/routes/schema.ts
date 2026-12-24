import { defineEventHandler, getRouterParam, setResponseHeader, setResponseStatus } from 'h3'
import { consola } from 'consola'
import { useStorage } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import prefixes from '#druxt/schema-prefixes'
import { druxtSettingsFrom, useDruxtServerClient } from '@druxt/core/server'
import { DruxtSchema } from '../../generator'
import { createSchemaHold } from '../hold'
import type { SchemaHold } from '../hold'
import { schemaResponse } from '../utils/response'

const logger = consola.withTag('druxt:schema')

// The seconds a failed regeneration stands. The other modules' holds wait as long before they read Drupal again.
const FAILURE_RETRY = 60

// One hold per process. Runtime config gives one `baseUrl`, and the storage keys carry the build.
let hold: SchemaHold | undefined

/** Gets the process's hold, and makes it on first use. */
export const useSchemaHold = (): SchemaHold => {
  if (!hold) {
    const config = useRuntimeConfig()
    hold = createSchemaHold({
      storage: useStorage('druxt'),
      buildId: (config.app as { buildId?: string }).buildId || 'dev',
      // The generator is signed in as the build is. It reads under the language's prefix, so the schema carries
      // Drupal's translation of the config.
      //
      // A new generator reads the index afresh too, because another instance may have cleared.
      create: async (prefix) => {
        const druxtClient = await useDruxtServerClient()
        druxtClient.indexCache.clear()
        const settings = await druxtSettingsFrom(config) as { schema?: { filter?: Array<string | RegExp>, withoutPages?: string[] } }
        return new DruxtSchema(druxtClient.options.baseUrl!, { schema: { filter: settings.schema?.filter || [], withoutPages: settings.schema?.withoutPages || [] }, druxtClient, prefix })
      },
      failureMaxAge: FAILURE_RETRY,
      onError: (id, error) => logger.error(`Schema ${id} could not be regenerated: ${(error as Error)?.message || error}`),
    })
  }
  return hold
}

/**
 * Clears the hold, for the Nitro plugin.
 *
 * It makes the hold when there is none yet, so a clear before any request still moves the epoch.
 */
export const clearSchemaHolds = (): Promise<void> => useSchemaHold().clear()

// Answers `GET /api/_druxt/schema/<id>` for the default language, and `GET /api/_druxt/schema/<prefix>/<id>` for a
// language the site has.
export default defineEventHandler(async (event) => {
  // The prefix is compared as the URL carried it. A prefix is plain letters, so an encoded one is never the site's.
  const prefix = getRouterParam(event, 'prefix')
  const language = prefix === undefined ? undefined : { prefix, prefixes }
  const res = await schemaResponse(getRouterParam(event, 'id') || '', (id) => useSchemaHold().get(id, language?.prefix), event.method, language)
  for (const [name, value] of Object.entries(res.headers)) setResponseHeader(event, name, value)
  setResponseStatus(event, res.status)
  return res.body || ''
})
