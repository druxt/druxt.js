import { computed, inject } from 'vue'
import type { ComputedRef, InjectionKey } from 'vue'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import type { DruxtBlockPlacement, DruxtBlockPluginSettings } from './types'
import { pluginParts } from './visibility/plugin'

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
