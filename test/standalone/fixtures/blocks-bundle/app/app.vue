<template>
  <main>
    <DruxtBlock id="umami_branding">
      <template #default="{ block }">
        <p class="label">{{ block?.attributes.settings.label }}</p>
      </template>
    </DruxtBlock>
  </main>
</template>
