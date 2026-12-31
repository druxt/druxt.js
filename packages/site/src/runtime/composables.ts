import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { useDruxtModuleContext } from '@druxt/core/runtime'

/** What `useDruxtSite()` returns. */
export interface UseDruxtSite {
  /** The regions the site renders, in order. */
  regions: ComputedRef<string[]>
  /** The theme whose block layout the site renders. */
  theme: ComputedRef<string | undefined>
  /**
   * Whether the page renders after the regions. It does when no rendered region shows a main block on this page.
   *
   * A wrapper then renders `<NuxtPage />` itself.
   */
  pageUnplaced: ComputedRef<boolean>
  /**
   * Gets the props for the `DruxtBlockRegion` of one region.
   *
   * @param region - The region's machine name, such as `header`.
   */
  regionProps: (region: string) => { name: string, theme: string | undefined, langcode: string | undefined }
  /** The module's `v-model`, which is the regions. Writing to it updates the module and its parent. */
  model: Ref<unknown>
}

/** The props `useDruxtSite()` reads, when a wrapper declares `druxtSiteProps`. */
export interface DruxtSiteWrapperProps {
  /** The regions the site renders, in order. */
  regions?: string[]
  /** The theme, such as `umami`. */
  theme?: string
  /** Whether the page renders after the regions. */
  pageUnplaced?: boolean
}

/**
 * Gets a `DruxtSite` wrapper's regions and theme.
 *
 * They come from the wrapper's props, when it declared them. Without props, they come from the `DruxtSite` that
 * renders the wrapper.
 *
 * It replaces 1.x's `DruxtSiteMixin`.
 *
 * @param props - The wrapper's props, when it declares `druxtSiteProps`.
 * @returns The regions, the theme, `pageUnplaced`, `regionProps()` and the model.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtSiteProps)
 * const { pageUnplaced } = useDruxtSite(props)
 * </script>
 *
 * <template>
 *   <div class="site">
 *     <header><slot name="header" /></header>
 *     <main><slot name="content" /><NuxtPage v-if="pageUnplaced" /></main>
 *     <footer><slot name="footer" /></footer>
 *   </div>
 * </template>
 */
export const useDruxtSite = (props?: DruxtSiteWrapperProps): UseDruxtSite => {
  const module = useDruxtModuleContext()
  const regions = computed<string[]>(() => props?.regions ?? (module?.propsData.value.regions as string[] | undefined) ?? [])
  const theme = computed<string | undefined>(() => props?.theme ?? (module?.propsData.value.theme as string | undefined))
  const pageUnplaced = computed<boolean>(() => props?.pageUnplaced ?? !!module?.propsData.value.pageUnplaced)

  return {
    regions,
    theme,
    pageUnplaced,
    regionProps: (region) => ({ name: region, theme: theme.value, langcode: module?.lang.value }),
    // Outside a module the model is an empty ref. So `model.value` reads undefined, and does not throw.
    model: module?.model ?? ref(undefined),
  }
}
