import { getCurrentInstance, onBeforeUnmount, watch } from 'vue'
import { useDruxtDevtools } from '@druxt/core/runtime'
import type { DruxtDevtoolsBlock, DruxtDevtoolsSectionHandle } from '@druxt/core/runtime'
import type { DruxtBlockPlacement, DruxtBlockVisibility } from './types'

/** One placement of a region, and whether it shows on the page. */
export interface DruxtBlockDecision {
  /** The placement. */
  block: DruxtBlockPlacement
  /** Whether it shows, and why. */
  visibility: DruxtBlockVisibility
}

/** What the Blocks section shows for one instance of a region. */
export interface DruxtBlocksDevtoolsEntry {
  /** The region's machine name. */
  region: string
  /** Each enabled placement of the region, in weight order, with its decision. */
  decisions: DruxtBlockDecision[]
}

/**
 * Says in a few words why a placement shows or not.
 *
 * It names the conditions the page met, the conditions it did not meet, and the conditions the frontend could not
 * check. The met conditions are left out when any condition was not met.
 *
 * @param decision - The placement's decision.
 * @returns The reason, or `no conditions` for a placement without any.
 */
export const decisionReason = ({ block, visibility }: DruxtBlockDecision): string => {
  const visible = block.attributes.visibility
  const keys = visible && typeof visible === 'object' && !Array.isArray(visible) ? Object.keys(visible) : []
  if (!keys.length) return 'no conditions'

  const unchecked = visibility.unchecked || []
  const failed = visibility.failed || []
  const met = keys.filter((key) => !unchecked.includes(key) && !failed.includes(key))
  return [
    failed.length ? `not met: ${failed.join(', ')}` : '',
    unchecked.length ? `not checked${visibility.visible && !failed.length ? ', shown' : ''}: ${unchecked.join(', ')}` : '',
    met.length && !failed.length ? `met: ${met.join(', ')}` : '',
  ].filter(Boolean).join(', ')
}

// The regions on the page, by the uid of their instance. They are kept only in development, in the browser.
const regions = new Map<number, () => DruxtBlocksDevtoolsEntry>()

// The section that lists the regions. It is there while the page has a region.
let section: DruxtDevtoolsSectionHandle | undefined

/** Gets the Blocks section's data: one table row for each placement of each region on the page. */
const blocks = (): DruxtDevtoolsBlock[] => [{
  type: 'table',
  columns: ['region', 'block', 'plugin', 'decision', 'reason'],
  rows: [...regions.values()].flatMap((entry) => {
    const { region, decisions } = entry()
    return decisions.map((decision) => [region, decision.block.attributes.drupal_internal__id, decision.block.attributes.plugin, decision.visibility.visible ? 'shown' : 'hidden', decisionReason(decision)])
  }),
}]

/**
 * Lists the placements of the calling `DruxtBlockRegion` in the development tools' Blocks section.
 *
 * Each placement is listed with whether it shows on the page, and why. The list is kept up to date while the region
 * is mounted.
 *
 * It does nothing outside development, and nothing on the server.
 *
 * @param entry - Reads what the section shows for this region. It is watched, so it must read reactive state.
 */
export const useDruxtBlocksDevtools = (entry: () => DruxtBlocksDevtoolsEntry): void => {
  if (!import.meta.dev || !import.meta.client) return
  const instance = getCurrentInstance()
  if (!instance) return

  const devtools = useDruxtDevtools()
  regions.set(instance.uid, entry)
  section ||= devtools.section({ id: 'blocks', label: 'Blocks' }, blocks)
  section.refresh()
  watch(entry, () => section?.refresh(), { deep: true })

  // The section is removed with the page's last region.
  onBeforeUnmount(() => {
    regions.delete(instance.uid)
    if (regions.size) return section?.refresh()
    section?.remove()
    section = undefined
  })
}
