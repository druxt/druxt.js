<script>
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'
import { mapActions } from 'vuex'

// The resource type and query a block is fetched with. The fields come from
// the `blocks.query.fields` option, and a block found by its ID is filtered
// to that ID.
const blockQuery = ({ $druxt, id, uuid }) => {
  const type = 'block--block'
  const query = new DrupalJsonApiParams()
  const fields = (($druxt.settings.blocks || {}).query || {}).fields
  if (Array.isArray(fields)) {
    query.addFields(type, [
      ...fields,
      // DruxtBlockBlockContent finds its entity in the block's dependencies.
      'dependencies',
      'plugin',
      'region',
      'settings',
      'theme',
    ])
  }
  if (!uuid && id) query.addFilter('drupal_internal__id', id)
  return { type, query }
}

/**
 * The DruxtBlock component renders a Drupal Block by UUID or by its block
 * placement machine name.
 *
 * While the DruxtBlock component can't automatically render every Drupal block,
 * it does provide the Block settings to a targeted Druxt wrapper component for
 * manual theming.
 *
 * @see https://druxtjs.org/modules/blocks
 *
 * @example <caption>Render a block using **id**</caption> @lang vue
 * <DruxtBlock id="umami_branding" />
 *
 * @example <caption>Render a block using **uuid**</caption> @lang vue
 * <DruxtBlock uuid="59104acd-88e1-43c3-bd5f-35800f206394" />
 *
 * @example <caption>DruxtBlock Wrapper component boilerplate</caption> @lang vue
 * <template>
 *   <DruxtDebug :json="block" />
 * </template>
 *
 * <script>
 * import { DruxtBlocksBlockMixin } from 'druxt-blocks'
 * export default {
 *   mixins: [DruxtBlocksBlockMixin]
 * }
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @example <caption>DruxtBlock default slot (template injection)</caption> @lang vue
 * <DruxtBlock id="umami_branding">
 *   <template #default="{ block }">
 *     <!-- Do whatever you want here -->
 *     <DruxtDebug :json="block" />
 *   </template>
 * </DruxtBlock>
 */
export default {
  name: 'DruxtBlock',

  extends: DruxtModule,

  /**
   * The DruxtBlock component requires either the `uuid` or `id` property.
   */
  props: {
    /**
     * The block placement machine name, as configured on Drupal's Block layout
     * page (/admin/structure/block).
     *
     * @type {string}
     * @default null
     *
     * @example @lang vue
     * <DruxtBlock id="umami_branding" />
     */
    id: {
      type: String,
      default: null,
    },

    /**
     * The Block Entity UUID.
     *
     * If used, the **id** prop will be ignored.
     *
     * @type {string}
     * @default null
     *
     * @example @lang vue
     * <DruxtBlock uuid="59104acd-88e1-43c3-bd5f-35800f206394" />
     */
    uuid: {
      type: String,
      default: null,
    },
  },

  /**
   * Provides the fetched Block resource state.
   *
   * @property {object} resource - The JSON:API resource object.
   */
  data: () => ({
    resource: {},
  }),

  fetchKey(getCounter) {
    const parts = ['DruxtBlock', this.uuid || this.id].filter((o) => o)
    return [...parts, getCounter(parts.join(':'))].join(':')
  },

  /** */
  computed: {
    /**
     * The Block entity data.
     *
     * @param {object} vm - The component ViewModel.
     * @param {object} vm.resource - The Block JSON:API resource.
     * @return {object} The Block entity JSON:API resource data.
     */
    block: ({ resource }) => (resource || {}).data,
  },

  watch: {
    id() {
      this.$fetch()
    },

    uuid() {
      this.$fetch()
    },
  },

  methods: {
    /**
     * Maps Vuex action to methods.
     */
    ...mapActions({
      getCollection: 'druxt/getCollection',
      getResource: 'druxt/getResource',
    }),
  },

  /**
   * Druxt module configuration.
   */
  druxt: {
    /**
     * Provides the available component naming options for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} context.block - The Block entity data.
     * @returns {ComponentOptions}
     */
    componentOptions: ({ block }) => {
      if (!block) return []

      // Get Plugin and Plugin ID data.
      let plugin = block.attributes.plugin || ''
      let pluginId = null
      if (plugin.includes(':')) {
        ;[plugin, pluginId] = plugin.split(':')
      }

      // Construct component options.
      const componentOptions = []
      if (pluginId) {
        componentOptions.push([
          plugin,
          pluginId,
          block.attributes.region,
          block.attributes.theme,
        ])
        componentOptions.push([plugin, pluginId, block.attributes.theme])
      }
      componentOptions.push([
        plugin,
        block.attributes.region,
        block.attributes.theme,
      ])
      componentOptions.push([plugin, block.attributes.theme])
      componentOptions.push(['default'])
      return componentOptions
    },

    /**
     * Fetches the Block JSON:API resource by either UUID or ID.
     */
    async fetchConfig() {
      // A language switch while a request runs leaves its result for the fetch
      // the switch starts.
      const lang = this.lang
      const { type, query } = blockQuery(this)

      // Fetch Block by UUID.
      if (this.uuid) {
        const id = this.uuid
        const resource = await this.getResource({
          id,
          prefix: lang,
          type,
          query,
        })
        if (this.isFetchCurrent(lang)) this.resource = resource
      }

      // Fetch Block by placement machine name (drupal_internal__id).
      else if (this.id) {
        const collection = await this.getCollection({
          prefix: lang,
          type,
          query,
        })
        if (this.isFetchCurrent(lang))
          this.resource = { data: collection.data[0] }
      }
    },

    /**
     * Says whether the block is still in the store: its resource for a UUID,
     * or the collection that found it for an ID. After a flush, such as
     * `druxt/clearCache` on a sign-out, the block fetches again.
     *
     * @param {object} vm - The module component ViewModel.
     * @returns {{key: string, held: boolean}}
     */
    stored: (vm) => {
      const key = JSON.stringify([vm.uuid, vm.id, vm.lang])
      if (vm.uuid) {
        return {
          key,
          held: !!((vm.$store.state.druxt.resources['block--block'] || {})[
            vm.uuid
          ] || {})[vm.lang],
        }
      }
      return {
        key,
        held:
          !!vm.id &&
          vm.$store.getters['druxt/hasCollection']({
            ...blockQuery(vm),
            prefix: vm.lang,
          }),
      }
    },

    /**
     * Provides propsData for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object} context.block - The Block entity data.
     * @returns {PropsData}
     */
    propsData: ({ block }) => ({ block }),

    /**
     * Provides the scoped slots object for the Module render function.
     *
     * A default slot is provided with debug information if Nuxt is in
     * development mode.
     *
     * @param {Function} h - The Vue createElement function.
     * @return {ScopedSlots} The Scoped slots object.
     */
    slots(h) {
      const scopedSlots = {}

      // Debug data.
      /* @slot Debug information */
      scopedSlots.default = () => {
        let summary, description

        if ((this.block || {}).attributes) {
          summary = `Missing Vue template for the '${this.block.attributes.drupal_internal__id}' block`
          description = [
            h(
              'p',
              `Create a Druxt theme component to render the "${this.block.attributes.settings.label}" block.`,
            ),
          ]
          // Ensure an ID or UUID.
        } else if (!this.id && !this.uuid) {
          summary = "Missing required 'id' or 'uuid' prop."
          description = [
            h(
              'p',
              "The DruxtBlock component requires either the 'id' or 'uuid' prop to be set.",
            ),
          ]
        }

        return h('DruxtDebug', { props: { summary } }, [
          h('div', description),
          !!this.component.options.length &&
            h('DruxtDevelTemplate', {
              props: { options: this.component.options },
            }),
          !!this.block &&
            h('details', [
              h('summary', 'JSON:API resource'),
              h('pre', [h('code', [JSON.stringify(this.block, null, '  ')])]),
            ]),
        ])
      }

      return scopedSlots
    },

    /**
     * Druxt development template tool configuration.
     */
    template: {
      debug: 'block',
      mixins: {
        DruxtBlocksBlockMixin: 'druxt-blocks',
      },
      slots: false,
    },
  },
}

