import { defineNitroPlugin, useStorage } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import type { DruxtDecoupledSettingsOptions } from '../../utils/decoupled-settings'
import { druxtSettingsFromDecoupled } from '../../utils/decoupled-settings'
import { useDruxtServerClient } from '../client'
import { DRUXT_SETTINGS_ASSETS_KEY, readDecoupledSettings } from '../utils/decoupledSettings'
import { storeDrupalSettings } from '../storage'

/**
 * Reads Drupal's decoupled settings into Druxt's settings.
 *
 * It reads when the server starts, while `nuxt generate` builds the pages, and again on a Druxt cache clear. It never
 * reads on a request. The site's own config stays above what it stores.
 *
 * The `decoupled_settings` Drupal module is optional. Without it there is one info line, and the settings stay as the
 * site's config has them. A refused reader and a Drupal that does not answer are warnings. Nothing stops the server.
 */
export default defineNitroPlugin(async (nitroApp) => {
  const config = useRuntimeConfig()
  const druxt = config.public.druxt as { baseUrl?: string, endpoint?: string, staticBuild?: boolean, staticFiles?: boolean, decoupledSettings?: DruxtDecoupledSettingsOptions | boolean } | undefined
  const options = typeof druxt?.decoupledSettings === 'object' ? druxt.decoupledSettings : {}
  // Each message is logged once, however many cache clears read again.
  const said = new Set<string>()
  const log = (level: 'info' | 'warn', message: string) => {
    if (said.has(message)) return
    said.add(message)
    console[level](`[druxt] ${message}`)
  }

  const read = async (): Promise<void> => {
    try {
      const client = await useDruxtServerClient()
      const consumerId = options.consumerId || (client as { consumer?: { id?: string } }).consumer?.id
      const answer = await readDecoupledSettings(client as never, { consumerId, endpoint: druxt?.endpoint })
      if (answer.status !== 'read') {
        if (answer.status === 'missing') log('info', 'Drupal publishes no decoupled settings, so the site\'s settings come from nuxt.config alone. The decoupled_settings Drupal module publishes them. Set `druxt.decoupledSettings: false` to skip the read.')
        else if (answer.status === 'refused') log('warn', 'Drupal refused the reader the decoupled settings, so the site\'s settings come from nuxt.config alone. Grant the role of the build\'s credentials, or the anonymous role, the "read decoupled settings" permission.')
        else log('warn', `Drupal did not answer for the decoupled settings, so the settings stay as they were: ${answer.message || 'no answer'}`)
        return
      }
      // A static build has no server for the asset route. With `static.files` the build copies the two files to the
      // route's paths. Without it, their URLs point at Drupal.
      const tiers = druxtSettingsFromDecoupled(answer.document, { baseUrl: druxt?.baseUrl || '', proxyAssets: options.assets !== false && (!druxt?.staticBuild || !!druxt.staticFiles), publish: options.public })
      await useStorage('druxt').setItem(DRUXT_SETTINGS_ASSETS_KEY, tiers.assets)
      await storeDrupalSettings('default', { public: tiers.public as Record<string, unknown>, server: tiers.server as Record<string, unknown> })
    } catch (error) {
      log('warn', `The decoupled settings could not be read, so the settings stay as they were: ${(error as Error)?.message || error}`)
    }
  }

  await read()
  // A Druxt cache clear reads them again, so a change in Drupal reaches the site without a restart.
  nitroApp.hooks.hook('druxt:cache:clear', read)
})
