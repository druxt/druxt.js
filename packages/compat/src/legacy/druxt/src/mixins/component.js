import { DruxtClass } from 'druxt'
import DruxtWrapper from 'druxt/dist/components/DruxtWrapper.vue'
import { deprecated } from '../deprecate'

/**
 * @name DruxtComponentMixin
 * @deprecated in druxt:0.17.0 and is removed from druxt:2.0.0.
 *   Use DruxtModule instead.
 * @see https://druxtjs.org/modules/druxt/deprecations#druxtcomponentmixin
 * @private
 */
const DruxtComponentMixin = {
  components: { DruxtWrapper },

  /**
   * @property {Component} component - The wrapper component and propsData to be rendered.
   */
  data: () => ({
    component: {
      is: 'DruxtWrapper',
      options: [],
      propsData: {},
    },
  }),

  props: {
    wrapper: {
      type: Object,
      default: () => ({
        component: 'div',
        propsData: {},
      }),
    },
  },

  /**
   * The Nuxt Fetch hook.
   *
   * Loads the Druxt module data and applies a wrapper component as required.
   *
   * If your component has an existing `fetch` method, you must manually invoke
   * the `DruxtComponentMixin.fetch()` hook.
   *
   * @see {@link https://nuxtjs.org/api/pages-fetch/}
   *
   * @example @lang vue <caption>Manually invoking DruxtComponentMixin.fetch().</caption>
   * <script>
   * import { DruxtComponentMixin } from 'druxt'
   * export default {
   *   mixins: [DruxtComponentMixin],
   *
   *   async fetch {
   *     await DruxtComponentMixin.fetch.call(this)
   *   }
   * }
   * </script>
   */
  async fetch() {
    deprecated('druxtcomponentmixin')

    // @todo - check for this.$druxt plugin.
    const druxt = new DruxtClass()
    const moduleData = await druxt.getModuleData(this)

    this.component.propsData = moduleData.propsData || {}

    if (!moduleData.componentOptions) {
      return
    }

    const options = druxt.getComponents(this, moduleData.componentOptions, true)
    this.component.options = options.map((item) => item.pascal)
    const available = options.filter((item) => item.global)
    if (!available.length) {
      return
    }

    this.component.is = available[0].pascal
  },
}

export { DruxtComponentMixin }
