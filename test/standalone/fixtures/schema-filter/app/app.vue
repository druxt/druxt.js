<template>
  <main>
    <DruxtRouter path="/en/recipes/borscht-with-pork-ribs">
      <template #default="{ route }">
        <!-- The default display: its image field renders the media in responsive_3x2, a display the filter excluded. -->
        <section v-if="route?.entity" class="recipe">
          <DruxtEntity :type="route.props.type" :uuid="route.entity.uuid" mode="default" :wrapper="false" />
        </section>
        <!-- A mode Drupal has no display for: it falls back to default, as Drupal does. -->
        <section v-if="route?.entity" class="missing">
          <DruxtEntity :type="route.props.type" :uuid="route.entity.uuid" mode="druxt_missing" :wrapper="false" />
        </section>
      </template>
    </DruxtRouter>
  </main>
</template>
