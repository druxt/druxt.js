<template>
  <main>
    <DruxtField :schema="schema" model-value="2021-10-25T00:48:44+00:00" />
  </main>
</template>

<script setup lang="ts">
// A timestamp field in the medium format, as a display configures one.
const schema = {
  id: 'created',
  description: '',
  label: { text: null, position: 'hidden' },
  required: false,
  type: 'timestamp',
  weight: 0,
  thirdPartySettings: {},
  settings: { config: {}, display: { date_format: 'medium', custom_date_format: '', timezone: 'Australia/Sydney', tooltip: { date_format: 'long', custom_date_format: '' } } },
  config: { entityType: 'node', bundle: 'page', mode: 'full', schemaType: 'view', filter: [], href: '' },
}
</script>
