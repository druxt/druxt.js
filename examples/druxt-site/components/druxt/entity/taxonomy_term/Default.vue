<template>
  <NuxtLink v-if="to" :to="to" class="taxonomy-term">{{
    entity.attributes.name
  }}</NuxtLink>
  <span v-else v-text="entity.attributes.name" />
</template>

<script>
import { DruxtEntityMixin } from 'druxt-entity'
import { entityPath } from '~/utils/entityPath'

export default {
  mixins: [DruxtEntityMixin],

  computed: {
    // The alias under its language's URL prefix, or Drupal's own path for an entity without one.
    to: ({ $druxt, entity }) => entityPath($druxt, entity),
  },

  druxt: {
    query: {
      fields: ['drupal_internal__tid', 'name', 'path'],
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
