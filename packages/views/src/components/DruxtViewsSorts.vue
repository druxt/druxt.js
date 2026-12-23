<script>
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'

/**
 * Used by the DruxtView component to render a Druxt Wrapper themeable sort.
 *
 * @example
 * <DruxtViewsSorts
 *   :options="{}"
 *   :sorts="[{}]"
 *   type="basic"
 * />
 */
export default {
  name: 'DruxtViewsSorts',

  extends: DruxtModule,

  /** */
  props: {
    /**
     * The Exposed form options.
     *
     * @type {object}
     */
    options: {
      type: Object,
      default: () => ({}),
    },

    /**
     * Whether the sorts' links change the URL. With the view's `route` setting
     * off, they change the sort without navigating.
     *
     * @type {boolean}
     */
    route: {
      type: Boolean,
      default: true,
    },

    /**
     * The Exposed Sort objects.
     *
     * @type {object[]}
     */
    sorts: {
      type: Array,
      default: () => [],
    },

    /**
     * The Exposed form type.
     *
     * @type {string}
     */
    type: {
      type: String,
      default: 'basic',
    },
  },

  watch: {
    // A link's click changes the URL and doesn't set the sort. Inside a view
    // the view passes the URL's sort down. Sorts used alone read it here.
    '$route.query.sort'(to) {
      this.setSortFromQuery(to)
    },

    // Sorts fetched after creation can still match the URL's sort. A URL
    // without a sort keeps the selection, which is only cleared on creation
    // and route changes.
    sorts() {
      const sort = this.$route && (this.$route.query || {}).sort
      if (sort && !this.model) this.setSortFromQuery(sort)
    },

    // DruxtModule emits input for its default wrapper when the model leaves
    // its value. Emit here for a custom wrapper, or when it returns to it.
    model: {
      // Sync so the value is still the one before a v-model parent answers
      // DruxtModule's input and updates the prop.
      sync: true,
      handler(to, from) {
        // Server rendering does not observe data, so created() emits instead.
        if (this.$isServer || to === from) return
        // The wrapper's own input handler has already emitted this value.
        if (this.hasEmittedInput && this.model === this.emittedInput) return
        if (this.component.is === 'DruxtWrapper' && this.model !== this.value)
          return

        /**
         * Emitted with the selected sort ID when the reader picks a sort, so
         * `v-model` stays in step.
         *
         * @type {string}
         */
        this.$emit('input', this.model)
      },
    },
  },

  created() {
    // Sorts used alone take the sort from the URL they open at. Inside a view
    // the view passes the URL's sort down.
    const model = this.model
    if (this.$route) this.setSortFromQuery((this.$route.query || {}).sort)
    // Watchers do not run during server rendering, so tell the parent here.
    if (this.$isServer && this.model !== model) this.$emit('input', this.model)
  },

  methods: {
    /**
     * Sets the model from a `sort` query value.
     *
     * @param {string} [value] - The `sort` query value.
     * @private
     */
    setSortFromQuery(value) {
      if (!this.route || value === this.model) return
      // A URL without a sort clears it. A sort this component doesn't have is
      // another view's, and leaves the value as it is.
      if (value === undefined || value === null || value === '') {
        if (this.model) this.model = null
      } else if ((this.sorts || []).some((sort) => sort.id === value))
        this.model = value
    },

    /**
     * Returns a merged Route object with the provided sort.
     *
     * @param {string} sort - The sort ID.
     * @returns {object}
     */
    sortBy(sort) {
      return { query: { ...this.$route.query, ...{ sort: sort.id } } }
    },
  },

  /** DruxtModule settings */
  druxt: {
    /**
     * Provides the available component naming options for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {string} context.type - The Exposed form type.
     * @returns {ComponentOptions}
     */
    componentOptions: ({ type }) => [[type], ['default']],

    /**
     * Provides propsData for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {string} context.model - The selected sort ID.
     * @param {object} context.options - The Exposed form options.
     * @param {boolean} context.route - Whether the sorts' links change the URL.
     * @param {object[]} context.sorts - The Exposed Sort objects.
     * @param {string} context.type - The Exposed form type.
     * @returns {PropsData}
     */
    propsData: ({ model, options, route, sorts, type }) => ({
      options,
      route,
      sorts,
      type,
      value: model,
    }),

    /**
     * Provides the scoped slots object for the Module render function.
     *
     * The `default` slot will render a list of sorts.
     *
     * @param {Function} h - The Vue createElement function.
     * @return {ScopedSlots} The Scoped slots object.
     */
    slots(h) {
      const self = this
      return {
        default: () =>
          h('div', [
            h('strong', [this.options.exposed_sorts_label]),
            h(
              'ul',
              this.sorts.map((sort) =>
                h('li', [
                  // A link to the sort, or a button for sorts kept out of the
                  // URL. The view follows the URL the link opens, and the link
                  // doesn't set the sort itself.
                  self.route
                    ? h(
                        'NuxtLink',
                        {
                          props: { to: this.sortBy(sort) },
                        },
                        [sort.expose.label],
                      )
                    : h(
                        'button',
                        {
                          attrs: { type: 'button' },
                          on: {
                            click() {
                              self.model = sort.id
                            },
                          },
                        },
                        [sort.expose.label],
                      ),
                ]),
              ),
            ),
          ]),
      }
    },

    /**
     * Druxt development template tool configuration.
     */
    template: {
      debug: '{ model, options, sorts, type }',
      mixins: {
        DruxtViewsSortsMixin: 'druxt-views',
      },
    },
  },
}

/**
 * Provides the available component naming options for the Druxt Wrapper.
 *
 * @typedef {array[]} ComponentOptions
 *
 * @example @lang js
 * [
 *   'DruxtViewsSorts[Type][Langcode]',
 *   'DruxtViewsSorts[Type]',
 *   'DruxtViewsSorts[Default][Langcode]',
 *   'DruxtViewsSorts[Default]'
 * ]
 *
 * @example @lang js
 * [
 *   'DruxtViewsSortsBasicEn',
 *   'DruxtViewsSortsBasic',
 *   'DruxtViewsSortsDefaultEn',
 *   'DruxtViewsSortsDefault'
 * ]
 */

/**
 * Provides propsData for the DruxtWrapper.
 *
 * @typedef {object} PropsData
 * @param {object} options - The Exposed form options.
 * @param {boolean} route - Whether the sorts' links change the URL.
 * @param {object[]} sorts - The Exposed Sort objects.
 * @param {string} type - The Exposed form type.
 * @param {string} value - The selected sort ID.
 *
 * @example @lang js
 * {
 *   options: {
 *     expose_sort_order: true,
 *     expose_sorts_label: 'Sort by',
 *     reset_button: false,
 *     ...
 *   },
 *   sorts: [{
 *     admin_label: '',
 *     expose: {},
 *     exposed: true,
 *     ...
 *   }],
 *   route: true,
 *   type: 'basic',
 *   value: undefined,
 * }
 */

/**
 * Provides scoped slots for use in the wrapper component.
 *
 * @typedef {object} ScopedSlots
 * @param {function} default - A list of sort links.
 */
</script>
