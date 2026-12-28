<script>
import { deprecated } from 'druxt-menu'
import merge from 'deepmerge'
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'
import { mapActions, mapGetters, mapState } from 'vuex'

/**
 * The DruxtMenu component renders a Drupal menu using menu link content
 * entities via the core JSON:API (content-created links only), or the
 * complete menu tree, including module-defined links, via the JSON:API Menu
 * Items module.
 *
 * @example @lang vue
 * <DruxtMenu name="main" />
 *
 * @example <caption>DruxtMenu Wrapper component boilerplate</caption> @lang vue
 * <template>
 *   <DruxtDebug :json="items" />
 * </template>
 *
 * <script>
 * import { DruxtMenuMixin } from 'druxt-menu'
 * export default {
 *   mixins: [DruxtMenuMixin]
 * }
 *
 * @example <caption>default slot (template injection)</caption> @lang vue
 * <DruxtMenu>
 *   <template #default="{ items }">
 *     <!-- Do whatever you want here -->
 *     <DruxtDebug :json="items" />
 *   </template>
 * </DruxtMenu>
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 */
export default {
  name: 'DruxtMenu',

  extends: DruxtModule,

  /** */
  props: {
    /**
     * The depth of the menu items to render.
     *
     * @example @lang vue
     * <DruxtMenu :depth="1" />
     *
     * @type {number}
     * @default 0
     */
    depth: {
      type: Number,
      default: 0,
    },

    /**
     * Class(es) to apply to the menu items.
     *
     * @type {string}
     */
    itemClass: {
      type: String,
      default: '',
    },

    /**
     * Component or element to render the menu items.
     *
     * @type {string}
     * @default li
     */
    itemComponent: {
      type: String,
      default: 'li',
    },

    /**
     * The maximum depth of the menu tree data to load.
     *
     * @example @lang vue
     * <DruxtMenu :max-depth="4" />
     *
     * @type {number}
     */
    maxDepth: {
      type: Number,
      default: null,
    },

    /**
     * The minimum depth of the menu tree.
     *
     * @example @lang vue
     * <DruxtMenu :min-depth="2" />
     *
     * @type {number}
     * @default 0
     */
    minDepth: {
      type: Number,
      default: 0,
    },

    /**
     * The Drupal menu machine name (such as `main` or `footer`) of the
     * menu to load and render.
     *
     * @example @lang vue
     * <DruxtMenu name="main" />
     *
     * @type {string}
     * @default main
     */
    name: {
      type: String,
      default: 'main',
    },

    /**
     * The menu parent ID to use as the root of the menu.
     *
     * @example @lang vue
     * <DruxtMenu parent-id="views_view:views.recipes.page_1" />
     *
     * @type {string}
     */
    parentId: {
      type: String,
      default: null,
    },

    /**
     * Class(es) to apply to parent menu items.
     *
     * @type {string}
     */
    parentClass: {
      type: String,
      default: '',
    },

    /**
     * Component or element to render parent menu items.
     *
     * @type {string}
     * @default li
     */
    parentComponent: {
      type: String,
      default: 'li',
    },

    /**
     * Class(es) to apply to a wrapper around parent menu items.
     *
     * @type {string}
     */
    parentWrapperClass: {
      type: String,
      default: '',
    },

    /**
     * Component or element to render a wrapper around parent menu items.
     *
     * @type {string}
     * @default ul
     */
    parentWrapperComponent: {
      type: String,
      default: 'ul',
    },
  },

  fetchKey(getCounter) {
    const parts = ['DruxtMenu', this.name, this.parentId].filter((o) => o)
    return [...parts, getCounter(parts.join(':'))].join(':')
  },

  /** */
  computed: {
    /**
     * The processed Menu items.
     *
     * @type {objects[]}
     * @deprecated in druxt-menu:0.11.0 and is removed from druxt-menu:2.0.0.
     *   Use the model property (v-model) instead.
     * @see https://druxtjs.org/modules/menu/deprecations#druxtmenu-items
     */
    items: ({ model }) => {
      deprecated('druxtmenu-items')
      return model
    },

    /**
     * The active route trail.
     *
     * @type {string[]}
     */
    trail: ({ $route }) => {
      const paths = []
      const parts = $route.path.substring(1).split('/')

      for (const key in parts) {
        const path = [key > 0 ? paths[key - 1] : '', parts[key]].join('/')
        paths.push(path)
      }

      return paths
    },

    ...mapGetters({
      getEntitiesByFilter: 'druxtMenu/getEntitiesByFilter',
    }),

    ...mapState({
      entities: (state) => state.druxtMenu.entities,
    }),
  },

  /** */
  watch: {
    /**
     * Updates menu when available Entities change.
     */
    entities() {
      this.$forceUpdate()
    },
  },

  mounted() {
    // If logged in and statically generated, re-fetch the menu.
    if (this?.$auth?.loggedIn && this?.$store?.app?.context?.isStatic) {
      this.$store.commit('druxtMenu/flushEntities', { prefix: this.lang })
      const settings = this.$options.druxt.settings(
        this,
        this.component.settings,
      )
      this.$options.druxt.fetchData.call(this, settings)
    }
  },

  methods: {
    /**
     * Recursively gets required menu items from the Vuex store.
     *
     * @param {object} [entity] - Current menu item entity.
     * @param {number} [position] - Current position in the menu tree,
     */
    getMenuItems(entity = null, position = 0) {
      const items = []
      position += 1

      if (!this.depth || position <= this.depth) {
        let parent = this.parentId || null
        if (entity) {
          parent = entity.id

          // Ensure that the parent is prefixed correctly if we're not using the
          // JSON:API Menu Items module.
          if (typeof entity.attributes.bundle !== 'undefined') {
            parent = [entity.attributes.bundle, entity.id].join(':')
          }
        }

        const entities = this.getEntitiesByFilter({
          filter: (key) => {
            return (
              this.entities[this.lang][key].attributes.menu_name ===
                this.name &&
              this.entities[this.lang][key].attributes.parent === parent
            )
          },
          prefix: this.lang,
        })

        for (const key in entities) {
          const entity = entities[key]
          items.push({ entity, children: this.getMenuItems(entity, position) })
        }
      }

      position -= 1

      return items
    },

    /**
     * Maps `druxtMenu/get` Vuex action to `this.getMenu`.
     */
    ...mapActions({
      getMenu: 'druxtMenu/get',
    }),
  },

  /** DruxtModule settings. */
  druxt: {
    /**
     * Provides the available component naming options for the Druxt Wrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {string} context.name - The name of the menu to load and render.
     * @returns {ComponentOptions}
     */
    componentOptions: ({ name }) => [[name], ['default']],

    /**
     * Builds and executes the JSON:API query, loading the menu items into the
     * druxtMenu Vuex store.
     *
     * @param {object} settings - The module settings object, including the menu items query configuration.
     */
    async fetchData(settings) {
      if (!this.value) {
        // A language switch while a request runs leaves its result for the
        // fetch the switch starts.
        const lang = this.lang
        await this.getMenu({
          name: this.name,
          settings: settings.query,
          prefix: lang,
        })
        // A menu unmounted during the request no longer tracks the store.
        if (this._isDestroyed || !this.isFetchCurrent(lang)) return
        this.model = this.getMenuItems()
      }
    },

    /**
     * Provides propsData for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object[]} context.model - The menu items model value.
     * @param {string} context.parentId - The menu parent ID to use as the root of the menu.
     * @returns {PropsData}
     */
    propsData: ({ model, parentId }) => ({
      items: model,
      parentId,
      value: model,
    }),

    /**
     * Says whether the menu is still in the store, keyed by its language, name
     * and query. After a flush, such as `druxt/clearCache` or a sign-out, the
     * menu fetches again. A menu given by v-model is never fetched.
     *
     * @param {object} vm - The module component ViewModel.
     * @returns {{key: string, held: boolean}}
     */
    stored: (vm) => {
      // The key the menu store keeps a loaded menu under.
      const key = JSON.stringify([
        vm.name,
        (vm.component.settings || {}).query || {},
      ])
      const loaded = ((vm.$store.state.druxtMenu.loaded || {})[vm.lang] || {})[
        key
      ]
      return {
        key: JSON.stringify([vm.lang, key]),
        // `false` is a menu whose request failed, which a flush also removes.
        held: !vm.value && loaded !== undefined,
      }
    },

    /**
     * Component settings.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} context.$druxt - The Druxt Nuxt plugin instance.
     * @param {number} context.depth - The depth of the menu items to render.
     * @param {number|null} context.maxDepth - The maximum depth of the menu tree data to load.
     * @param {number} context.minDepth - The minimum depth of the menu tree.
     * @param {string} context.parentId - The menu parent ID to use as the root of the menu.
     * @param {object} wrapperSettings - Settings provided by the wrapper component.
     * @returns {object} The merged module settings.
     */
    settings: (
      { $druxt, depth, maxDepth, minDepth, parentId },
      wrapperSettings,
    ) => {
      const settings = merge($druxt.settings.menu || {}, wrapperSettings, {
        arrayMerge: (dest, src) => src,
      })
      return {
        query: {
          ...(settings.query || {}),
          max_depth: maxDepth || depth,
          min_depth: minDepth,
          parent: parentId,
        },
      }
    },

    /**
     * Provides the scoped slots object for the Module render function.
     *
     * Adds a `default` slot that will render the menu tree using the
     * DruxtMenuItem component.
     *
     * @example <caption>DruxtMenu**Name**.vue</caption> @lang vue
     * <template>
     *   <div>
     *     <slot />
     *   </div>
     * </template>
     *
     * @param {Function} h - The Vue createElement function.
     * @return {ScopedSlots} The Scoped slots object.
     */
    slots(h) {
      return {
        default: (attrs) =>
          (this.model || []).map((item) =>
            h('DruxtMenuItem', {
              attrs,
              key: item.entity.id,
              props: {
                item,
                langcode: this.lang,
              },
            }),
          ),
      }
    },

    /**
     * Druxt development template tool configuration.
     */
    template: {
      debug: 'items',
      mixins: {
        DruxtMenuMixin: 'druxt-menu',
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
 *   'DruxtMenu[Name][Langcode]',
 *   'DruxtMenu[Name]',
 *   'DruxtMenu[Default][Langcode]',
 *   'DruxtMenu[Default]',
 * ]
 *
 * @example <caption>Main menu (default)</caption> @lang js
 * [
 *   'DruxtMenuMainEn',
 *   'DruxtMenuMain',
 *   'DruxtMenuDefaultEn',
 *   'DruxtMenuDefault',
 * ]
 */

/**
 * Provides settings for the Menu module, via the `nuxt.config.js` `druxt.menu`
 * or the wrapper component `druxt` object.
 *
 * @typedef {object} ModuleSettings
 * @param {string[]} fields - An array of fields to filter all JSON:API Menu queries.
 * @param {boolean} requiredOnly - Whether to automatically filter to module defined minimum required fields.
 *
 * @example @lang js
 * {
 *   fields: [],
 *   requiredOnly: true,
 * }
 *
 * @example @lang vue
 * <script>
 * export default {
 *   druxt: {
 *     query: {
 *       fields: ['description', 'options']
 *       requiredOnly: false,
 *     },
 *   }
 * }
 */

/**
 * Provides propsData for use in the wrapper component.
 *
 * @typedef {object} PropsData
 * @param {object[]} items - The Menu items structured data.
 * @param {object[]} value - The Menu items structured data.
 *
 * @example @lang js
 * {
 *   items: [
 *     {
 *       children: [],
 *       entity: {},
 *     },
 *   ],
 *   value: [
 *     {
 *       children: [],
 *       entity: {},
 *     },
 *   ],
 * }
 */

/**
 * Provides scoped slots for use in the wrapper component.
 *
 * @typedef {object} ScopedSlots
 * @param {function} default - All menu items using the DruxtMenuItem component
 *
 * @example <caption>DruxtMenu**Name**.vue</caption> @lang vue
 * <template>
 *   <div>
 *     <slot />
 *   </div>
 * </template>
 */
</script>
