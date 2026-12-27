// The entry file of @druxt/blocks/visibility. Its helpers are pure, with no Vue or Nuxt, so a site's own code or
// another framework can use them.

// Whether a placement shows on a page, and the page's path as the conditions see it.
export { isVisible, pagePath } from './visibility'

// The parts of a block plugin's id.
export { pluginParts } from './plugin'
export type { DruxtBlockPluginParts } from './plugin'

// Types: the placement, its conditions, and the result of the check.
export type { DruxtBlockCondition, DruxtBlockPlacement, DruxtBlockUnknownVisibility, DruxtBlockVisibility, DruxtBlockVisibilityContext } from '../types'
