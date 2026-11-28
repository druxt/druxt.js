<template>
  <NuxtLink to="/">
    <img
      src="/core/profiles/demo_umami/themes/umami/logo.svg"
      alt="Umami"
      width="205"
      height="60"
    />
  </NuxtLink>
</template>

<script>
import { DruxtBlocksBlockMixin } from 'druxt-blocks'

export default {
  mixins: [DruxtBlocksBlockMixin],
}
</script>
