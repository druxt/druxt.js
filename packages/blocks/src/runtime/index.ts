// The runtime exports. They are kept apart from the Nuxt module, so the browser bundle never imports @nuxt/kit.

// Types: the placement, its conditions, and the module's settings.
export type * from './types'

// The error codes.
export { DRUXT_E08001, DRUXT_E08002, DRUXT_E08003, DRUXT_E08004, DRUXT_E08005 } from './errors'

// Visibility: whether a placement shows on a page, and the parts of a plugin id.
export { isVisible, pagePath } from './visibility/visibility'
export { pluginParts } from './visibility/plugin'
export type { DruxtBlockPluginParts } from './visibility/plugin'

// The page's placements.
export { DRUXT_BLOCKS_STATE, useDruxtPlacements } from './placements'
export type { DruxtPlacements, DruxtPlacementsReader } from './placements'

// For a wrapper: its props and its composables.
export { druxtBlockProps, druxtBlockRegionProps } from './props'
export { DRUXT_BLOCK, useDruxtBlock, useDruxtBlockContext, useDruxtBlockRegion, useDruxtBlockVisibility } from './composables'
export type { DruxtBlockContext, DruxtBlockRegionWrapperProps, DruxtBlockWrapperProps, UseDruxtBlock, UseDruxtBlockRegion } from './composables'

// The development tools' Blocks section.
export { decisionReason } from './devtools'
export type { DruxtBlockDecision, DruxtBlocksDevtoolsEntry } from './devtools'
