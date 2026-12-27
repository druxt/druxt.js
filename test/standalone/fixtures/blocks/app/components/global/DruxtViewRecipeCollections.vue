<!-- A site's wrapper for the view one of Umami's Views blocks names: each row's title, as @druxt/views leaves the rows to
the site. -->
<script setup lang="ts">
defineProps<{ resources?: Array<{ id: string, attributes?: { title?: string, name?: string } }> }>()
</script>

<template>
  <ul>
    <li v-for="row in resources" :key="row.id">
      {{ row.attributes?.title || row.attributes?.name }}
    </li>
  </ul>
</template>
