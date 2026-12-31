<script setup lang="ts">
defineOptions({ name: 'ViewsOnAPage' })
</script>

<template>
  <main>
    <!-- A display with no pager, as a Views block beside a paged listing has. -->
    <section id="plain">
      <DruxtView view-id="plain" display-id="block_1" />
    </section>
    <!-- A display whose pager has the ID 1. -->
    <section id="second">
      <DruxtView view-id="second" display-id="block_1" />
    </section>
    <!-- A display with a pager, an exposed filter and an exposed sort. -->
    <section id="listing">
      <DruxtView view-id="listing" display-id="block_1" />
    </section>
  </main>
</template>
