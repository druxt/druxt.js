<template>
  <main>
    <DruxtRouter path="/en/recipes/borscht-with-pork-ribs">
      <template #default="{ route }">
        <DruxtEntity v-if="route?.entity" :type="route.props.type" :uuid="route.entity.uuid" mode="full" :wrapper="false" />
        <!-- One field of the same entity, standalone, as a Layout Builder field block renders it. -->
        <aside v-if="route?.entity" class="standalone">
          <DruxtField :type="route.props.type" :uuid="route.entity.uuid" field="field_cooking_time" mode="full" :wrapper="false" />
        </aside>
        <!-- A field the display does not show: nothing renders, no development note or debug panel in production. -->
        <aside v-if="route?.entity" class="missing">
          <DruxtField :type="route.props.type" :uuid="route.entity.uuid" field="field_not_in_the_display" mode="full" />
        </aside>
      </template>
    </DruxtRouter>
    <!-- The same recipe in Spanish: its schema is Spanish's own, with Drupal's translated labels and suffixes. -->
    <DruxtRouter path="/es/recipes/borscht-con-costillas-de-cerdo">
      <template #default="{ route }">
        <section v-if="route?.entity" class="es">
          <DruxtEntity :type="route.props.type" :uuid="route.entity.uuid" mode="full" langcode="es" :wrapper="false" />
        </section>
      </template>
    </DruxtRouter>
  </main>
</template>
