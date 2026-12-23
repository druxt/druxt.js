<script>
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'

// Whether the DruxtRouter page middleware is turned off in Nuxt config.
const isMiddlewareDisabled = ($druxt) => {
  const { middleware } = (($druxt || {}).settings || {}).router || {}
  return typeof middleware !== 'undefined' && !middleware
}

/**
 * The DruxtRouter component renders a Drupal decoupled route, or path, using
 * the appropriate Druxt component.
 *
 * The path `/node/1` renders a DruxtEntity component.
 *
 * The Vue router path is used if no path is given.
 *
 * @example <caption>Render using the Vue router path</caption> @lang vue
 * <DruxtRouter />
 *
 * @example <caption>Render a specified path</caption> @lang vue
 * <DruxtRouter path="/node/1" />
 *
 * @example <caption>Render the result of the model, bypasses Drupal backend</caption> @lang vue
 * <DruxtRouter v-model="route" />
 *
 * @example <caption>DruxtRouter Wrapper component boilerplate</caption> @lang vue
 * <template>
 *   <DruxtDebug :json="route" />
 * </template>
 *
 * <script>
 * import { DruxtRouterMixin } from 'druxt-router'
 * export default {
 *   mixins: [DruxtRouterMixin]
 * }
 *
 * @example <caption>DruxtRouter default slot (template injection)</caption> @lang vue
 * <DruxtRouter>
 *   <template #default="{ route }">
 *     <!-- Do whatever you want here -->
 *     <DruxtDebug :json="route" open />
 *   </template>
 * </DruxtRouter>
 */
