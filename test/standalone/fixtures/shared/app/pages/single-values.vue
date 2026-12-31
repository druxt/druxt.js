<template>
  <div>
    <main>
      <DruxtField :schema="schema('field_cooking_time', 'number_integer')" :model-value="30" />
      <DruxtField :schema="schema('field_difficulty', 'list_default')" model-value="medium" />
    </main>
    <aside>
      <DruxtField :schema="{ ...schema('field_caption', 'string'), label: { text: 'Caption', position: 'visually_hidden' } }" model-value="A quiche" />
    </aside>
  </div>
</template>

<script setup lang="ts">
/** A single-value field's view schema, with no label unless given one. */
const schema = (id: string, type: string) => ({
  id,
  description: '',
  label: { text: null, position: null },
  required: false,
  type,
  weight: 0,
  cardinality: 1,
  thirdPartySettings: {},
  settings: { config: {}, display: {} },
  config: { entityType: 'node', bundle: 'recipe', mode: 'default', schemaType: 'view', filter: [], href: '' },
})
</script>
