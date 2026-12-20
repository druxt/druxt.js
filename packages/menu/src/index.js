import { DruxtMenuNuxtModule } from './nuxtModule'

/**
 * The DruxtMenu class.
 *
 * Core functionality for the DruxtMenu module.
 *
 * @type {class}
 * @exports DruxtMenu
 * @name DruxtMenu
 * @see {@link ./menu|DruxtMenu}
 */
export { DruxtMenu } from './menu.js'

/**
 * Gets the URL of a menu item.
 *
 * @type {Function}
 * @exports getMenuLinkUrl
 * @name getMenuLinkUrl
 * @see {@link ./utils/link|Menu links}
 */
export { getMenuLinkUrl } from './utils/link.js'

/**
 * Resolves how a menu item links to its URL.
 *
 * @type {Function}
 * @exports resolveMenuLink
 * @name resolveMenuLink
 * @see {@link ./utils/link|Menu links}
 */
export { resolveMenuLink } from './utils/link.js'

/**
 * The DruxtMenu vuex store.
 *
 * @type {object}
 * @exports DruxtMenuStore
 * @name DruxtMenuStore
 * @see {@link ./stores/menu|DruxtMenuStore}
 */
export { DruxtMenuStore } from './stores/menu.js'

/**
 * The Nuxt.js module function.
 *
 * Installs the module functionality in a Nuxt application.
 *
 * @type {Function}
 * @exports default
 * @name DruxtMenuNuxtModule
 * @see {@link ./nuxtModule|DruxtMenuNuxtModule}
 */
export default DruxtMenuNuxtModule

/**
 * Vue.js Mixin.
 *
 * @type {object}
 * @exports DruxtMenuMixin
 * @see {@link ./mixins/menu|DruxtMenuMixin}
 */
export { DruxtMenuMixin } from './mixins/menu'

/**
 * Warns, once, that something this package has deprecated is in use. The
 * package's own components use it.
 *
 * @private
 */
export { deprecated } from './deprecate'
