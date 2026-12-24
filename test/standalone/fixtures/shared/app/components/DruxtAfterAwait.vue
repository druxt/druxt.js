<script lang="ts">
import { defineComponent, ref } from 'vue'

/** A module whose fetchData reaches Drupal after an await, where a composable would throw: it uses the context's client. */
export default defineComponent({
  name: 'DruxtAfterAwait',
  props: druxtModuleProps,
  emits: druxtModuleEmits,
  setup(props) {
    const titles = ref<string[]>([])
    return useDruxtModule(props, {
      componentOptions: () => [['default']],
      async fetchData(ctx) {
        await new Promise((resolve) => setTimeout(resolve, 10))
        const collection = await ctx.client.getCollection('node--recipe', { 'fields[node--recipe]': 'title' }, ctx.lang.value)
        titles.value = collection.data.map((recipe) => String(recipe.attributes?.title))
      },
      propsData: () => ({ titles: titles.value }),
      state: { titles },
      key: () => 'after-await',
    })
  },
})
</script>
