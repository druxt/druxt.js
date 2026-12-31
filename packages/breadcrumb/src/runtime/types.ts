// cspell:ignore Inicio (Spanish, in a home label example)
import type { DruxtMenuLink } from '@druxt/menu/tree'

/**
 * One crumb of a breadcrumb trail.
 *
 * @example @lang js
 * { text: 'Recipes', to: '/en/recipes' }
 */
export interface DruxtCrumb {
  /** The crumb's text. It is the route's label, or the menu link's title. */
  text: string
  /**
   * The path the crumb links to, under the URL language's prefix.
   *
   * It is not set for the current page, or for a menu link to nowhere.
   */
  to?: string
  /** Whether the crumb is the current page's. That crumb renders with `aria-current="page"` and no link. */
  current?: boolean
}

/**
 * One level of a breadcrumb trail.
 *
 * It holds the level's crumb. When the breadcrumb reads a menu, it also holds the links beside the crumb in that
 * menu. A breadcrumb-style menu renders a dropdown of the siblings at each level.
 */
export interface DruxtBreadcrumbLevel {
  /** The crumb. */
  crumb: DruxtCrumb
  /**
   * The menu links at the crumb's level, in order. The crumb's own link is included.
   *
   * It is empty for the home crumb, and when the trail comes from the router.
   */
  siblings: DruxtMenuLink[]
}

/**
 * The breadcrumb's settings, from `druxt.breadcrumb`.
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: {
 *     breadcrumb: { homeLabel: { en: 'Home', es: 'Inicio' } },
 *   },
 * })
 */
export interface DruxtBreadcrumbSettings {
  /**
   * The home crumb's text.
   *
   * The value is one string, or a map with one string for each langcode, such as `{ en: 'Home', es: 'Inicio' }`. A
   * map applies by the page's langcode, so a single-language site uses a string.
   *
   * It may be unset, or be a map that does not name the page's langcode. A breadcrumb with `menu` then takes the
   * menu's front page title. Otherwise the text is `Home`.
   */
  homeLabel?: string | Record<string, string>
}
