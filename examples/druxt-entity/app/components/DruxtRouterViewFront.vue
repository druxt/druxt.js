<!--
  The front page.

  Drupal's front page is a view, and this is the router's wrapper for a view route on the front page. The router uses
  the first of these names that exists: `DruxtRouterViewFront`, `DruxtRouterView` or `DruxtRouterDefault`.

  @druxt/views plugs in here. With that module installed, delete this file and the router renders the view itself.
-->
<script setup lang="ts">
const props = defineProps(druxtRouterProps)
const druxt = useDruxtClient()

interface Card { type: string, id: string }

/** Reads the newest published nodes of one type. Only their ids are kept: each card loads its own entity. */
const newest = async (type: string, limit: number): Promise<Card[]> => {
  const query = { 'filter[status]': 1, 'sort': '-created', 'page[limit]': limit, [`fields[${type}]`]: 'title' }
  const collection = await druxt.getCollection(type, query, props.langcode)
  return collection.data.map(({ type, id }) => ({ type, id }))
}

// Not awaited, so the wrapper renders at once. The server still waits for the data before it sends the page.
const { data } = useAsyncData(`front:${props.langcode}`, async () => ({
  recipes: await newest('node--recipe', 4),
  articles: await newest('node--article', 2),
}))
</script>

<template>
  <div class="front">
    <h1>{{ route.label }}</h1>

    <section aria-labelledby="front-recipes">
      <h2 id="front-recipes">Recipes</h2>
      <ul class="cards">
        <li v-for="card in data?.recipes" :key="card.id">
          <DruxtEntity :type="card.type" :uuid="card.id" mode="card" :langcode="langcode" />
        </li>
      </ul>
    </section>

    <section aria-labelledby="front-articles">
      <h2 id="front-articles">Articles</h2>
      <ul class="cards">
        <li v-for="card in data?.articles" :key="card.id">
          <DruxtEntity :type="card.type" :uuid="card.id" mode="card" :langcode="langcode" />
        </li>
      </ul>
    </section>
  </div>
</template>
