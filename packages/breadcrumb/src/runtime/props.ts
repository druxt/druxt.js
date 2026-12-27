import type { PropType } from 'vue'
import type { DruxtCrumb } from './types'

/**
 * The props a DruxtBreadcrumb **wrapper** declares. They are what `propsData` delivers.
 *
 * They replace 1.x's DruxtBreadcrumbMixin.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBreadcrumbProps)
 * const { crumbs } = useDruxtBreadcrumb(props)
 * </script>
 *
 * <template>
 *   <ol>
 *     <li v-for="crumb in crumbs" :key="crumb.text" :aria-current="crumb.current ? 'page' : undefined">
 *       <NuxtLink v-if="crumb.to && !crumb.current" :to="crumb.to">{{ crumb.text }}</NuxtLink>
 *       <template v-else>{{ crumb.text }}</template>
 *     </li>
 *   </ol>
 * </template>
 */
export const druxtBreadcrumbProps = {
  /** The crumbs, from the top down: the home crumb, the pages above, then the current page. */
  crumbs: { type: Array as PropType<DruxtCrumb[]>, default: undefined },
} as const