/**
 * Provides the available naming options for the wrapper component.
 *
 * @typedef {array[]} ComponentOptions
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @example @lang js
 * [
 *   'DruxtBlock[Plugin][PluginId][Region][Theme][Langcode]',
 *   'DruxtBlock[Plugin][PluginId][Region][Theme]',
 *   'DruxtBlock[Plugin][PluginId][Theme][Langcode]',
 *   'DruxtBlock[Plugin][PluginId][Theme]',
 *   'DruxtBlock[Plugin][Region][Theme][Langcode]',
 *   'DruxtBlock[Plugin][Region][Theme]',
 *   'DruxtBlock[Plugin][Theme][Langcode]',
 *   'DruxtBlock[Plugin][Theme]',
 *   'DruxtBlock[Default][Langcode]',
 *   'DruxtBlock[Default]',
 * ]
 *
 * @example <caption>Umami Branding block</caption> @lang js
 * [
 *   'DruxtBlockSystemBrandingBlockHeaderUmamiEn',
 *   'DruxtBlockSystemBrandingBlockHeaderUmami',
 *   'DruxtBlockSystemBrandingBlockHeaderEn',
 *   'DruxtBlockSystemBrandingBlockHeader',
 *   'DruxtBlockSystemBrandingBlockUmamiEn',
 *   'DruxtBlockSystemBrandingBlockUmami',
 *   'DruxtBlockSystemBrandingBlockEn',
 *   'DruxtBlockSystemBrandingBlock',
 *   'DruxtBlockDefaultEn',
 *   'DruxtBlockDefault',
 * ]
 */

/**
 * Provides settings for the Blocks module, via the `nuxt.config.js`
 * `druxt.blocks` object.
 *
 * @typedef {object} ModuleSettings
 * @param {string[]} fields - An array of fields to filter from the JSON:API Resource.
 *
 * @example @lang js
 * {
 *   fields: [],
 * }
 *
 * @example <caption>nuxt.config.js</caption> @lang js
 * export default {
 *   druxt: {
 *     blocks: {
 *       query: {
 *         fields: ['dependencies'],
 *       },
 *     },
 *   },
 * }
 */

/**
 * Provides propsData for use in the wrapper component.
 *
 * @typedef {object} PropsData
 * @param {object} block - The Block Entity data.
 *
 * @example @lang js
 * {
 *   block: {
 *     attributes: {},
 *     id: '59104acd-88e1-43c3-bd5f-35800f206394',
 *     links: {},
 *     relationships: {},
 *     type: 'block--block',
 *   },
 * }
 */

/**
 * Provides scoped slots for use in the wrapper component.
 *
 * @typedef {object} ScopedSlots
 * @param {function} default - Debug information if Nuxt is in development mode.
 */
</script>
