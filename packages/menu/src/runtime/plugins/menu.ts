import { defineNuxtPlugin, useState } from '#app'
import type { NuxtApp } from '#app'
import { registerDruxtStore } from '@druxt/core/registry'
import { useDruxtSettings } from '@druxt/core/settings'
import { useDruxtMenuStore, watchDruxtMenuLogin } from '../store'
import { buildTree, markTrail, siblingsOf, trailLinks } from '../tree'
import type { DruxtMenuService } from '../store'
import type { DruxtMenuSettings, DruxtMenuSourceName } from '../types'

// Registers the store under its 1.x Vuex namespace, for @druxt/compat's `$store`.
registerDruxtStore('druxtMenu', useDruxtMenuStore)

/** The key of the state that carries the source `auto` resolved to, from the server to the browser. */
export const DRUXT_MENU_SOURCE_STATE = 'druxt:menu:source'

// Provides `$druxtMenu`, which core's Pinia plugin gives the menu store. It holds the source setting, and the source
// `auto` resolved to.
export default defineNuxtPlugin({
  name: 'druxt-menu',
  dependsOn: ['druxt'],
  // The return type is written out, not inferred, because the provide is part of NuxtApp's own type.
  setup(nuxtApp: NuxtApp): { provide: { druxtMenu: DruxtMenuService } } {
    const settings = useDruxtSettings()

    // Unset until the first read on the server resolves it. Null when no source is readable.
    const source = useState<DruxtMenuSourceName | null | undefined>(DRUXT_MENU_SOURCE_STATE, () => undefined)

    // A browser tab keeps its menus across a sign-in or a sign-out, so they are flushed as it happens. The store is
    // looked up at that moment, once every plugin has run.
    if (import.meta.client) {
      const store = () => useDruxtMenuStore(nuxtApp.$pinia)
      watchDruxtMenuLogin({ flush: (context) => store().flush(context), resetSource: () => store().resetSource() }, () => !!nuxtApp.$druxt.auth?.loggedIn)
    }

    return {
      provide: {
        druxtMenu: {
          // Read at each use, because the settings Drupal publishes may arrive after this plugin.
          get setting() {
            return (settings.menu as Partial<DruxtMenuSettings> | undefined)?.source || 'auto'
          },
          source,
          tree: { buildTree, markTrail, siblingsOf, trailLinks },
        },
      },
    }
  },
})

declare module '#app' {
  interface NuxtApp {
    $druxtMenu: DruxtMenuService
  }
}
