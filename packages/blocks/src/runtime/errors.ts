/**
 * Drupal refused the read of a theme's block placements, at build or on the server.
 *
 * The message names the permissions.
 */
export const DRUXT_E08001 = 'DRUXT_E08001'

/** A `DruxtBlock` was given none of `id`, `uuid` and `block`, so it has no placement to render. */
export const DRUXT_E08002 = 'DRUXT_E08002'

/** A placement has a visibility condition the frontend cannot check, such as `user_role`, so it is hidden. */
export const DRUXT_E08003 = 'DRUXT_E08003'

/** A bundled block wrapper hands off to a module the site does not install, such as `DruxtMenu` without `@druxt/menu`. */
export const DRUXT_E08004 = 'DRUXT_E08004'

/**
 * A Views block has its own page size, `items_per_page`, and it is not sent yet.
 *
 * Drupal answers a size outside the display's exposed options with no rows, and the view does not know those
 * options yet. So the view shows its own page size.
 */
export const DRUXT_E08005 = 'DRUXT_E08005'
