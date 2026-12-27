import { computed, inject, ref } from 'vue'
import type { ComputedRef, InjectionKey, Ref } from 'vue'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import type { DruxtBreadcrumbLevel, DruxtCrumb } from './types'

/** What a DruxtBreadcrumb provides to its wrapper. */
export interface DruxtBreadcrumbContext {
  /** The levels of the trail. Each is a crumb with the menu links beside it. */
  levels: ComputedRef<DruxtBreadcrumbLevel[]>
}

/** The breadcrumb context's injection key. */
export const DRUXT_BREADCRUMB: InjectionKey<DruxtBreadcrumbContext> = Symbol.for('druxt.breadcrumb')

/** What `useDruxtBreadcrumb()` returns. */
export interface UseDruxtBreadcrumb {
  /** The crumbs, from the top down. */
  crumbs: ComputedRef<DruxtCrumb[]>
  /** The current page's crumb, which is the last one, when the trail has one. */
  current: ComputedRef<DruxtCrumb | undefined>
  /**
   * The levels of the trail.
   *
   * Each level is a crumb, with the links beside it in the menu the breadcrumb reads. The crumb's own link is
   * included. The siblings are empty for the home crumb, and for every crumb when the trail comes from the router.
   */
  levels: ComputedRef<DruxtBreadcrumbLevel[]>
  /** The module's `v-model`, which is the crumbs. Writing it updates the module and its parent. */
  model: Ref<unknown>
}

/** The props `useDruxtBreadcrumb()` reads, when a wrapper declares `druxtBreadcrumbProps`. */
export interface DruxtBreadcrumbWrapperProps {
  crumbs?: DruxtCrumb[]
}

/**
 * Gives a DruxtBreadcrumb wrapper its crumbs and its levels.
 *
 * They come from the wrapper's props when it declared them, and otherwise from the breadcrumb that renders it. It
 * replaces 1.x's DruxtBreadcrumbMixin.
 *
 * The levels are what a breadcrumb-style menu renders. With `<DruxtBreadcrumb menu="main" />`, each level holds the
 * links beside its crumb, so a wrapper can render a dropdown at each level.
 *
 * @param props - The wrapper's props, when it declares `druxtBreadcrumbProps`.
 * @returns The crumbs, the current crumb, the levels and the model. See {@link UseDruxtBreadcrumb}.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBreadcrumbProps)
 * const { levels } = useDruxtBreadcrumb(props)
 * </script>
 *
 * <template>
 *   <ol>
 *     <li v-for="level in levels" :key="level.crumb.text">
 *       <select v-if="level.siblings.length">
 *         <option v-for="link in level.siblings" :key="link.id" :selected="link.activeTrail">{{ link.title }}</option>
 *       </select>
 *       <NuxtLink v-else-if="level.crumb.to" :to="level.crumb.to">{{ level.crumb.text }}</NuxtLink>
 *       <span v-else>{{ level.crumb.text }}</span>
 *     </li>
 *   </ol>
 * </template>
 */
export const useDruxtBreadcrumb = (props?: DruxtBreadcrumbWrapperProps): UseDruxtBreadcrumb => {
  const breadcrumb = inject(DRUXT_BREADCRUMB, null)
  const module = useDruxtModuleContext()
  const crumbs = computed<DruxtCrumb[]>(() => props?.crumbs ?? (module?.propsData.value.crumbs as DruxtCrumb[] | undefined) ?? [])

  return {
    crumbs,
    current: computed(() => crumbs.value.findLast((crumb) => crumb.current)),
    // Without a breadcrumb above, the levels are the crumbs given, with no siblings.
    levels: computed(() => breadcrumb?.levels.value ?? crumbs.value.map((crumb) => ({ crumb, siblings: [] }))),
    // Without a module, the model is an empty ref, so `model.value` reads undefined and does not throw.
    model: module?.model ?? ref(undefined),
  }
}
