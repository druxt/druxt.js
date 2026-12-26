<!--
  This wrapper renders any node in the `card` view mode. On the front page, that is a recipe or an article.

  DruxtEntity picks a wrapper by name, from the most specific to the least. For a recipe card it looks for
  `DruxtEntityNodeRecipeCard`, then `DruxtEntityNodeCard`, then `DruxtEntityNodeRecipe`, and so on. This one name
  covers both node types.
-->
<script setup lang="ts">
const props = defineProps(druxtEntityProps)

// The title, the path and the node ID are base fields. The build reads these names and adds them to the node's
// request.
const title = computed(() => props.entity?.attributes?.title as string | undefined)
const alias = computed(() => props.entity?.attributes?.path?.alias as string | undefined)
const nid = computed(() => props.entity?.attributes?.drupal_internal__nid as number | undefined)

// A node with no alias, as on a site without path aliases, links to its system path. Neither path has a language
// prefix. The wrapper's `langcode` is the prefix of the URL being read.
const path = computed(() => alias.value || (nid.value ? `/node/${nid.value}` : undefined))
const to = computed(() => (path.value ? `${props.langcode ? `/${props.langcode}` : ''}${path.value}` : undefined))
</script>

<template>
  <article class="card">
    <!-- A slot named by a field renders that field as Drupal's display configures it. -->
    <slot name="field_media_image" />

    <h3 class="card__title">
      <NuxtLink v-if="to" :to="to">{{ title }}</NuxtLink>
      <template v-else>{{ title }}</template>
    </h3>
  </article>
</template>
