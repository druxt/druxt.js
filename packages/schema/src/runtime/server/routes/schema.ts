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
        // The generator is given the langcode the prefix serves, which the client reads under that prefix. The client
        // takes a value that is a langcode for that language, and a prefix can be another language's langcode. For no
        // prefix, the route is the language served with none, where an empty value reads the default language.
        const language = langcodeOf(prefix, druxtClient.options) ?? prefix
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

// The server cache's count of clears that this process's hold has followed.
let seen = httpCacheGeneration()

// The clear of the hold that is running, and the count it follows.
let clearing: { generation: number, done: Promise<void> } | undefined

/**
 * Clears the hold, for the Nitro plugin.
 *
 * It makes the hold when there is none yet, so a clear before any request still moves the epoch.
 */
export const clearSchemaHolds = (): Promise<void> => {
  // The clear route empties the server cache before its hook, and this clear is the one for it. The count is read
  // first and kept once the clear is done, so a clear the storage refused is tried again.
  const generation = httpCacheGeneration()
  const done = useSchemaHold().clear().then(() => {
    seen = Math.max(seen, generation)
  })
  const running = { generation, done }
  clearing = running
  const end = () => {
    if (clearing === running) clearing = undefined
  }
  done.then(end, end)
  return done
}

/**
 * Clears the hold when the server cache was emptied since the hold last looked, as 1.x's hold did.
 *
 * `$druxt.clearCache()` and the Druxt store's `clearCache()` empty the server cache when a site's own server code
 * calls them. Neither calls the clear route's hook, so the route and each render ask here first. Those that ask while
 * the hold is cleared share that clear.
 */
export const followCacheClears = async (): Promise<void> => {
  const generation = httpCacheGeneration()
  if (generation === seen) return
  await (clearing?.generation === generation ? clearing.done : clearSchemaHolds())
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
