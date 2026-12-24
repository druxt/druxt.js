<template>
  <main>
    <DruxtRouter path="/en/recipes/borscht-with-pork-ribs">
      <template #default="{ route }">
        <ByName v-if="route?.entity" :type="route.props.type" :uuid="route.entity.uuid" />
        <aside v-if="route?.entity" class="standalone">
          <component :is="'DruxtField'" :type="route.props.type" :uuid="route.entity.uuid" field="field_cooking_time" mode="full" />
        </aside>
      </template>
    </DruxtRouter>
  </main>
</template>

<script setup lang="ts">
import { defineComponent, h, resolveComponent } from 'vue'

// DruxtEntity resolved by name in a site's own component, as a template does.
const ByName = defineComponent({
  props: { type: { type: String, required: true }, uuid: { type: String, required: true } },
  setup: (props) => () => h(resolveComponent('DruxtEntity') as never, { type: props.type, uuid: props.uuid, mode: 'full' }),
})
</script>
