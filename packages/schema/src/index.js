import { DruxtSchemaNuxtModule } from './nuxtModule'

/**
 * The core module functionality.
 *
 * Provides methods for generating Druxt Schema files from the Drupal JSON:API.
 *
 * @type {class}
 * @exports DruxtSchema
 * @see {@link /api/packages/schema/schema|DruxtSchema}
 *
 * @example @lang js
 * import { DruxtSchema } from 'druxt-schema'
 * const druxtSchema = new DruxtSchema('https://example.com', {})
 */
export { DruxtSchema } from './schema'

/**
 * Vue.js Mixin.
 *
 * Adds required props and methods for lazy-loaded Schema support to custom
 * Vue.js components.
 *
 * @exports DruxtSchemaMixin
 * @type {object}
 * @see {@link /api/packages/schema/mixins/schema|DruxtSchemaMixin}
 *
 * @example @lang vue
 * <script>
 * import { DruxtSchemaMixin } from 'druxt-schema'
 * export default {
 *   mixins: [DruxtSchemaMixin]
 * }
 * </script>
 */
export { DruxtSchemaMixin } from './mixins/schema'

/**
 * The Vuex store module.
 *
 * Contains actions for interacting with and caching the generated Schema files.
 *
 * @exports DruxtSchemaStore
 * @type {Function}
 * @see {@link /api/packages/schema/stores/schema|DruxtSchemaStore}
 *
 * @example <caption>Manual usage</caption> @lang js
 * import { DruxtSchemaStore } from 'druxt-schema'
 * import Vue from 'vue'
 * import Vuex from 'vuex'
 *
 * Vue.use(Vuex)
 * const store = new Vuex.Store()
 * DruxtSchemaStore({ store })
 */
export { DruxtSchemaStore } from './stores/schema'

/**
 * Schema refresh for a server Druxt's Nuxt module does not run, such as a
 * static site's own.
 *
 * @type {Function}
 * @exports createSchemaRefresh
 * @name createSchemaRefresh
 * @see {@link /api/packages/schema/refresh|createSchemaRefresh}
 */
export { createSchemaRefresh } from './refresh'

/**
 * The Nuxt.js module function.
 *
 * Installs the module functionality in a Nuxt.js frontend.
 *
 * @type {Function}
 * @exports default
 * @name DruxtSchemaNuxtModule
 * @see {@link ./nuxtModule|DruxtSchemaNuxtModule}
 * @see {@link https://druxtjs.org/modules/schema|Schema module guide}
 *
 * @example <caption>nuxt.config.js</caption> @lang js
 * module.exports = {
 *   modules: [
 *     'druxt-schema'
 *   ],
 *   druxt: {
 *     baseUrl: 'https://example.com'
 *   }
 * }
 */
export default DruxtSchemaNuxtModule
