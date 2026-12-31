<script lang="ts">
import { defineComponent, ref } from 'vue'

/** A module whose data lives only in its state: an instance that never restores it renders no items. */
export default defineComponent({
  name: 'DruxtShared',
  props: { ...druxtModuleProps, limit: { type: Number, default: 3 } },
  emits: druxtModuleEmits,
  setup(props) {
    const items = ref<string[]>([])
    return useDruxtModule(props, {
      componentOptions: () => [['default']],
      async fetchData() {
        await new Promise((resolve) => setTimeout(resolve, 10))
        const counts = globalThis as { druxtSharedFetches?: number }
        counts.druxtSharedFetches = (counts.druxtSharedFetches || 0) + 1
        items.value = ['First', 'Second', 'Third'].slice(0, props.limit)
      },
      propsData: () => ({ items: items.value }),
      state: { items },
      watch: () => [props.limit],
    })
  },
})
</script>
