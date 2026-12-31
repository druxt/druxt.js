<template>
  <main>
    <pre id="anchors">{{ JSON.stringify(useDruxtAnchors()) }}</pre>
    <DruxtRouter path="/en/recipes/borscht-with-pork-ribs">
      <template #default="{ route }">
        <DruxtEntity v-if="route?.entity" :type="route.props.type" :uuid="route.entity.uuid" mode="full" />
        <aside v-if="route?.entity" class="standalone">
          <DruxtField :type="route.props.type" :uuid="route.entity.uuid" field="field_cooking_time" mode="full" />
        </aside>
      </template>
    </DruxtRouter>
  </main>
</template>
