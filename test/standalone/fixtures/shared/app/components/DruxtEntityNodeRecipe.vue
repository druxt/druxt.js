<template>
  <h3 class="entity">
    {{ entity?.attributes?.title ?? 'none' }}
  </h3>
</template>

<script setup lang="ts">
defineProps<{ entity?: { attributes?: { title?: string } } }>()
</script>
