import { defineNuxtPlugin } from '#app'
import wrapperFields from '#druxt/wrapper-fields'

/**
 * Provides the fields each site wrapper component reads, as `useNuxtApp().$druxtWrapperFields`.
 *
 * The build found the fields in each wrapper's source. They are keyed by component name, and `query.schema: 'auto'`
 * reads them.
 */
export default defineNuxtPlugin({
  name: 'druxt-entity-wrapper-fields',
  setup: () => ({ provide: { druxtWrapperFields: wrapperFields } }),
})
