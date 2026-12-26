<!--
  This wrapper renders a recipe's page, which is a recipe node in the `full` view mode.

  Each named slot is one field of Drupal's display, so this wrapper only decides where each field goes. The default
  slot would render the title and every field in Drupal's order. A wrapper that places its fields by name renders the
  title itself.
-->
<script setup lang="ts">
const props = defineProps(druxtEntityProps)

// The title is a base field. The build reads this name and adds the field to the entity's request.
const title = computed(() => props.entity?.attributes?.title as string | undefined)
</script>

<template>
  <article class="recipe">
    <header class="recipe__header">
      <h1>{{ title }}</h1>
      <slot name="field_summary" />
    </header>

    <div class="recipe__facts">
      <div><slot name="field_preparation_time" /></div>
      <div><slot name="field_cooking_time" /></div>
      <div><slot name="field_number_of_servings" /></div>
      <div><slot name="field_difficulty" /></div>
    </div>

    <div class="recipe__columns">
      <div><slot name="field_ingredients" /></div>
      <div><slot name="field_recipe_instruction" /></div>
    </div>

    <footer class="recipe__footer">
      <slot name="field_recipe_category" />
      <slot name="field_tags" />
    </footer>
  </article>
</template>
