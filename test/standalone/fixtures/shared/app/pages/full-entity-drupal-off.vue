<template>
  <main>
    <DruxtRouter path="/en/recipes/borscht-with-pork-ribs">
      <template #default="{ route }">
        <DruxtEntity v-if="route?.entity" :type="route.props.type" :uuid="route.entity.uuid" mode="full" :wrapper="false" />
      </template>
    </DruxtRouter>
  </main>
</template>

<script setup lang="ts">
// Drupal publishes the title setting off, as a site with a page title block would.
setDrupalSettings('default', { public: { entity: { label: false } } })
</script>
