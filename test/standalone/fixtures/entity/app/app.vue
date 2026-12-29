<script setup lang="ts">
// `?recipe=<uuid>&include=<field>` renders that recipe alone, with the include set on it.
const { recipe, include } = useRoute().query
</script>

<template>
  <DruxtEntity v-if="recipe" type="node--recipe" :uuid="String(recipe)" mode="full" :settings="{ query: { include: [String(include)] } }" />
  <NuxtPage v-else />
</template>
