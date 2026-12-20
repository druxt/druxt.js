<template>
  <NuxtLink :to="to">
    <h2 v-text="title" />
    <slot name="field_media_image" />
  </NuxtLink>
</template>

<script>
import { DruxtEntityMixin } from 'druxt-entity'
export default {
  mixins: [DruxtEntityMixin],
  computed: {
    title: ({ entity }) => entity.attributes.title,
    to: ({ $druxt, entity }) => {
      // Under the URL prefix Drupal serves the language at, which needn't be its langcode.
      const { alias, langcode } = entity.attributes.path
      const prefix = $druxt.urlPrefix(langcode)
      return prefix ? `/${prefix}${alias}` : alias
    },
  },
  druxt: {
    query: {
      fields: ['path', 'field_media_image', 'title'],
    },
  },
}
</script>
