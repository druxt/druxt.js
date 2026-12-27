import { defineEventHandler, getRouterParam, setResponseHeader, setResponseStatus } from 'h3'
import { consola } from 'consola'
import { failureSummary, httpCacheGeneration, langcodeOf } from '@druxt/client'
import { useStorage } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import prefixes from '#druxt/schema-prefixes'
import { druxtSettingsFrom, useDruxtAnonymousClient, useDruxtServerClient, useDruxtServerSettings } from '@druxt/core/server'
import { trimEndSlashes } from '@druxt/core/routes'
import { DruxtSchema } from '../../generator'
import { refreshOff } from '../../utils/refresh'
import { createSchemaHold } from '../hold'
import type { SchemaHold } from '../hold'
import { schemaResponse, sitePrefix } from '../utils/response'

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
        // The route with no prefix is the language served with none. The generator is given its langcode, which the
        // client reads unprefixed, as an empty prefix would read the default language's.
        const language = prefix || langcodeOf('', druxtClient.options) || ''
        return new DruxtSchema(druxtClient.options.baseUrl!, { schema: { filter: settings.schema?.filter || [], withoutPages: settings.schema?.withoutPages || [] }, druxtClient, prefix: language })
      },
      // The base URL as the server's anonymous client has it. That client signs nothing in.
      backend: async () => trimEndSlashes((await useDruxtAnonymousClient()).options.baseUrl || ''),
      failureMaxAge: FAILURE_RETRY,
      onError: (id, error) => logger.error(`Schema ${id} could not be regenerated: ${failureSummary(error)}`),
    })
  }
  return hold
}

// The server cache's count of clears when this process's hold last looked.
let seen = httpCacheGeneration()

/**
 * Clears the hold, for the Nitro plugin.
 *
 * It makes the hold when there is none yet, so a clear before any request still moves the epoch.
 */
export const clearSchemaHolds = (): Promise<void> => {
  // The clear route empties the server cache before its hook, and this clear is the one for it.
  seen = httpCacheGeneration()
  return useSchemaHold().clear()
}

/**
 * Clears the hold when the server cache was emptied since the hold last looked, as 1.x's hold did.
 *
 * `$druxt.clearCache()` and the Druxt store's `clearCache()` empty the server cache when a site's own server code
 * calls them. Neither calls the clear route's hook, so the route and each render ask here first.
 */
export const followCacheClears = async (): Promise<void> => {
  if (httpCacheGeneration() !== seen) await clearSchemaHolds()
}

// Answers `GET /api/_druxt/schema/<id>` for the default language, and `GET /api/_druxt/schema/<prefix>/<id>` for a
// language the site has.
export default defineEventHandler(async (event) => {
  // The prefix is compared decoded, and the site's own spelling of it is read, as a URL encodes one such as `français`.
  const prefix = getRouterParam(event, 'prefix')
  const language = prefix === undefined ? undefined : { prefix, prefixes }
  const own = prefix === undefined ? undefined : sitePrefix(prefix, prefixes)

  // The build registers this route unless its own config turns refresh off. A source at runtime, such as Drupal's
  // settings, can turn it off later. The route then answers as before any clear, and reads Drupal for no one.
  const settings = await useDruxtServerSettings(event) as { schema?: { refresh?: boolean } }
  const read = refreshOff(settings.schema?.refresh) ? async () => undefined : async (id: string) => {
    await followCacheClears()
    return useSchemaHold().get(id, own)
  }
  const res = await schemaResponse(getRouterParam(event, 'id') || '', read, event.method, language)
  for (const [name, value] of Object.entries(res.headers)) setResponseHeader(event, name, value)
  setResponseStatus(event, res.status)
  return res.body || ''
})
