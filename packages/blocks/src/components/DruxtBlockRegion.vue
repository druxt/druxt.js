<script>
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'
import { mapActions, mapState } from 'vuex'

// Keep the path or prefix as written if its percent-encoding is invalid.
const decodePath = (text) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

// Only `*` is a wildcard. Match the literal parts in order.
const matchesPath = (path, pattern) => {
  const parts = pattern.split('*')
  if (parts.length === 1) return path === pattern
  if (!path.startsWith(parts[0])) return false

  let offset = parts[0].length
  for (let i = 1; i < parts.length - 1; i++) {
    const index = path.indexOf(parts[i], offset)
    if (index === -1) return false
    offset = index + parts[i].length
  }
  return path.slice(offset).endsWith(parts[parts.length - 1])
}

// A region fetches the published blocks of its region and theme, by weight.
const regionCollection = ({ name, theme }) => {
  const type = 'block--block'
  const query = new DrupalJsonApiParams()
    .addFilter('region', name)
    .addFilter('status', '1')
    .addFilter('theme', theme)
    .addSort('weight')
    .addFields(type, ['drupal_internal__id', 'visibility', 'weight'])
  return { type, query }
}

/**
 * The DruxtBlockRegion component renders visible blocks based on region and
 * theme.
 *
 * All blocks, including those not visible, are provided as slots for the Druxt
 * Wrapper component.
 *
 * @see https://druxtjs.org/modules/blocks
 *
 * @example @lang vue
 * <DruxtBlockRegion name="header" theme="umami" />
 *
 * @example <caption>DruxtBlockRegion Wrapper component boilerplate</caption> @lang vue
 * <template>
 *   <DruxtDebug :json="blocks" />
 * </template>
 *
 * <script>
 * import { DruxtBlocksRegionMixin } from 'druxt-blocks'
 * export default {
 *   mixins: [DruxtBlocksRegionMixin]
 * }
 *
 * @see {@link https://druxtjs.org/explanation/component-resolution|Component resolution}
 *
 * @example <caption>DruxtBlockRegion default slot (template injection)</caption> @lang vue
 * <DruxtBlockRegion name="header" theme="umami">
 *   <template #default="{ blocks }">
 *     <!-- Do whatever you want here -->
 *     <DruxtDebug :json="blocks" />
 *   </template>
 * </DruxtBlockRegion>
 */
