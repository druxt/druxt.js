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
 * Reads Drupal's languages and the URL prefix each one is served under, at
 * build.
 *
 * @example <caption>Reading the languages in a Nuxt module</caption> @lang js
 * import { DruxtClient, getLanguages } from 'druxt'
 * const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')
 * const languages = await getLanguages(druxt, { build: this.nuxt })
 * // [
 * //   { langcode: 'en', prefix: '', default: true },
 * //   { langcode: 'es', prefix: 'es' },
 * // ]
 *
 * @type {Function}
 * @exports getLanguages
 * @name getLanguages
 * @see {@link /api/packages/druxt/utils/languages|getLanguages}
 */
export { getLanguages } from './utils/languages'

/**
 * Gets the URL of a Drupal link field item, from `resolvable_uri` when Drupal
 * gives it, so the URL keeps its language prefix and alias.
 *
 * @example @lang js
 * import { getLinkUrl } from 'druxt'
 * getLinkUrl({
 *   uri: 'internal:/acerca-de-umami',
 *   resolvable_uri: '/spanish/acerca-de-umami',
 * })
 * // '/spanish/acerca-de-umami'
 *
 * @type {Function}
 * @exports getLinkUrl
 * @name getLinkUrl
 * @see {@link /api/packages/druxt/utils/link|Links}
 */
export { getLinkUrl } from './utils/link'

/**
 * Resolves how a link goes to its URL: `to` for the frontend router, `href`
 * for a plain link, or neither for text.
 *
 * @example @lang js
 * import { getFrontendUrl, resolveLink } from 'druxt'
 * const { to, href } = resolveLink(url, {
 *   baseUrl: this.$druxt.settings.baseUrl,
 *   frontendUrl: getFrontendUrl(this.$ssrContext),
 * })
 *
 * @type {Function}
 * @exports resolveLink
 * @name resolveLink
 * @see {@link /api/packages/druxt/utils/link|Links}
 */
export { resolveLink } from './utils/link'

/**
 * Gets the frontend URL, from the request during server rendering and the
 * window location in the browser.
 *
 * @type {Function}
 * @exports getFrontendUrl
 * @name getFrontendUrl
 * @see {@link /api/packages/druxt/utils/link|Links}
 */
export { getFrontendUrl } from './utils/link'

/**
 * @deprecated in druxt:0.17.0 and is removed from druxt:2.0.0.
 *   Use DruxtModule instead.
 * @see https://druxtjs.org/modules/druxt/deprecations#druxtclass
 * @private
 */
export { DruxtClass } from './class'
