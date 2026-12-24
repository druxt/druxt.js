<!--
  This wrapper renders any node in the `card` view mode. On the front page, that is a recipe or an article.

  DruxtEntity picks a wrapper by name, from the most specific to the least. For a recipe card it looks for
  `DruxtEntityNodeRecipeCard`, then `DruxtEntityNodeCard`, then `DruxtEntityNodeRecipe`, and so on. This one name
  covers both node types.
-->
<script setup lang="ts">
const props = defineProps(druxtEntityProps)

// The title and the path are base fields. The build reads these names and adds them to the entity's request.
const title = computed(() => props.entity?.attributes?.title as string | undefined)
const alias = computed(() => props.entity?.attributes?.path?.alias as string | undefined)

// Drupal's alias has no language prefix. The wrapper's `langcode` is the prefix of the URL being read.
const to = computed(() => (alias.value ? `${props.langcode ? `/${props.langcode}` : ''}${alias.value}` : undefined))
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
