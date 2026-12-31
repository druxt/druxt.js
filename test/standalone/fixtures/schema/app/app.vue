<script setup lang="ts">
const { schema } = useDruxtSchema({ resourceType: 'node--recipe' })
</script>

<template>
  <ul>
    <li v-for="field in schema && schema.fields" :key="field.id">{{ field.id }}:{{ field.label.position }}</li>
  </ul>
</template>
