import { defineNitroPlugin } from 'nitropack/runtime'
import { languages } from '#druxt/languages'
import { unbuiltPrefixes, unbuiltPrefixesWarning } from '../../utils/client-options'
import { useDruxtAnonymousClient } from '../client'
import { storedDrupalSettings } from '../storage'

// Gives each request a reader for the settings stored from Drupal.
//
// The core plugin seeds the public tier into state from it, and `useDruxtServerSettings()` reads both tiers. Nothing
// is read until one of them asks.
//
// At start it also checks the language prefixes the site was started with. The page routes and the proxy's paths are
// written at build. A prefix set since, with NUXT_PUBLIC_DRUXT_PREFIXES, has neither until the site is built again.
export default defineNitroPlugin((nitroApp) => {
  // The server's client has the prefixes the site was started with. No request is made here.
  void useDruxtAnonymousClient().then((client) => {
    const unbuilt = unbuiltPrefixes(languages, client.options.prefixes)
    if (unbuilt.length) console.warn(`[druxt] ${unbuiltPrefixesWarning(unbuilt)}`)
  }, () => undefined)
  nitroApp.hooks.hook('request', (event) => {
    event.context.druxtStoredSettings = storedDrupalSettings(event)
  })
})
