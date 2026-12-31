<template>
  <main>
    <DruxtRouter path="/en/recipes/borscht-with-pork-ribs">
      <template #default="{ route }">
        <template v-if="route?.entity">
          <DruxtEntity :type="route.props.type" :uuid="route.entity.uuid" />
          <DruxtEntity :type="route.props.type" :uuid="route.entity.uuid" />
        </template>
      </template>
    </DruxtRouter>
  </main>
</template>
