<script setup lang="ts">
defineOptions({ name: 'EntityFormPage' })
// The page to edit, from the query, as a site's edit route would give it. A page, as auth adds its own routes.
const uuid = useRequestURL().searchParams.get('uuid') || undefined
</script>

<template>
  <main>
    <DruxtEntityForm v-if="uuid" type="node--page" :uuid="uuid" />
  </main>
</template>
