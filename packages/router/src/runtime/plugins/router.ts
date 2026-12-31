import { defineNuxtPlugin } from '#app'
import type { NuxtApp } from '#app'
import { registerDruxtStore } from '@druxt/core/registry'
import prefixes from '#druxt/router-prefixes'
import { DruxtRouter } from '../router'
import { useDruxtRouterStore } from '../store'

registerDruxtStore('druxtRouter', useDruxtRouterStore)

// Provides `$druxtRouter()`, on the shared client. It is a function, as 1.x injected it.
export default defineNuxtPlugin({
  name: 'druxt-router',
  dependsOn: ['druxt'],
  // The return type is written out, not inferred, because the provide is part of NuxtApp's own type.
  setup(nuxtApp: NuxtApp): { provide: { druxtRouter: () => DruxtRouter } } {
    const { $druxt } = nuxtApp

    // The router reads only `types` from its options, and `types` is constructor-only. It sends every request through
    // the shared client.
    //
    // The settings are not passed. A `router.types` from Drupal is JSON, and would replace the default types and their
    // functions.
    //
    // The site's language prefixes, read at build, are passed. With them, the front page redirects to its language's
    // prefixed root.
    const router = new DruxtRouter($druxt.options.baseUrl!, { druxtClient: $druxt, prefixes })
    return { provide: { druxtRouter: () => router } }
  },
})
