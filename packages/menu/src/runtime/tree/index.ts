// @druxt/menu/tree: the menu's pure helpers, with no framework code. A module that reads a menu's tree or trail, such
// as the breadcrumb, imports these without the menu store, its reads or Vue.

// Types: the link and the sources.
export type { DruxtMenuLink, DruxtMenuSource, DruxtMenuSourceName } from '../types'

// The parser of each source, and the URL helpers they use.
export { fromLinkset, fromMenuItems, fromMenuLinkContent, isExternal, withPrefix } from './sources'

// The tree builder.
export { buildTree } from './tree'
export type { DruxtMenuTreeOptions } from './tree'

// The active trail.
export { markTrail, trailIds } from './trail'
export type { DruxtMenuTrailOptions } from './trail'

// The flat index, the search, and the trail and sibling helpers.
export { findLinks, flatten, siblingsOf, trailLinks } from './search'
export type { DruxtMenuIndexEntry } from './search'
