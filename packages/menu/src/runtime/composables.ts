import { computed, inject, ref } from 'vue'
import type { ComputedRef, InjectionKey, Ref, Slots } from 'vue'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import { findLinks, flatten, siblingsOf, trailLinks } from './tree/search'
import type { DruxtMenuIndexEntry } from './tree/search'
import type { DruxtMenuLink } from './types'

/** The DruxtMenu props that its items read: the elements and classes each item renders with. */
export interface DruxtMenuItemOptions {
  /** The menu's machine name. */
  name: string
  /** Whether a parent item renders a disclosure button, and hides its children while closed. */
  collapsible: boolean
  itemClass?: unknown
  itemComponent: string
  parentClass?: unknown
  parentComponent: string
  parentWrapperClass?: unknown
  parentWrapperComponent: string
}

/** What a DruxtMenu provides to its items and its wrapper. */
export interface DruxtMenuContext {
  /** The menu's props, as its items read them. */
  props: DruxtMenuItemOptions
  /** A prefix for the ids the items give their lists. It is unique to the menu instance. */
  id: string
  /** The URL language's prefix the menu was read under, such as `es`. */
  lang: ComputedRef<string | undefined>
  /** The whole menu as a tree, every level, with the active trail marked. */
  tree: ComputedRef<DruxtMenuLink[]>
  /** The ids of the open items. It is `v-model:open`, or a local state that starts at the active trail. */
  open: Ref<string[]>
  /** Whether an item is open. */
  isOpen: (id: string) => boolean
  /** Opens a closed item, or closes an open one. */
  toggle: (id: string) => void
  /** The accessible name of a link's disclosure button, from `druxt.menu.toggleLabel`. */
  toggleLabel: (title: string) => string
  /** The slots set on DruxtMenu, such as `item` and `parent`. Its items render them in place of their own markup. */
  slots: Slots
}

/** The menu context's injection key. */
export const DRUXT_MENU: InjectionKey<DruxtMenuContext> = Symbol.for('druxt.menu')

/** What `useDruxtMenu()` returns. */
export interface UseDruxtMenu {
  /** The menu's links as a tree, cut to the instance's depth and parent, with the active trail marked. */
  items: ComputedRef<DruxtMenuLink[]>
  /** The menu's machine name. */
  name: ComputedRef<string | undefined>
  /** The links of the active trail, from the top of the menu down to the active link. */
  trail: ComputedRef<DruxtMenuLink[]>
  /** The ids of the open items. Writing it updates `v-model:open`. */
  open: Ref<string[]>
  /** Whether an item is open. */
  isOpen: (id: string) => boolean
  /** Opens a closed item, or closes an open one. */
  toggle: (id: string) => void
  /** The links at a link's level, under the same parent, in order. The link itself is included. */
  siblingsOf: (id: string) => DruxtMenuLink[]
  /** Finds the links whose title holds the term, or that sit below such a link. Case and accents are ignored. */
  find: (term: string) => DruxtMenuIndexEntry[]
  /** The module's `v-model`, which is the items. Writing it updates the module and its parent. */
  model: Ref<unknown>
}

/** The props `useDruxtMenu()` reads, when a wrapper declares `druxtMenuProps`. */
export interface DruxtMenuWrapperProps {
  items?: DruxtMenuLink[]
  name?: string
  parentId?: string
}

/**
 * Gives a DruxtMenu wrapper its items, its trail and its open state.
 *
 * They come from the wrapper's props when it declared them, and otherwise from the menu that renders it. It replaces
 * 1.x's DruxtMenuMixin.
 *
 * The trail, `siblingsOf()` and `find()` read the whole menu, every level, whatever the instance's depth. So a
 * breadcrumb-style menu renders one dropdown of siblings for each trail level, and a search runs over every link
 * with no request.
 *
 * @param props - The wrapper's props, when it declares `druxtMenuProps`.
 * @returns The items, the trail, the open state and the helpers. See {@link UseDruxtMenu}.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtMenuProps)
 * const { items, trail, siblingsOf } = useDruxtMenu(props)
 * </script>
 *
 * <template>
 *   <ol>
 *     <li v-for="link in trail" :key="link.id">
 *       <select>
 *         <option v-for="sibling in siblingsOf(link.id)" :key="sibling.id" :selected="sibling.activeTrail">
 *           {{ sibling.title }}
 *         </option>
 *       </select>
 *     </li>
 *   </ol>
 * </template>
 */
export const useDruxtMenu = (props?: DruxtMenuWrapperProps): UseDruxtMenu => {
  const menu = inject(DRUXT_MENU, null)
  const module = useDruxtModuleContext()
  const fromModule = <T>(key: string): T | undefined => module?.propsData.value[key] as T | undefined
  const items = computed<DruxtMenuLink[]>(() => props?.items ?? fromModule<DruxtMenuLink[]>('items') ?? [])

  // The whole menu when a menu renders this wrapper, and otherwise the items given.
  const whole = (): DruxtMenuLink[] => menu?.tree.value ?? items.value

  // Without a menu, the open state is local, so a wrapper's toggles still work.
  const local = ref<string[]>([])
  const open = menu?.open ?? local
  const isOpen = menu?.isOpen ?? ((id: string) => local.value.includes(id))
  const toggle = menu?.toggle ?? ((id: string) => {
    local.value = local.value.includes(id) ? local.value.filter((item) => item !== id) : [...local.value, id]
  })

  const index = computed(() => flatten(whole()))

  return {
    items,
    name: computed(() => props?.name ?? fromModule<string>('name')),
    trail: computed(() => trailLinks(whole())),
    open,
    isOpen,
    toggle,
    siblingsOf: (id) => siblingsOf(whole(), id),
    find: (term) => findLinks(index.value, term, menu?.lang.value ?? fromModule<string>('langcode')),
    // Without a module, the model is an empty ref, so `model.value` reads undefined and does not throw.
    model: module?.model ?? ref(undefined),
  }
}
