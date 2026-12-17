<template>
  <NuxtLink :to="to">
    <h2 v-text="title" />
    <slot name="field_media_image" />
  </NuxtLink>
</template>

<script>
import { DruxtEntityMixin } from 'druxt-entity'
import { entityPath } from '~/utils/entityPath'
export default {
  mixins: [DruxtEntityMixin],
  computed: {
    title: ({ entity }) => entity.attributes.title,
    // The alias under its language's URL prefix, or Drupal's own path for an entity without one.
    to: ({ $druxt, entity }) => entityPath($druxt, entity),
  },
  druxt: {
    query: {
      fields: ['drupal_internal__nid', 'path', 'field_media_image', 'title'],
    },
  },
}
</script>
