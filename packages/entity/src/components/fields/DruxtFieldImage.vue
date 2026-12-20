<template>
  <component
    :is="wrapper.component"
    v-if="entities && typeof entities[0] !== 'undefined'"
    v-bind="wrapper.props"
  >
    <!-- Label: Above -->
    <div v-if="$scopedSlots['label-above']">
      <slot name="label-above" />
    </div>

    <!-- Label: Inline -->
    <slot v-if="$scopedSlots['label-inline']" name="label-inline" />

    <!-- Items -->
    <img
      v-for="entity of entities"
      :key="entity.id"
      :src="
        entity.attributes.uri.value.replace(
          'public://',
          '/sites/default/files/',
        )
      "
    />
  </component>
</template>

<script>
import { deprecated } from 'druxt-entity'
import DruxtFieldFileDefault from './DruxtFieldFileDefault.vue'

/**
 * Renders an image field's items as HTML image elements.
 * @deprecated in druxt-entity:0.16.0 and is removed from druxt-entity:2.0.0.
 *   Use a field wrapper component resolved by the component suggestion system
 *   instead.
 * @see https://druxtjs.org/modules/entity/deprecations#druxtfieldimage
 */
export default {
  name: 'DruxtFieldImage',
  extends: DruxtFieldFileDefault,
  mounted() {
    deprecated('druxtfieldimage')
  },
}
</script>
