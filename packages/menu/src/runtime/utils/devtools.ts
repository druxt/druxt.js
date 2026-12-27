import { getCurrentInstance, onBeforeUnmount, watch } from 'vue'
import { useDruxtDevtools } from '@druxt/core/runtime'
import type { DruxtDevtoolsBlock, DruxtDevtoolsSectionHandle } from '@druxt/core/runtime'

/** What the Menus section shows for one menu instance. */
export interface DruxtMenuDevtoolsEntry {
  /** The menu's machine name. */
  name: string
  /** The URL language's prefix it was read under. */
  prefix: string
  /** The source it was read from: a source's name, `none` when none is readable, or `unresolved`. */
  source: string
  /** How many links the menu holds, on every level. */
  count: number
  /** The titles of the active trail, from the top down. */
  trail: string[]
}

// The menus on the page, by instance uid, and the section that lists them. They exist only in development, in the
// browser.
const menus = new Map<number, () => DruxtMenuDevtoolsEntry>()
let section: DruxtDevtoolsSectionHandle | undefined

/** The Menus section's data: one row for each menu instance. */
const blocks = (): DruxtDevtoolsBlock[] => [{
  type: 'table',
  columns: ['menu', 'prefix', 'source', 'links', 'trail'],
  rows: [...menus.values()].map((entry) => {
    const { name, prefix, source, count, trail } = entry()
    return [name, prefix, source, count, trail.join(' > ')]
  }),
}]

/**
 * Lists the calling DruxtMenu in the Menus section of the development tools.
 *
 * The row shows the menu's source, its count of links and its active trail. It is kept up to date while the menu is
 * mounted. The section is removed when its last menu unmounts.
 *
 * Outside development in the browser it does nothing, as `useDruxtDevtools()` does nothing there.
 *
 * @param entry - Reads what the section shows for this menu, reactively.
 */
export const useDruxtMenuDevtools = (entry: () => DruxtMenuDevtoolsEntry): void => {
  if (!import.meta.dev || !import.meta.client) return
  const instance = getCurrentInstance()
  if (!instance) return

  const devtools = useDruxtDevtools()
  menus.set(instance.uid, entry)
  section ||= devtools.section({ id: 'menus', label: 'Menus' }, blocks)
  section.refresh()
  watch(entry, () => section?.refresh(), { deep: true })

  onBeforeUnmount(() => {
    menus.delete(instance.uid)
    if (menus.size) return section?.refresh()
    section?.remove()
    section = undefined
  })
}
