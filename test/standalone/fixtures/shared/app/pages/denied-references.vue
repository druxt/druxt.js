<template>
  <main>
    <section class="rendered">
      <DruxtField :schema="schema('entity_reference_entity_view')" :model-value="{ data: { type: 'node--recipe', id: MISSING } }" relationship />
    </section>
    <section class="unknown">
      <DruxtField :schema="schema('a_formatter_druxt_does_not_know')" :model-value="{ data: { type: 'node--recipe', id: MISSING } }" relationship />
    </section>
  </main>
</template>

<script setup lang="ts">
// A node Drupal doesn't have, so its request is refused.
const MISSING = '00000000-0000-4000-8000-000000000000'

/** A reference field's view schema, with the formatter given. */
const schema = (type: string) => ({
  id: 'field_related',
  description: '',
  label: { text: null, position: null },
  required: false,
  type,
  weight: 0,
  cardinality: 1,
  thirdPartySettings: {},
  settings: { config: {}, display: { view_mode: 'teaser' } },
  config: { entityType: 'node', bundle: 'recipe', mode: 'default', schemaType: 'view', filter: [], href: '' },
})
</script>