export default {
  name: 'DruxtRouter',

  extends: DruxtModule,

  /**
   * Nuxt middleware; gets and sets the current route, and processes redirects.
   *
   * A redirect saved in Drupal, such as one from the Redirect module, is sent
   * with the status it was saved with. The router's own redirects, from an
   * alias spelling or the front page's path, are sent as a 302.
   *
   * This can be disabled by setting the `druxt.router.middleware` option to
   * `false` in `nuxt.config.js`
   *
   * @param {object} context - The Nuxt context.
   * @param {object} context.$druxt - The Druxt Nuxt context plugin instance.
   * @param {Function} context.error - The Nuxt error method.
   * @param {Function} context.redirect - The Nuxt redirect method.
   * @param {object} context.route - The current route.
   * @param {object} context.store - The Vuex store.
   * @example @lang js
   * export default {
   *   druxt: {
   *     router: {
   *       middleware: false
   *     }
   *   }
   * }
   */
  async middleware({ $druxt, error, redirect, route, store }) {
    // Ensure Router middleware is enabled.
    if (isMiddlewareDisabled($druxt)) {
      return
    }

    // Get and set the current route and redirect information.
    const result = await store.dispatch('druxtRouter/get', route.fullPath)

    // Render the Nuxt error page for route errors, e.g. 403 and 404.
    if (result.error) {
      return error(result.error)
    }

    // Process redirect. A redirect saved in Drupal is sent with the status it
    // was saved with. The router's own redirects, to the canonical path, have
    // none and keep Nuxt's default of 302.
    if (result.redirect) {
      const [saved] = (result.route || {}).redirect || []
      const status =
        saved && saved.to === result.redirect ? Number(saved.status) : NaN
      if (status >= 300 && status < 400) {
        return redirect(status, result.redirect)
      }
      redirect(result.redirect)
    }
  },

  /** */
  props: {
    /**
     * The Decoupled router path.
     *
     * If not set, the Vue router value will be used instead.
     *
     * @type {string}
     *
     * @example @lang vue
     * <DruxtRouter path="/node/1" />
     */
    path: {
      type: String,
      default: undefined,
    },

    /**
     * The Router object, used to determine the resolved route component.
     *
     * Setting this value will bypass the JSON:API.
     *
     * @type {object}
     * @model
     */
    value: {
      type: Object,
      default: () => undefined,
    },
  },

  /**
   * Nuxt asyncData; reports route errors to Nuxt before the server renders
   * when the router middleware is disabled.
   *
   * Nuxt runs `asyncData` for the route's page component only, so an embedded
   * `<DruxtRouter />` continues rendering errors inline.
   *
   * @param {object} context - The Nuxt context.
   * @param {object} context.$druxt - The Druxt Nuxt context plugin instance.
   * @param {Function} context.error - The Nuxt error method.
   * @param {object} context.route - The current route.
   * @param {object} context.store - The Vuex store.
   * @returns {Promise<object>}
   */
  async asyncData({ $druxt, error, route, store }) {
    if (!isMiddlewareDisabled($druxt)) return {}

    const resolved = await store.dispatch(
      'druxtRouter/getRoute',
      route.fullPath,
    )
    if (resolved.error && typeof resolved.error.statusCode !== 'undefined') {
      error(resolved.error)
    }
    return {}
  },

  /**
   * @param {object} vm - The component ViewModel.
   * @param {object} [vm.value] - The Router object, used to bypass the JSON:API.
   * @property {object|undefined} model - The route model, from the optional value prop.
   */
  data: ({ value }) => ({
    debug: {
      path: undefined,
    },
    model: value,
  }),

  /**
   * Nuxt head method.
   *
   * - Sets the page title.
   * - Sets the canonical link.
   *
   * @todo Improve metatag support.
   */
  head() {
    const head = {
      title: this.title,
      link: [
        {
          hid: 'canonical',
          rel: 'canonical',
          href: this.canonical || (this.route || {}).canonical,
        },
      ],
    }

    if (this.metatags) {
      head.meta = this.metatags
    }

    return head
  },

  /** */
  computed: {
    /**
     * The route module.
     *
     * @type {string}
     */
    module: ({ route }) =>
      (route || {}).component && route.component.startsWith('druxt-')
        ? route.component.substring(6)
        : false,

    /**
     * The route object.
     *
     * @type {object}
     */
    route: ({ model }) => model,

    /**
     * Route title.
     * @type {boolean|string}
     * @default false
     */
    title: ({ route }) => (route || {}).label || false,

    /**
     * Route component property data.
     * @type {object|string}
     * @default false
     */
    props: ({ route }) => (route || {}).props || false,
  },

  /** */
  watch: {
    $route() {
      const path = this.$route.fullPath
      if (
        this.$store.state.druxtRouter.routes[path] &&
        this.$store.state.druxtRouter.route !==
          this.$store.state.druxtRouter.routes[path]
      ) {
        this.$store.commit('druxtRouter/setRoute', path)
      }
    },

    /**
     * Re-fetch on update to Path prop.
     */
    async path() {
      await this.$fetch()
    },
  },

  /** DruxtModule settings */
  druxt: {
    /**
     * Provides the available component naming options for the Druxt Wrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {string|false} context.module - The route module, or false where the route has none.
     * @param {object} context.route - The route object.
     * @returns {ComponentOptions}
     */
    componentOptions: ({ module, route }) => [
      // @TODO - Add Path options.
      [module || 'error', route.isHomePath ? 'front' : 'not-front'],
      ['default'],
    ],

    /**
     * Fetch the decoupled route.
     */
    async fetchConfig() {
      // Use the v-model value if provided.
      if (this.value) {
        return
      }

      // Get the route from the Drupal decoupled router module via the
      // druxtRouter store.
      // Use the Path prop or the Vue Router as the route to lookup.
      const path = this.debug.path || this.path || this.$route.fullPath
      const lang = this.lang
      const route = await this.$store.dispatch('druxtRouter/getRoute', path)
      // A new path or language while the route was fetched leaves it for the
      // fetch that follows.
      if (!this.isFetchCurrent(lang)) return
      this.model = route

      // If this the path is the active Vue route, set the active route in the
      // druxtRouter store for other modules to use.
      // This is also done when via the middleware if in use.
      const setActiveRoute = path === this.$route.fullPath
      if (setActiveRoute) {
        // A flush while the route was fetched keeps it out of the cache, so set
        // the active route from the route itself rather than by path.
        this.$store.commit('druxtRouter/setRoute', { path, route })
      }
    },

    /**
     * Says whether the route is still in the store, keyed by its path. After a
     * flush, such as `druxt/clearCache` on a sign-out, the router resolves the
     * path again. A route given by v-model is never resolved.
     *
     * @param {object} vm - The module component ViewModel.
     * @returns {{key: string, held: boolean}}
     */
    stored: (vm) => {
      const path = vm.debug.path || vm.path || vm.$route.fullPath
      return {
        key: path,
        held: !vm.value && !!vm.$store.state.druxtRouter.routes[path],
      }
    },

    /**
     * Provides propsData for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} context.$route - The current Vue Router route object.
     * @param {string} [context.path] - The Decoupled router path.
     * @param {object|undefined} context.model - The route model, from the optional value prop.
     * @returns {PropsData}
     */
    propsData: ({ $route, path, model }) => ({
      path: path || $route.fullPath,
      route: model,
    }),

    /**
     * Provides the scoped slots object for the Module render function.
     *
     * - **debug**: A Debug component with a Path override field.
     * - **default**: Default error handling.
     *
     * @example <caption>DruxtRouter**Module**.vue</caption> @lang vue
     * <template>
     *   <div>
     *     <slot name="debug" />
     *     {{ route.props }}
     *   </div>
     * </template>
     *
     * @param {Function} h - The Vue createElement function.
     * @return {ScopedSlots} The Scoped slots object.
     */
    slots(h) {
      const scopedSlots = {}

      // Provide default error message.
      const { error } = this.model || {}
      if (error) {
        scopedSlots.default = () =>
          h('div', [
            h('h1', [`Error ${error.statusCode}`]),
            h('p', [error.message]),
          ])
      }

      return scopedSlots
    },

    /**
     * Druxt development template tool configuration.
     */
    template: {
      debug: '{ path, route }',
      mixins: {
        DruxtRouterMixin: 'druxt-router',
      },
    },
  },
}

