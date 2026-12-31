import { defineNuxtPlugin } from '#app'
import { registerDruxtStore } from '@druxt/core/registry'
import { useDruxtViewsStore } from '../store'

// Registers the store for @druxt/compat's `$store`, which also answers its 1.x Vuex namespace, `druxt/views`.
registerDruxtStore('druxtViews', useDruxtViewsStore)

export default defineNuxtPlugin({
  name: 'druxt-views',
  dependsOn: ['druxt'],
  setup() {},
})
