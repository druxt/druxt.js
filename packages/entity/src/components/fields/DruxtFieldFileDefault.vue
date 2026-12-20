<template>
  <component
    :is="wrapper.component"
    v-if="!$fetchState.pending"
    v-bind="wrapper.props"
  >
    <!-- Label: Above -->
    <div v-if="$scopedSlots['label-above']">
      <slot name="label-above" />
    </div>

    <!-- Label: Inline -->
    <slot v-if="$scopedSlots['label-inline']" name="label-inline" />

    <!-- Items -->
    <nuxt-link
      v-for="entity of entities"
      :key="entity.id"
      :to="
        entity.attributes.uri.value.replace(
          'public://',
          '/sites/default/files/',
        )
      "
    >
      {{ entity.attributes.filename }}
    </nuxt-link>
  </component>
</template>

<script>
import { deprecated, DruxtFieldMixin } from 'druxt-entity'

import { mapActions } from 'vuex'

/**
 * Renders a file field's items as links to the referenced files.
 * @deprecated in druxt-entity:0.16.0 and is removed from druxt-entity:2.0.0.
 *   Use a field wrapper component resolved by the component suggestion system
 *   instead.
 * @see https://druxtjs.org/modules/entity/deprecations#druxtfieldfiledefault
 */
export default {
  name: 'DruxtFieldFileDefault',

  mixins: [DruxtFieldMixin],

  /**
   * Provides the fetched file resources for rendering.
   *
   * @property {object[]} entities - The File JSON:API resources referenced by the field items.
   */
  data: () => ({
    entities: [],
  }),

  async fetch() {
    for (const delta in this.items) {
      const item = this.items[delta]
      const resource = await this.getResource({
        id: item.uuid,
        type: item.type,
      })
      this.entities[delta] = resource.data
    }
  },

  mounted() {
    // A component that extends this one runs this hook too, and warns for
    // itself.
    if (this.$options.name !== 'DruxtFieldFileDefault') return
    deprecated('druxtfieldfiledefault')
  },

  methods: {
    /**
     * Maps `druxt/getResource` Vuex action to `this.getResource`.
     */
    ...mapActions({
      getResource: 'druxt/getResource',
    }),
  },
}
</script>
