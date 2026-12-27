// Runtime exports. They are kept apart from the Nuxt module, so the browser bundle never imports @nuxt/kit.

// Types: the crumb, the level and the settings.
export type * from './types'

// For a wrapper: the props it declares, and the composable it calls.
export { druxtBreadcrumbProps } from './props'
export { DRUXT_BREADCRUMB, useDruxtBreadcrumb } from './composables'
export type { DruxtBreadcrumbContext, DruxtBreadcrumbWrapperProps, UseDruxtBreadcrumb } from './composables'

// Building the crumbs: the builders, the path and home crumb helpers, and the error codes.
export { buildCrumbs, DRUXT_BREADCRUMB_HOME_LABEL, DRUXT_E10001, DRUXT_E10002, frontPageTitle, homeLabel, homePath, isFrontPath, normalPath, parentPaths, trailLevels } from './crumbs'
export type { DruxtBuildCrumbsOptions, DruxtCrumbRoute, DruxtTrailLevelsOptions } from './crumbs'
