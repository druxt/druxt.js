<template>
  <NuxtLink v-if="to" :to="to" class="taxonomy-term">{{
    entity.attributes.name
  }}</NuxtLink>
  <span v-else v-text="entity.attributes.name" />
</template>

<script>
import { DruxtEntityMixin } from 'druxt-entity'

export default {
  mixins: [DruxtEntityMixin],

  computed: {
    to: ({ $druxt, entity }) => {
      if (!entity.attributes.path) return undefined

      // Under the URL prefix Drupal serves the language at, which needn't be its langcode.
      const { alias, langcode } = entity.attributes.path
      const prefix = $druxt.urlPrefix(langcode)
      return prefix ? `/${prefix}${alias}` : alias
    },
  },

  druxt: {
    query: {
      fields: ['name', 'path'],
    },
  },
}
</script>

<style scoped>
.taxonomy-term {
  display: inline-block;
  padding: 3px 10px;
  border: 1px solid var(--rule);
  color: var(--ink);
}
.taxonomy-term:hover {
  border-color: var(--ink);
}
</style>
