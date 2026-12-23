<template>
  <div>
    <DruxtEntity v-if="propsData" v-bind="propsData" />
  </div>
</template>

<script>
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { DruxtBlocksBlockMixin } from 'druxt-blocks'

/**
 * Block Content block.
 *
 * _This component is intended to be rendered by the `<DruxtBlock />`
 * component._
 *
 * - Renders Block Content JSON:API resources via the DruxtEntity component.
 *
 * @example
 * <DruxtBlock
 *   uuid="baefa4d3-9517-4413-8b9e-975c8affb8ac"
 * />
 *
 * @see {@link ../DruxtBlock|DruxtBlock}
 */
export default {
  name: 'DruxtBlockBlockContent',

  /**
   * Vue.js Mixins.
   *
   * @see {@link /api/packages/blocks/mixins/block|DruxtBlocksBlockMixin}
   */
  mixins: [DruxtBlocksBlockMixin],

  data: () => ({
    shownPropsData: false,
    shownBlockId: null,
  }),

  async fetch() {
    await this.$store.dispatch('druxt/getResource', {
      prefix: this.langcode,
      type: this.block.type,
      id: this.block.id,
      query: new DrupalJsonApiParams().addFields(this.block.type, [
        'dependencies',
      ]),
    })
  },

  /**
   * Vue.js Computed properties.
   */
  computed: {
    /**
     * Properties for the block's content in the current language.
     *
     * @type {object|boolean}
     */
    storedPropsData: ({ $store, block, langcode }) => {
      // The store may not hold the resource yet, or hold it no longer.
      const stored = ((($store.state.druxt.resources || {})[block.type] || {})[
        block.id
      ] || {})[langcode]
      const data = (stored || {}).data
      if (!((data || {}).attributes || {}).dependencies) return false

      const parts = data.attributes.dependencies.content[0].split(':')

      return {
        key: data.attributes.dependencies.content[0],
        langcode,
        type: `${parts[0]}--${parts[1]}`,
        uuid: parts[2],
      }
    },

    /**
     * Properties to pass through to Druxt for the Entity module.
     *
     * The block shows its last resolved language until the new copy is in the
     * store, then changes to it. Retained props are only used for the block
     * they belong to.
     *
     * @type {object|boolean}
     *
     * @see {@link /api/packages/entity/components/DruxtEntity|DruxtEntity}
     */
    propsData: (vm) => {
      if (vm.storedPropsData) return vm.storedPropsData
      return vm.$fetchState.pending && vm.shownBlockId === vm.block.id
        ? vm.shownPropsData
        : false
    },
  },

  /**
   * Vue.js Watch properties.
   */
  watch: {
    storedPropsData: {
      immediate: true,
      handler(value) {
        if (value) {
          this.shownPropsData = value
          this.shownBlockId = this.block.id
        }
      },
    },

    /**
     * Fetches the block in the new language. The component is reused when
     * the page changes language, and the store keeps each language's copy
     * apart, so the copy already fetched is for the old language only.
     *
     * Nuxt 2's `$fetch()` returns a fetch that is still running, and that
     * fetch has the old language. The watcher waits for it to end first.
     */
    async langcode() {
      if (this._fetchPromise) await this._fetchPromise
      if (this._isDestroyed) return
      return this.$fetch()
    },
  },
}
</script>
