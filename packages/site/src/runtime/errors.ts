/** `DruxtSite` has no theme. None is set in `druxt.site.theme`, none is given as the prop, and the build read none. */
export const DRUXT_E11001 = 'DRUXT_E11001'

/** The build could not read the block placements, so `DruxtSite` has no default theme. */
export const DRUXT_E11002 = 'DRUXT_E11002'

/** Drupal publishes no decoupled settings to the build, refused the build's reader, or did not answer. */
export const DRUXT_E11003 = 'DRUXT_E11003'

/**
 * No region `DruxtSite` renders holds the theme's main block, so the page renders after the regions.
 *
 * A theme the site serves no placements for has no regions, so the page renders alone.
 */
export const DRUXT_E11004 = 'DRUXT_E11004'
