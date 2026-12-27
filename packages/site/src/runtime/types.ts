/**
 * The site's settings, under `druxt.site`.
 *
 * They have two sources. Drupal publishes its branding and its theme, through a decoupled settings source. The site
 * sets the same keys in `nuxt.config.ts`, and the site's values win.
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: {
 *     site: { theme: 'umami', regionsHidden: ['sidebar_first'] },
 *   },
 * })
 */
export interface DruxtSiteSettings {
  /**
   * The Drupal theme whose block layout the site renders, such as `umami`.
   *
   * When it is not set, the build reads the first theme with block placements. The admin themes are not counted.
   */
  theme?: string

  /**
   * The theme's regions, in the order the site renders them. Drupal's theme info lists them in such an order.
   *
   * When it is not set, the site renders the distinct regions of the theme's placements, in the placements' weight
   * order. That is not the theme's order.
   */
  regions?: string[]

  /**
   * The regions the site leaves out, by name, such as `['sidebar_first']`.
   *
   * A name that `regions` does not have is harmless, because the regions are filtered by name.
   */
  regionsHidden?: string[]

  /** The site's name, for the head's title template and the branding block. */
  name?: string

  /** The site's slogan, for the branding block. */
  slogan?: string

  /** The URL of the site's logo, for the branding block. */
  logo?: string

  /** The URL of the site's favicon, for the head. */
  favicon?: string
}

/**
 * `druxt.site` in `nuxt.config`: the settings, and the module's own options.
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/site'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org',
 *     site: { layout: false },
 *   },
 * })
 */
export interface DruxtSiteModuleOptions extends Partial<DruxtSiteSettings> {
  /**
   * Whether the module adds its default layout, when the site has no layouts directory. The default is `true`.
   *
   * The layout renders the theme's regions from `DruxtSite`.
   */
  layout?: boolean
}
