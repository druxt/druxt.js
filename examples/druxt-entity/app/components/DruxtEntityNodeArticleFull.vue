<!--
  This wrapper renders an article's page, which is an article node in the `full` view mode.

  The default slot renders the title and every field of the display, in Drupal's order. A field added to the display
  in Drupal shows up with no change here.
-->
<script setup lang="ts">
const props = defineProps(druxtEntityProps)

// Drupal prints the date outside the display, so the wrapper reads it from the entity.
const created = computed(() => props.entity?.attributes?.created as string | undefined)
const date = computed(() => {
  if (!created.value) return undefined
  const format = new Intl.DateTimeFormat(props.langcode || 'en', { dateStyle: 'long', timeZone: 'UTC' })
  return format.format(new Date(created.value))
})
</script>

<template>
  <article class="article">
    <p v-if="created" class="article__date">
      <time :datetime="created">{{ date }}</time>
    </p>

    <slot />
  </article>
</template>
