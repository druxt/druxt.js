import { defineNitroPlugin } from 'nitropack/runtime'
import { DRUXT_SETTINGS_ASSETS_KEY } from '../utils/decoupledSettings'
import { dropDrupalSettings } from '../storage'

/**
 * Drops the decoupled settings an earlier build stored, for a site built with `druxt.decoupledSettings: false`.
 *
 * A `druxt` storage of the site's own can outlive a restart. Its settings would go on to each page, with a logo on an
 * asset route this build doesn't have. The settings another fetcher stored stay.
 */
export default defineNitroPlugin(async () => {
  await dropDrupalSettings('default', DRUXT_SETTINGS_ASSETS_KEY).catch((error: unknown) => {
    console.warn(`[druxt] The stored decoupled settings could not be dropped: ${(error as Error)?.message || error}`)
  })
})