export default {
  name: 'DruxtBlockRegion',

  extends: DruxtModule,

  /** */
  props: {
    /**
     * A region machine name from the Drupal theme's block layout
     * (/admin/structure/block).
     *
     * @type {string}
     * @default content
     *
     * @example @lang vue
     * <DruxtBlockRegion name="header" :theme="theme" />
     */
    name: {
      type: String,
      default: 'content',
    },

    /**
     * The machine name of the Drupal theme that provides the block layout.
     *
     * @type {string}
     * @required
     *
     * @example @lang vue
     * <DruxtBlockRegion theme="umami" />
     */
    theme: {
      type: String,
      required: true,
    },
  },

  /**
   * Provides the fetched Block resources for the region.
   *
   * @property {object[]} blocks - The Block JSON:API resources.
   */
  data: () => ({
    blocks: [],
  }),

  fetchKey(getCounter) {
    const parts = ['DruxtBlockRegion', this.name].filter((o) => o)
    return [...parts, getCounter(parts.join(':'))].join(':')
  },

  /**
   * @vue-computed {object} route The current Route from the [DruxtRouter vuex store](https://druxtjs.org/api/packages/router/stores/router).
   */
  computed: {
    ...mapState('druxtRouter', {
      route: (state) => state.route,
    }),
  },

  watch: {
    name() {
      this.$fetch()
    },

    theme() {
      this.$fetch()
    },
  },

  methods: {
    /**
     * Checks if a given block should be visible.
     *
     * Drupal's Pages setting matches paths regardless of case. `*` matches any
     * text and `<front>` matches the home page. A block set to hide on the
     * listed pages appears only when none of them match.
     * On an aliased page, a page matches the alias or the entity's system path,
     * such as `/node/1`, as Drupal's request path condition does.
     *
     * @param {object} block - The Block entity object.
     *
     * @return {boolean} `true` if the block should be rendered on the current route.
     */
    isVisible(block) {
      // Request path visibility conditions.
      if ((block.attributes.visibility || {}).request_path) {
        const { pages, negate } = block.attributes.visibility.request_path

        // Remove the language's URL prefix from the resolved path before
        // comparing. The prefix needn't be the langcode, and a path can write
        // it percent-encoded.
        const path = this.route.resolvedPath || ''
        const segment = path.split('/')[1] || ''
        const prefix =
          typeof (this.$druxt || {}).urlPrefix === 'function'
            ? this.$druxt.urlPrefix(this.lang)
            : this.lang
        const resolvedPath = decodePath(
          prefix && decodePath(segment) === decodePath(prefix)
            ? path.slice(segment.length + 1)
            : path,
        ).toLowerCase()

        // The system path of the page's entity, when it differs from the alias.
        const { type, id } = this.route.entity || {}
        const systemPath =
          type && id
            ? `/${type === 'taxonomy_term' ? 'taxonomy/term' : type}/${id}`.toLowerCase()
            : null

        const matches = pages
          .toLowerCase()
          .split(/[\r\n]+/)
          .filter(Boolean)
          .some((page) =>
            page === '<front>'
              ? this.route.isHomePath
              : matchesPath(resolvedPath, page) ||
                (systemPath !== null && matchesPath(systemPath, page)),
          )
        return negate ? !matches : matches
      }

      // Default to true.
      // @todo Add support for other visibility plugins.
      return true
    },

    /**
     * Maps `druxt/getCollection` Vuex action to `this.getCollection`.
     */
    ...mapActions({
      getCollection: 'druxt/getCollection',
    }),
  },

  /**
   * DruxtModule configuration.
   */
  druxt: {
    /**
     * Provides the available component naming options for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {string} context.name - The region machine name.
     * @param {string} context.theme - The Drupal theme machine name.
     * @returns {ComponentOptions}
     */
    componentOptions: ({ name, theme }) => [[name, theme], ['default']],

    /**
     * Fetches all blocks by region and theme.
     */
    async fetchConfig() {
      // A language switch while a request runs leaves its result for the fetch
      // the switch starts.
      const lang = this.lang
      const collection = await this.getCollection({
        ...regionCollection(this),
        prefix: lang,
      })
      if (this.isFetchCurrent(lang)) this.blocks = collection.data
    },

    /**
     * Says whether the region's blocks are still in the store, keyed by the
     * region, theme and language. After a flush, such as `druxt/clearCache` on
     * a sign-out, the region fetches them again.
     *
     * @param {object} vm - The module component ViewModel.
     * @returns {{key: string, held: boolean}}
     */
    stored: (vm) => ({
      key: JSON.stringify([vm.name, vm.theme, vm.lang]),
      held: vm.$store.getters['druxt/hasCollection']({
        ...regionCollection(vm),
        prefix: vm.lang,
      }),
    }),

    /**
     * Provides propsData for the DruxtWrapper.
     *
     * @param {object} context - The module component ViewModel.
     * @param {object[]} context.blocks - The Block JSON:API resources for the region.
     * @param {string} context.name - The region machine name.
     * @param {string} context.theme - The Drupal theme machine name.
     * @returns {PropsData}
     */
    propsData: ({ blocks, name, theme }) => ({ blocks, name, theme }),

    /**
     * Provides the scoped slots object for the Module render function.
     *
     * A scoped slot is provided for each block in the region, regardless of
     * visibility.
     *
     * The `default` slot will render all blocks, filtered by route visibility.
     *
     * @return {ScopedSlots} The Scoped slots object.
     *
     * @example <caption>DruxtBlockRegion**Name**.vue</caption> @lang vue
     * <template>
     *   <div v-if="default">
     *     <slot />
     *   </div>
     *
     *   <div v-else>
     *     <slot name="umami_branding" />
     *   </div>
     * </template>
     * @param {Function} h - The Vue createElement function.
     */
    slots(h) {
      // Build scoped slots for each block.
      const scopedSlots = {}
      this.blocks.map((block) => {
        scopedSlots[block.attributes.drupal_internal__id] = (attrs) => {
          delete (attrs || {})['data-fetch-key']
          return h('DruxtBlock', {
            attrs,
            key: block.attributes.drupal_internal__id,
            props: {
              langcode: this.langcode,
              uuid: block.id,
            },
            ref: block.attributes.drupal_internal__id,
          })
        }
      })

      // Build default slot.
      scopedSlots.default = (attrs) =>
        h(
          'div',
          this.blocks.map((block) =>
            this.isVisible(block)
              ? scopedSlots[block.attributes.drupal_internal__id](attrs)
              : false,
          ),
        )

      return scopedSlots
    },

    /**
     * Druxt development template tool configuration.
     */
    template: {
      debug: '{ blocks, name, theme }',
      mixins: {
        DruxtBlocksRegionMixin: 'druxt-blocks',
      },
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
 *   'DruxtBlockRegion[Name][Theme][Langcode]',
 *   'DruxtBlockRegion[Name][Theme]',
 *   'DruxtBlockRegion[Name][Langcode]',
 *   'DruxtBlockRegion[Name]',
 *   'DruxtBlockRegion[Default][Langcode]',
 *   'DruxtBlockRegion[Default]',
 * ]
 *
 * @example <caption>Banner top - Umami</caption> @lang js
 * [
 *   'DruxtBlockRegionBannerTopUmamiEn',
 *   'DruxtBlockRegionBannerTopUmami',
 *   'DruxtBlockRegionBannerTopEn',
 *   'DruxtBlockRegionBannerTop',
 *   'DruxtBlockRegionDefaultEn',
 *   'DruxtBlockRegionDefault',
 * ]
 */

/**
 * Provides propsData for use in the wrapper component.
 *
 * @typedef {object} PropsData
 * @param {object[]} blocks - The Block JSON:API resources.
 * @param {string} name - The region machine name.
 * @param {string} theme - The Drupal theme machine name.
 *
 * @example @lang js
 * {
 *   blocks: [{
 *     attributes: {},
 *     id: '59104acd-88e1-43c3-bd5f-35800f206394',
 *     links: {},
 *     relationships: {},
 *     type: 'block--block',
 *   }],
 *   name: 'banner_top,
 *   theme: 'umami',
 * }
 */

/**
 * Provides scoped slots for use in the wrapper component.
 *
 * @typedef {object} ScopedSlots
 * @param {function} [drupal_internal__id] - Slot per block.
 * @param {function} default - All blocks, filtered by route visibility.
 *
 * @example <caption>DruxtBlockRegion**Name**.vue</caption> @lang vue
 * <template>
 *   <div v-if="default">
 *     <slot />
 *   </div>
 *
 *   <div v-else>
 *     <slot name="umami_branding" />
 *   </div>
 * </template>
 */
</script>
