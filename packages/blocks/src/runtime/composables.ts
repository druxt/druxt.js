import { computed, inject } from 'vue'
import type { ComputedRef, InjectionKey } from 'vue'
import { useNuxtApp, useRoute } from '#imports'
import { getDruxtStores } from '@druxt/core/registry'
import { useDruxtLanguages, useDruxtModuleContext } from '@druxt/core/runtime'
import { useDruxtSettings } from '@druxt/core/settings'
import type { DruxtBlockPlacement, DruxtBlockPluginSettings, DruxtBlocksSettings, DruxtBlockVisibility } from './types'
import { systemPathOf } from './utils/system-path'
import { pluginParts } from './visibility/plugin'
import { isVisible, pagePath } from './visibility/visibility'

/** What `useDruxtBlock()` returns. */
export interface UseDruxtBlock {
  /** The block's placement. */
  block: ComputedRef<DruxtBlockPlacement | undefined>
  /** The block plugin's settings, such as a menu block's `level` and `depth`. */
  settings: ComputedRef<DruxtBlockPluginSettings>
  /** The plugin, such as `system_menu_block`. */
  plugin: ComputedRef<string>
  /** The plugin's derivative, such as the menu `main`. It is not set for a plugin without one. */
  pluginId: ComputedRef<string | undefined>
  /** The block's label, in the URL language. */
  label: ComputedRef<string>
  /** Whether the block shows its label, as its `label_display` setting says. */
  labelVisible: ComputedRef<boolean>
}

/** The props `useDruxtBlock()` reads, when a wrapper declares `druxtBlockProps`. */
export interface DruxtBlockWrapperProps {
  /** The block's placement. */
  block?: DruxtBlockPlacement
}

/**
 * Gets a `DruxtBlock` wrapper's placement, settings, plugin and label.
 *
 * They come from the wrapper's props, when it declared them. Without props, they come from the `DruxtBlock` that
 * renders the wrapper.
 *
 * It replaces 1.x's `DruxtBlocksBlockMixin`.
 *
 * @param props - The wrapper's props, when it declares `druxtBlockProps`.
 * @returns The `block`, its `settings`, `plugin`, `pluginId`, `label` and `labelVisible`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockProps)
 * const { settings, label, labelVisible } = useDruxtBlock(props)
 * </script>
 *
 * <template>
 *   <section>
 *     <h2 v-if="labelVisible">{{ label }}</h2>
 *     <DruxtMenu :name="settings.id?.split(':')[1]" />
 *   </section>
 * </template>
 */
export const useDruxtBlock = (props?: DruxtBlockWrapperProps): UseDruxtBlock => {
  const module = useDruxtModuleContext()
  const block = computed(() => props?.block ?? (module?.propsData.value.block as DruxtBlockPlacement | undefined))
  const settings = computed<DruxtBlockPluginSettings>(() => block.value?.attributes?.settings || {})
  const parts = computed(() => pluginParts(block.value?.attributes?.plugin || ''))

  return {
    block,
    settings,
    plugin: computed(() => parts.value.plugin),
    pluginId: computed(() => parts.value.pluginId),
    label: computed(() => (typeof settings.value.label === 'string' ? settings.value.label : '')),
    labelVisible: computed(() => settings.value.label_display === 'visible'),
  }
}

/**
 * What a `DruxtBlock` provides to the components inside it.
 *
 * Those are the components of its wrapper, and of the modules the wrapper hands off to.
 */
export interface DruxtBlockContext {
  /** The block's placement. */
  block: ComputedRef<DruxtBlockPlacement | undefined>
  /**
   * The settings the block records, for a component inside it to apply.
   *
   * `itemsPerPage` is a Views block's own page size, from its `items_per_page` setting. The bundled default does not
   * send it yet.
   */
  settings: ComputedRef<{ itemsPerPage?: number }>
}

/** The key `DruxtBlock` provides its context under. */
export const DRUXT_BLOCK: InjectionKey<DruxtBlockContext> = Symbol.for('druxt.block')

/**
 * Gets the context of the `DruxtBlock` a component renders inside.
 *
 * A view's wrapper in a Views block is one such component.
 *
 * @returns The context, or undefined outside a `DruxtBlock`.
 *
 * @example <caption>A view's wrapper reading the Views block's own page size</caption> @lang ts
 * const itemsPerPage = computed(() => useDruxtBlockContext()?.settings.value.itemsPerPage)
 */
export const useDruxtBlockContext = (): DruxtBlockContext | undefined => inject(DRUXT_BLOCK, undefined)

