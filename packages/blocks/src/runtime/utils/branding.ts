import type { DruxtBlockPlacement } from '../types'

/** The site's name, slogan and logo, as Drupal publishes them in Druxt's settings. */
export interface DruxtSiteSettings {
  /** The site's name. */
  name?: string
  /** The site's slogan. */
  slogan?: string
  /** The URL of the site's logo. */
  logo?: string
}

/**
 * Gets the parts a branding placement shows, from the placement's settings and the site's settings.
 *
 * - The logo and the slogan show when the placement turns them on and the site has them.
 * - The name shows when the placement turns it on. It is the site's name, or the block's label without one.
 *
 * There can be no parts at all, and the block then renders nothing. That happens on a backend that publishes no site
 * settings, for a placement with the name turned off.
 *
 * @param block - The branding placement.
 * @param site - The site's settings.
 * @returns The `logo`, the `name` and the `slogan`, each only when it shows.
 */
export const brandingParts = (block: DruxtBlockPlacement | undefined, site: DruxtSiteSettings): { logo?: string, name?: string, slogan?: string } => {
  const settings = block?.attributes.settings || {}
  const label = typeof settings.label === 'string' ? settings.label : ''
  return {
    ...(settings.use_site_logo && site.logo ? { logo: site.logo } : {}),
    ...(settings.use_site_name && (site.name || label) ? { name: site.name || label } : {}),
    ...(settings.use_site_slogan && site.slogan ? { slogan: site.slogan } : {}),
  }
}
