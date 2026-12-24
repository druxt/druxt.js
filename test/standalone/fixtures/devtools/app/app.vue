<template>
  <main>
    <!-- An article with tags and an image, so its media and file load too. -->
    <DruxtRouter path="/en/articles/give-your-oatmeal-the-ultimate-makeover">
      <template #default="{ route }">
        <DruxtEntity v-if="route?.entity" :type="route.props.type" :uuid="route.entity.uuid" mode="full" />
      </template>
    </DruxtRouter>
  </main>
</template>