/** What `useDruxtBlockRegion()` returns. */
export interface UseDruxtBlockRegion {
  /** The region's visible placements, sorted by weight. */
  blocks: ComputedRef<DruxtBlockPlacement[]>
  /** The region's machine name. */
  name: ComputedRef<string | undefined>
  /** The theme. */
  theme: ComputedRef<string | undefined>
}

/** The props `useDruxtBlockRegion()` reads, when a wrapper declares `druxtBlockRegionProps`. */
export interface DruxtBlockRegionWrapperProps {
  /** The region's visible placements, sorted by weight. */
  blocks?: DruxtBlockPlacement[]
  /** The region's machine name. */
  name?: string
  /** The theme. */
  theme?: string
}

/**
 * Gets a `DruxtBlockRegion` wrapper's blocks, name and theme.
 *
 * They come from the wrapper's props, when it declared them. Without props, they come from the `DruxtBlockRegion`
 * that renders the wrapper.
 *
 * It replaces 1.x's `DruxtBlocksRegionMixin`.
 *
 * @param props - The wrapper's props, when it declares `druxtBlockRegionProps`.
 * @returns The `blocks`, the `name` and the `theme`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockRegionProps)
 * const { blocks, name } = useDruxtBlockRegion(props)
 * </script>
 *
 * <template>
 *   <aside :class="`region--${name}`">
 *     <DruxtBlock v-for="block in blocks" :key="block.id" :block="block" />
 *   </aside>
 * </template>
 */
export const useDruxtBlockRegion = (props?: DruxtBlockRegionWrapperProps): UseDruxtBlockRegion => {
  const module = useDruxtModuleContext()
  const fromModule = <T>(key: string): T | undefined => module?.propsData.value[key] as T | undefined

  return {
    blocks: computed(() => props?.blocks ?? fromModule<DruxtBlockPlacement[]>('blocks') ?? []),
    name: computed(() => props?.name ?? fromModule<string>('name')),
    theme: computed(() => props?.theme ?? fromModule<string>('theme')),
  }
}

/** The parts of the router store's route that the visibility check reads. */
interface RouteForVisibility {
  /** Whether the page is the front page. */
  isHomePath?: boolean
  /** The route's entity. */
  entity?: { type?: string, bundle?: string, id?: string, langcode?: string }
  /** The route's view. */
  view?: { langcode?: string }
}

/**
 * Gets the check of whether a placement shows on the page, as `DruxtBlockRegion` makes it.
 *
 * The page is the current route, with its entity from the router's store when `@druxt/router` is installed. A
 * condition the frontend cannot check follows `druxt.blocks.visibility.unknown`.
 *
 * Call it in `setup()`. The check it returns follows the route when a computed or a render function makes it.
 *
 * @returns A function that takes the language the blocks render in, and returns the check for a placement.
 *
 * @example @lang ts
 * const visibility = useDruxtBlockVisibility()
 * const shown = computed(() => blocks.value.filter((block) => visibility('en')(block).visible))
 */
export const useDruxtBlockVisibility = (): (langcode?: string) => (block: Parameters<typeof isVisible>[0]) => DruxtBlockVisibility => {
  const nuxtApp = useNuxtApp()
  const route = useRoute()
  const settings = useDruxtSettings()
  const { defaultLangcode } = useDruxtLanguages()

  // The router's store tells whether this is the front page, and it has the route's entity. Blocks never depend on
  // the router.
  const useRouterStore = getDruxtStores().druxtRouter
  const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: RouteForVisibility } : undefined

  return (langcode) => {
    const stored = routerStore?.route || {}
    // The prefix the site serves the route's language at, or else the blocks', comes off a path that starts with it,
    // as in 1.x. It is not always the langcode. A page of the site's own can name a language and have no prefix, such
    // as `/contact`, whose first segment is then part of the path.
    const served = (route.meta.langcode as string | undefined) || langcode
    const path = pagePath(route.path, served ? nuxtApp.$druxt.urlPrefix(served) : undefined)
    const entity = stored.entity
    const context = {
      path,
      front: stored.isHomePath ?? path === '/',
      systemPath: systemPathOf(entity),
      // A page without a prefix is in the default language, whatever its entity's language is. The entity's langcode
      // is used only when the site's languages are unknown.
      lang: langcode || defaultLangcode.value || entity?.langcode || stored.view?.langcode,
      entity: entity?.type ? { type: entity.type, bundle: entity.bundle } : undefined,
    }
    const unknown = (settings.blocks as Partial<DruxtBlocksSettings> | undefined)?.visibility?.unknown === 'show' ? 'show' : 'hide'
    return (block) => isVisible(block, context, unknown)
  }
}
