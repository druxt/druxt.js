import type { PropType } from 'vue'
import type { DruxtMenuLink } from './types'

/**
 * The props a DruxtMenu **wrapper** declares. They are what `propsData` delivers.
 *
 * They replace 1.x's DruxtMenuMixin. The module's own inputs, such as `depth`, are not here, because a wrapper does
 * not set them.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtMenuProps)
 * const { items } = useDruxtMenu(props)
 * </script>
 *
 * <template>
 *   <ul>
 *     <DruxtMenuItem v-for="item in items" :key="item.id" :item="item" />
 *   </ul>
 * </template>
 */
export const druxtMenuProps = {
  /** The menu's links as a tree, cut to the instance's depth and parent, with the active trail marked. */
  items: { type: Array as PropType<DruxtMenuLink[]>, default: undefined },
  /** The menu's machine name, such as `main`. */
  name: { type: String, default: undefined },
  /** The link the tree starts below, when the instance names one. */
  parentId: { type: String, default: undefined },
} as const
