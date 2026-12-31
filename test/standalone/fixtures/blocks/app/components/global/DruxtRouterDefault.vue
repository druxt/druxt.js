<!-- A site's wrapper for every route: the route's label, so the main content block shows the page it renders. -->
<script setup lang="ts">
defineProps<{ route?: { label?: string } }>()
</script>

<template>
  <p class="page">
    {{ route?.label }}
  </p>
</template>
