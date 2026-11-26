import { DruxtNuxtModule } from './nuxt'
DruxtNuxtModule.meta = require('../package.json')

/**
 * The JSON:API client used by the Druxt Nuxt plugin and DruxtStore.
 *
 * @type {class}
 * @exports DruxtClient
 * @name DruxtClient
 * @see {@link /api/packages/druxt/client|DruxtClient}
 *
 * @example <caption>Creating a new instance of the DruxtClient</caption> @lang js
 * import { DruxtClient } from 'druxt'
 * const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')
 */
export { DruxtClient } from './client'

/**
 * The Druxt module for Nuxt.
 *
 * @type {Function}
 * @exports default
 * @name DruxtNuxtModule
 * @see {@link /api/packages/druxt/nuxt|DruxtNuxtModule}
 * @see {@link https://druxtjs.org/modules/druxt|Druxt module guide}
 *
 * @example <caption>Installing the Druxt module</caption> @lang js
 * // nuxt.config.js
 * export default {
 *   modules: ['druxt'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * }
 */
export default DruxtNuxtModule

/**
 * Vuex module used to interface with the DruxtClient and store resource data.
 *
 * @example <caption>Manual usage</caption> @lang js
 * import { DruxtStore } from 'druxt'
 * import Vue from 'vue'
 * import Vuex from 'vuex'
 *
 * Vue.use(Vuex)
 * const store = new Vuex.Store()
 * DruxtStore({ store })
 *
 * @type {object}
 * @exports DruxtStore
 * @name DruxtStore
 * @see {@link /api/packages/druxt/stores/druxt|DruxtStore}
 */
export { DruxtStore } from './stores/druxt'

/**
 * Warns, once, that something deprecated is in use. The Druxt modules share it.
 *
 * @private
 */
export { deprecate } from './utils/deprecate'

/**
 * Reads Drupal's languages and the URL prefix each one is served under, at build.
 *
 * @example <caption>Reading the languages in a Nuxt module</caption> @lang js
 * import { DruxtClient, getLanguages } from 'druxt'
 * const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')
 * const languages = await getLanguages(druxt, { build: this.nuxt })
 * // [{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }]
 *
 * @type {Function}
 * @exports getLanguages
 * @name getLanguages
 * @see {@link /api/packages/druxt/utils/languages|getLanguages}
 */
export { getLanguages } from './utils/languages'

/**
 * @deprecated in druxt:0.17.0 and is removed from druxt:2.0.0.
 *   Use DruxtModule instead.
 * @see https://druxtjs.org/modules/druxt/deprecations#druxtclass
 * @private
 */
export { DruxtClass } from './class'
