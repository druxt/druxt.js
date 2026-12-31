import type { PropType } from 'vue'
import type { DruxtBlockPlacement } from './types'

/**
 * The props a `DruxtBlock` **wrapper** declares. They are what the module's `propsData` passes to the wrapper.
 *
 * They replace 1.x's `DruxtBlocksBlockMixin`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockProps)
 * const { label, labelVisible } = useDruxtBlock(props)
 * </script>
 *
 * <template>
 *   <h2 v-if="labelVisible">{{ label }}</h2>
 * </template>
 */
export const druxtBlockProps = {
  /** The block's placement, a `block--block` resource. It has the plugin, region, theme, settings and visibility. */
  block: { type: Object as PropType<DruxtBlockPlacement>, default: undefined },
} as const

/**
 * The props a `DruxtBlockRegion` **wrapper** declares. They are what the module's `propsData` passes to the wrapper.
 *
 * They replace 1.x's `DruxtBlocksRegionMixin`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockRegionProps)
 * const { blocks } = useDruxtBlockRegion(props)
 * </script>
 *
 * <template>
 *   <header v-if="blocks.length">
 *     <slot />
 *   </header>
 * </template>
 */
export const druxtBlockRegionProps = {
  /** The region's visible placements, sorted by weight. */
  blocks: { type: Array as PropType<DruxtBlockPlacement[]>, default: undefined },
  /** The region's machine name, such as `header`. */
  name: { type: String, default: undefined },
  /** The theme, such as `umami`. */
  theme: { type: String, default: undefined },
} as const
