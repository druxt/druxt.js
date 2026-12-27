<script setup lang="ts">
// A page that answers with a redirect.
defineOptions({ name: 'MovedPage' })
await navigateTo('/')
</script>

<template>
  <p>moved</p>
</template>
