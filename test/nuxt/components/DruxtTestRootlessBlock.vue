<script setup lang="ts">
// A site's own block wrapper in <script setup>, with no root element of its own, declared through defineOptions().
import { druxtBlockProps } from '../../../packages/blocks/src/runtime/props'

defineOptions({ druxtRootless: true })
defineProps(druxtBlockProps)
</script>

<template>
  <span class="rootless-first">First</span>
  <span class="rootless-second">Second</span>
</template>
