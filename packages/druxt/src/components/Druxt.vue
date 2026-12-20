<script>
/**
 * Renders the specified Druxt module component, with support for wrapper and
 * inner elements.
 *
 * @example @lang vue
 * <Druxt
 *   :module="module"
 *   :props-data="propsData"
 *   :wrapper="{
 *     component,
 *     propsData: {}
 *   }"
 * />
 */
export default {
  name: 'Druxt',

  /**
   * Vue.js Props.
   */
  props: {
    /**
     * Inner element.
     *
     * @type {object}
     * @default { component: 'div', propsData: {} }
     */
    inner: {
      type: [Object, Boolean],
      default: () => ({
        component: 'div',
        propsData: {},
      }),
    },

    /**
     * The DruxtJS module to render.
     *
     * @type {string}
     *
     * @example @lang vue <caption>Using the [DruxtJS Site module](https://druxtjs.org/modules/site).</caption>
     * <Druxt module="site" />
     */
    module: {
      type: String,
      required: true,
    },

    /**
     * Props data to bind to the specified DruxtJS module.
     *
     * @type {object}
     *
     * @example @lang vue <caption>Using the [DruxtJS Entity module](https://druxtjs.org/modules/entity) to render a 'node--article' resource.</caption>
     * <Druxt
     *   module="entity"
     *   :props-data="{
     *     mode: 'teaser',
     *     type: 'node--article',
     *     uuid
     *   }"
     * />
     */
    propsData: {
      type: Object,
      default: () => ({}),
    },

    /**
     * The module value.
     *
     * @type {(Array|Boolean|Date|Number|Object|String)}
     * @model
     */
    value: {
      // String before Boolean, or Vue reads an empty string as `true`.
      type: [Array, String, Boolean, Date, Number, Object],
      default: null,
    },

    /**
     * Wrapper element.
     *
     * @type {object}
     * @default { component: 'div', propsData: {} }
     */
    wrapper: {
      type: [Object, Boolean],
      default: () => ({
        component: 'div',
        propsData: {},
      }),
    },
  },

  /**
   * Vue.js Data object.
   *
   * @param {object} vm - The component ViewModel.
   * @param {*} vm.value - The module component model value.
   * @property {object} component - The module component and its propsData.
   * @property {*} model - The module component model value.
   */
  data: ({ value }) => ({
    component: {
      is: undefined,
      propsData: {},
    },
    model: value,
  }),

  watch: {
    model() {
      if (this.value !== this.model) {
        /**
         * Emitted with the new value when the module component changes it, so
         * `v-model` stays in step.
         *
         * @type {*}
         */
        this.$emit('input', this.model)
      }
    },

    value() {
      if (this.value !== this.model) {
        this.model = this.value
      }
    },
  },

  created() {
    this.setModuleComponent()
  },

  methods: {
    /**
     * Sets the module component and propsData.
     */
    setModuleComponent() {
      const component = `Druxt${this.module
        .split('-')
        .map((string) => string.charAt(0).toUpperCase() + string.slice(1))
        .join('')}`
      if (!this.$options.components[component]) {
        return
      }

      // Set component data.
      this.component.is = component
      this.component.propsData = this.propsData
    },
  },

  render(h) {
    const component = h(this.component.is, {
      props: {
        ...{ wrapper: this.inner },
        ...this.component.propsData,
        ...this.$attrs,
        value: this.model,
      },
      // Each module input goes straight to the parent. A bound parent sends it
      // back down through `value`. Without a binding, `model` stays as it was,
      // so a module that fetched its own value keeps fetching for itself.
      on: {
        input: (value) => this.$emit('input', value),
      },
      ref: 'module',
    })

    if ((this.wrapper || {}).component) {
      return h(this.wrapper.component, { props: this.wrapper.propsData }, [
        component,
      ])
    }

    return component
  },
}
</script>
