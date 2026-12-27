<script setup lang="ts">
// Every region of Umami's block layout, as a site's layout renders them, and one block read by id.
const regions = ['pre_header', 'header', 'highlighted', 'tabs', 'breadcrumbs', 'banner_top', 'page_title', 'content', 'content_bottom', 'footer', 'bottom']
</script>

<template>
  <div>
    <DruxtBlockRegion v-for="name in regions" :key="name" :name="name" theme="umami" />
    <!-- One block by its placement's machine name, outside any region. -->
    <DruxtBlock id="umami_disclaimer" />
  </div>
</template>
