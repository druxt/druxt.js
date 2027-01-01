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

  /**
   * Vue.js Data object.
   *
   * The fetch sets `propsData` once it ends, so a language switch leaves the
   * block on the page until the next language loads.
   *
   * @property {(object|boolean)} propsData - Properties to pass through to Druxt for the Entity module.
   *
   * @see {@link /api/packages/entity/components/DruxtEntity|DruxtEntity}
   */
  data: () => ({
    propsData: false,
  }),

  async fetch() {
    const { block, langcode } = this
    const resource = await this.$store.dispatch('druxt/getResource', {
      prefix: langcode,
      type: block.type,
      id: block.id,
      query: new DrupalJsonApiParams().addFields(block.type, ['dependencies']),
    })

    // Another language or block by now has a fetch of its own.
    if (block.id !== this.block.id || langcode !== this.langcode) return

    // Drupal may not have returned the resource.
    const { dependencies } = ((resource || {}).data || {}).attributes || {}
    if (!dependencies) {
      this.propsData = false
      return
    }

    const key = dependencies.content[0]
    const [entityType, bundle, uuid] = key.split(':')
    this.propsData = { key, langcode, type: `${entityType}--${bundle}`, uuid }
  },

  /**
   * Nuxt fetch key.
   *
   * @param {Function} getCounter - Returns the next number for a key.
   * @return {string} The fetch key, with the block's ID.
   */
  fetchKey(getCounter) {
    const parts = ['DruxtBlockBlockContent', this.block.id]
    return [...parts, getCounter(parts.join(':'))].join(':')
  },

  /**
   * Vue.js Watch properties.
   */
  watch: {
    /**
     * Fetches again when the parent passes the block anew, as its content can
     * have changed. When it is another block, the old one is taken off the page
     * first.
     *
     * @param {object} to - The new block.
     * @param {object} from - The previous block.
     */
    block(to, from) {
      if (to.id !== from.id) this.propsData = false
      return this.fetchAgain()
    },

    /**
     * Fetches the block in the new language. The component is reused when
     * the page changes language, and the store keeps each language's copy
     * apart, so the copy already fetched is for the old language only.
     */
    langcode() {
      return this.fetchAgain()
    },
  },

  methods: {
    /**
     * Fetches again once a running fetch ends. Nuxt 2's `$fetch()` returns a
     * fetch that is still running, and that fetch has the old block or
     * language.
     *
     * @private
     */
    async fetchAgain() {
      if (this._fetchPromise) await this._fetchPromise
      if (this._isDestroyed) return
      return this.$fetch()
    },
  },
}
</script>
