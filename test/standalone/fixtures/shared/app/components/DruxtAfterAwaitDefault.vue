<template>
  <ol class="after-await">
    <li v-for="title in titles" :key="title">
      {{ title }}
    </li>
  </ol>
</template>

<script setup lang="ts">
defineProps<{ titles: string[] }>()
</script>
