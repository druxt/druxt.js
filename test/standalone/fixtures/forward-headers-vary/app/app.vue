<script setup lang="ts">
// The router's lookup of the page, as the server render made it.
const route = useRoute()
const { data } = await useAsyncData('forward-headers-label', () => useNuxtApp().$druxtRouter().getRoute(route.path))
</script>

<template>
  <p id="label">{{ data?.label }}</p>
</template>