/**
 * Provides the available naming options for the wrapper component.
 *
 * @typedef {array[]} ComponentOptions
 *
 * @example @lang js
 * [
 *   'DruxtRouter[Module][IsFront?][Langcode]',
 *   'DruxtRouter[Module][IsFront?]',
 *   'DruxtRouter[Module][Langcode]',
 *   'DruxtRouter[Module]',
 *   'DruxtRouter[Default][Langcode]',
 *   'DruxtRouter[Default]',
 * ]
 *
 * @example <caption>Entity route</caption> @lang js
 * [
 *   'DruxtRouterEntityFrontEn',
 *   'DruxtRouterEntityFront',
 *   'DruxtRouterEntityEn',
 *   'DruxtRouterEntity',
 *   'DruxtRouterDefaultEn',
 *   'DruxtRouterDefault'
 * ]
 */

/**
 * Provides property data for use in the wrapper component.
 *
 * @typedef {object} PropsData
 * @param {string} path - The route path.
 * @param {object} route - The Decoupled Router object.
 *
 * @example @lang js
 * {
 *   path: '/',
 *   route: {
 *     canonical: 'https://api.umami.demo.druxtjs.org/en/node',
 *     component: 'druxt-view',
 *     error: false,
 *     isHomePath: true,
 *     jsonapi: {},
 *     label: 'Home',
 *     props: {},
 *     redirect: false,
 *     resolvedPath: '/en/node',
 *     type: 'views',
 *   }
 * }
 */

/**
 * Provides scoped slots for use in the wrapper component.
 *
 * @typedef {object} ScopedSlots
 * @param {function} debug - A Debug component with a Path override field.
 * @param {function} default - Default error handling.
 *
 * @example <caption>DruxtRouter**Module**.vue</caption> @lang vue
 * <template>
 *   <div>
 *     <slot name="debug" />
 *     {{ route.props }}
 *   </div>
 * </template>
 */
</script>
