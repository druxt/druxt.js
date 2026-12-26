import { consola } from 'consola'
import { defineNitroPlugin } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import { buildBaseUrl } from '#druxt/schema-prefixes'
import { druxtSettingsFrom, useDruxtAnonymousClient } from '@druxt/core/server'
import { clearSchemaHolds, useSchemaHold } from '../routes/schema'
import { trimEndSlashes } from '@druxt/core/routes'

const logger = consola.withTag('druxt:schema')

/** Removes an origin's trailing slashes, so the build's spelling and the runtime's compare as one. */
const origin = (url: string): string => trimEndSlashes(url)

// The regenerated schemas are cleared with the Druxt caches.
//
// Every render can ask whether this build has been cleared yet. The count is read on demand, so a request for an asset
// reads no storage.
export default defineNitroPlugin(async (nitroApp) => {
  nitroApp.hooks.hook('druxt:cache:clear', () => clearSchemaHolds())
  nitroApp.hooks.hook('request', (event) => {
    event.context.druxtSchemaEpoch = () => useSchemaHold().epoch()
  })

  // A server can start with another base URL than the build's, as a container often does. It would then serve schemas
  // read from another Drupal until someone clears the cache. Clearing here regenerates them from this Drupal at once.
  //
  // The base URL is read as the server's anonymous client has it. That client signs nothing in.
  //
  // A clear also removes the schemas other builds hold on the same storage. So a server whose settings turn refresh
  // off, in its config or in a tier stored before it starts, clears nothing here: it serves the build's schemas.
  const settings = await druxtSettingsFrom(useRuntimeConfig()) as { schema?: { refresh?: boolean } }
  if (settings.schema?.refresh === false) return
  const runtime = (await useDruxtAnonymousClient()).options.baseUrl
  if (runtime && buildBaseUrl && origin(runtime) !== origin(buildBaseUrl)) {
    logger.info(`The server starts with ${runtime} where the build read ${buildBaseUrl}, so the schemas regenerate from it.`)
    await clearSchemaHolds()
  }
})
