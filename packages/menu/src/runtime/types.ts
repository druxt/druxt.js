// cspell:ignore Mostrar submenú (Spanish, in a toggle label example)
import type { JsonApiResource } from '@druxt/client'

/**
 * Where a menu is read from.
 *
 * - `linkset`: Drupal core's linkset endpoint, `/<prefix>/system/menu/<name>/linkset`. It is in Drupal from 10.1,
 *   and needs `system.feature_flags:linkset_endpoint` on. It gives every link as the visitor may see it, system links
 *   such as Home included.
 * - `jsonapi_menu_items`: the JSON:API Menu Items module, at `/<prefix>/jsonapi/menu_items/<name>`. It gives every
 *   link too.
 * - `menu_link_content`: core's JSON:API collection of menu link content entities. It gives the links an editor
 *   added, and no others.
 * - `auto`: tries each of them in that order, and reads from the first that answers.
 */
export type DruxtMenuSource = 'auto' | 'linkset' | 'jsonapi_menu_items' | 'menu_link_content'

/** A source that a menu is read from. `auto` is not one: it resolves to the first source that answers. */
export type DruxtMenuSourceName = Exclude<DruxtMenuSource, 'auto'>

/**
 * What the two JSON:API sources request. The linkset endpoint takes no query.
 *
 * @example <caption>Only the fields the menu needs</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: { menu: { query: { requiredOnly: true } } },
 * })
 *
 * @example <caption>A field of the site's beside them</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: { menu: { query: { fields: ['field_icon'] } } },
 * })
 */
export interface DruxtMenuQuerySettings {
  /** Fields to request. The ones the menu needs are added to them. */
  fields?: string[]
  /** Requests only the fields the menu needs. */
  requiredOnly?: boolean
}

/**
 * The menu's settings. They come from `druxt.menu`, from a wrapper, and from the `settings` prop.
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: {
 *     menu: {
 *       source: 'jsonapi_menu_items',
 *       query: { requiredOnly: true },
 *     },
 *   },
 * })
 */
export interface DruxtMenuSettings {
  /** Where the menu is read from. It is `auto` by default. */
  source: DruxtMenuSource
  /** What the two JSON:API sources request. */
  query: DruxtMenuQuerySettings
  /**
   * The accessible name of a collapsible menu's disclosure button.
   *
   * `%title` is replaced by the link's title. The value is one string, or a map with one string for each langcode,
   * such as `{ en: 'Show %title submenu', es: 'Mostrar el submenú %title' }`.
   *
   * The default is `Show %title submenu`. A langcode the map does not name gets the default too. A map applies by
   * the page's langcode, so a single-language site uses a string.
   */
  toggleLabel: string | Record<string, string>
}

/** A menu link, as every source gives it. */
export interface DruxtMenuLink {
  /**
   * The link's id within its menu.
   *
   * - From the JSON:API sources, it is the menu link plugin id, such as `menu_link_content:<uuid>` or
   *   `standard.front_page`.
   * - From a linkset, it is the position in the tree, such as `3.0`.
   */
  id: string
  /** The parent link's id. It is unset for a link at the top level. */
  parent?: string
  /** The link text. */
  title: string
  /** The path, under the URL language's prefix, or an external link's whole URL. It is empty for a link to nowhere. */
  url: string
  /** Whether the link leaves the site. */
  external: boolean
  /** The link's weight among its siblings, lightest first. */
  weight: number
  /** The link's level in the menu, as Drupal counts: 1 for the top level. */
  depth: number
  /** Whether the link is the current page's. */
  active: boolean
  /** Whether the link is the current page's or one of its ancestors. */
  activeTrail: boolean
  /**
   * Whether the link stands for the current page.
   *
   * It is set in an instance whose depth cuts off the active link. The deepest link of the trail that the instance
   * renders is then `current`, and carries `aria-current`.
   */
  current?: boolean
  /** The links below this one. */
  children: DruxtMenuLink[]
  /**
   * The JSON:API resource the link was read from. Only a JSON:API source sets it.
   *
   * It has the attributes 1.x added: `url` from menu link content, and `link.uri` and a null top-level `parent` from
   * JSON:API Menu Items.
   */
  entity?: JsonApiResource
}
