// Runtime exports. They are kept apart from the Nuxt module, so the browser bundle never imports @nuxt/kit.

// Types: the settings, the sources and the link.
export type * from './types'

// For a wrapper: the props it declares, and the composable it calls.
export { druxtMenuProps } from './props'
export { DRUXT_MENU, useDruxtMenu } from './composables'
export type { DruxtMenuContext, DruxtMenuItemOptions, DruxtMenuWrapperProps, UseDruxtMenu } from './composables'

// The component. The module registers it globally, so a local registration is a choice.
export { default as DruxtMenuComponent } from './components/DruxtMenu'

// The store.
export { useDruxtMenuStore, watchDruxtMenuLogin } from './store'
export type { DruxtMenuService, DruxtMenuState, DruxtMenuTreeHelpers, FlushMenuContext, GetMenuContext } from './store'

// Reading a menu: the source detection, the read, its key, its query and its lifetime.
export { DRUXT_E09001, DRUXT_E09002, DRUXT_MENU_SOURCES, forgetSource, menuKey, menuLifetime, menuQuery, readMenu, resolveSource } from './fetch'
export type { DruxtMenuReadOptions } from './fetch'

// The parser of each source, and the URL helpers they use.
export { fromLinkset, fromMenuItems, fromMenuLinkContent, isExternal, withPrefix } from './tree/sources'

// The tree builder, and the active trail.
export { buildTree } from './tree/tree'
export type { DruxtMenuTreeOptions } from './tree/tree'
export { markTrail, trailIds } from './tree/trail'
export type { DruxtMenuTrailOptions } from './tree/trail'

// The flat index, the search, and the trail and sibling helpers.
export { findLinks, flatten, siblingsOf, trailLinks } from './tree/search'
export type { DruxtMenuIndexEntry } from './tree/search'
