// The runtime exports. They are kept apart from the Nuxt module, so the browser bundle never imports @nuxt/kit.

// Types: the 1.x `druxt` option, and the 1.x `h` and its data object.
export type * from './types'

// The options API `DruxtModule`.
export { default as DruxtModule } from './components/DruxtModule'

// The 1.x `h`.
export { createLegacyH, fragment, legacyCreateElement } from './h'
export type { LegacyResolver } from './h'

// The 1.x wrapper mixins.
export * from './mixins'

// The `settings` that 1.x kept on the Druxt client.
export { addLegacySettings } from './settings'

// The Vuex-shaped `$store`.
export { createLegacyStore, GONE_STORE_CALLS, MOVED_STORE_CALLS } from './store'
export type { LegacyStore, MovedStoreCall } from './store'

// Nuxt 2's `fetch()` and `head()` options.
export { legacyOptionsMixin } from './options'
export type { LegacyFetchState } from './options'

// The development warnings.
export { resetCompatWarnings, warnCompat } from './warn'

// druxt-auth 0.x's `$auth`.
export { createLegacyAuth } from './auth'
export type { LegacyAuth, LegacyLoginOptions } from './auth'
