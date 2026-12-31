import type { PropType } from 'vue'

/**
 * The props a `DruxtSite` **wrapper** declares. They are what the module's `propsData` passes to the wrapper.
 *
 * They replace 1.x's `DruxtSiteMixin`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtSiteProps)
 * const { regions, regionProps, pageUnplaced } = useDruxtSite(props)
 * </script>
 *
 * <template>
 *   <div>
 *     <DruxtBlockRegion v-for="region in regions" :key="region" v-bind="regionProps(region)" />
 *     <NuxtPage v-if="pageUnplaced" />
 *   </div>
 * </template>
 */
export const druxtSiteProps = {
  /** The theme's regions the site renders, in order. */
  regions: { type: Array as PropType<string[]>, default: undefined },
  /** The theme, such as `umami`. */
  theme: { type: String, default: undefined },
  /** Whether the page renders after the regions. It does when no rendered region shows a main block on this page. */
  pageUnplaced: { type: Boolean, default: undefined },
} as const
