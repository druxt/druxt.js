import { useDruxtAuth } from '@druxt/core/runtime'
import { defineNuxtPlugin, useRouter } from '#imports'
import { createLegacyAuth, provideLegacyAuth } from '../auth'
import type { LegacyAuth } from '../auth'
import { legacyOptionsMixin } from '../options'
import { addLegacySettings } from '../settings'
import { createLegacyStore } from '../store'
import { resetCompatWarnings } from '../warn'

/**
 * The Nuxt plugin that adds the 1.x shims every component uses: `this.$store`, the `settings` of `this.$druxt`, Nuxt
 * 2's `fetch()` and `head()` options, and druxt-auth 0.x's `this.$auth` on a site with `druxt.auth`.
 */
export default defineNuxtPlugin({
  name: '@druxt/compat',
  dependsOn: ['druxt'],
  setup(nuxtApp) {
    const app = nuxtApp.vueApp

    // A site that has its own `$store`, such as Pinia's Vuex shim, keeps it.
    const globals = app.config.globalProperties as Record<string, unknown>
    if (!globals.$store) globals.$store = createLegacyStore(nuxtApp.$pinia as Parameters<typeof createLegacyStore>[0])

    // druxt-auth 0.x's `$auth`, on a site that signs visitors in. A site that has its own `$auth` keeps it.
    if (nuxtApp.$druxt.auth) provideLegacyAuth(nuxtApp, globals, createLegacyAuth(useDruxtAuth()))

    app.mixin(legacyOptionsMixin)

    // The `settings` 1.x kept on the Druxt client, for a site that reads `baseUrl` or a module's key from it.
    addLegacySettings(nuxtApp)

    // Each navigation is a new page load for the warnings, so each shim warns again.
    if (import.meta.client && import.meta.dev) {
      useRouter().afterEach(() => resetCompatWarnings(nuxtApp as unknown as object))
    }
  },
})

declare module 'vue' {
  interface ComponentCustomProperties {
    $store: ReturnType<typeof createLegacyStore>
    $auth: LegacyAuth
  }
}
