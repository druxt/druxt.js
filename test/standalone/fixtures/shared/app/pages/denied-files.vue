<template>
  <main>
    <section class="many">
      <DruxtField :schema="schema(-1)" :model-value="{ data: [{ type: 'file--file', id: MISSING }] }" relationship />
    </section>
    <section class="one">
      <DruxtField :schema="schema(1)" :model-value="{ data: { type: 'file--file', id: MISSING } }" relationship />
    </section>
  </main>
</template>

<script setup lang="ts">
// A file Drupal doesn't have, so its request answers 404.
const MISSING = '00000000-0000-4000-8000-000000000000'

/** An image field's view schema, with the cardinality given. */
const schema = (cardinality: number) => ({
  id: 'field_image',
  description: '',
  label: { text: null, position: null },
  required: false,
  type: 'image',
  weight: 0,
  cardinality,
  thirdPartySettings: {},
  settings: { config: {}, display: {} },
  config: { entityType: 'node', bundle: 'recipe', mode: 'default', schemaType: 'view', filter: [], href: '' },
})
</script>
