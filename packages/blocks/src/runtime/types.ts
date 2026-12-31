/**
 * A block plugin's settings, as Drupal stores them on the placement.
 *
 * Each plugin adds its own settings, such as a menu block's `level`.
 */
export interface DruxtBlockPluginSettings {
  /** The plugin, such as `system_menu_block:main`. */
  id?: string
  /** The block's label, in the URL language. */
  label?: string
  /** Whether the block shows its label: `visible` when it does, and `0` when it does not. */
  label_display?: string | number | boolean
  /** The module that provides the plugin. */
  provider?: string
  [setting: string]: unknown
}

/** One visibility condition of a placement, such as `request_path`, as Drupal stores it. */
export interface DruxtBlockCondition {
  /** The condition plugin, such as `request_path`. */
  id?: string
  /** Whether the condition is inverted. */
  negate?: boolean
  [setting: string]: unknown
}

/**
 * A block placement, a `block--block` resource. It says where a theme places a block plugin, with the block's
 * settings and visibility.
 *
 * The server keeps these attributes only, and no links. So no backend URL reaches the browser.
 */
export interface DruxtBlockPlacement {
  /** The JSON:API resource type. */
  type: 'block--block' | string
  /** The placement's uuid. */
  id: string
  /** The attributes the server keeps. */
  attributes: {
    /** The placement's machine name, such as `umami_branding`. */
    drupal_internal__id: string
    /** The block plugin, such as `system_branding_block` or `system_menu_block:main`. */
    plugin: string
    /** The theme region, such as `header`. */
    region: string
    /** The theme, such as `umami`. */
    theme: string
    /** The placement's weight in its region, lightest first. */
    weight: number
    /** Whether the placement is enabled. */
    status: boolean
    /** The block plugin's settings. */
    settings: DruxtBlockPluginSettings
    /** The visibility conditions, by key. Drupal sends an empty list when there are none. */
    visibility: Record<string, DruxtBlockCondition> | unknown[]
    /** The config, content and modules the placement depends on, such as `content: ['block_content:basic:<uuid>']`. */
    dependencies: Record<string, unknown>
    /** An attribute that `druxt.blocks.query.fields` keeps. */
    [attribute: string]: unknown
  }
}

/** The page, which a visibility condition is checked against. */
export interface DruxtBlockVisibilityContext {
  /** The page's path without its language prefix, such as `/recipes/borscht`. Drupal matches the path alias. */
  path: string
  /** The system path of the route's entity, without a prefix, such as `/node/1`. Drupal matches it as well. */
  systemPath?: string
  /** Whether the page is the site's front page. `<front>` names it in a condition. */
  front: boolean
  /** The page's langcode, for the `language` condition. */
  lang?: string
  /** The type and bundle of the route's entity, for the `entity_bundle:<type>` and `node_type` conditions. */
  entity?: { type?: string, bundle?: string }
}

/** Whether a placement shows on a page, and why. */
export interface DruxtBlockVisibility {
  /** Whether the block renders. */
  visible: boolean
  /** The conditions the frontend cannot check, such as `user_role`. It is not set when every condition was checked. */
  unchecked?: string[]
  /** The checked conditions the page did not meet. It is not set when the page met every one. */
  failed?: string[]
}

/**
 * What happens to a block with a condition the frontend cannot check.
 *
 * `hide` hides the block from every visitor, and is the default. `show` shows it to every visitor, an anonymous one
 * too. 1.x did neither: it read the placements with each visitor's own access.
 */
export type DruxtBlockUnknownVisibility = 'hide' | 'show'

/**
 * The blocks module's settings, under `druxt.blocks`.
 *
 * @example <caption>Keep each placement's langcode, nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: { blocks: { query: { fields: ['langcode'] } } },
 * })
 *
 * @example <caption>Show a block whose condition the frontend cannot check, to every visitor</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: { blocks: { visibility: { unknown: 'show' } } },
 * })
 */
export interface DruxtBlocksSettings {
  /**
   * What each placement keeps.
   *
   * A placement always keeps its plugin, region, theme, weight, status, settings, visibility and dependencies.
   */
  query: {
    /** More placement attributes to keep, such as `langcode`. */
    fields?: string[]
  }
  /** How a placement's visibility conditions are checked. */
  visibility: {
    /**
     * What happens to a block with a condition the frontend cannot check, such as `user_role`, `current_theme`,
     * `response_status` or a contributed module's condition.
     *
     * - `hide` hides the block from every visitor. It is the default, because showing a block restricted to a role
     *   to every visitor would leak it.
     * - `show` renders the block for every visitor, an anonymous one too.
     *
     * Every visitor gets the same placements, which the server reads once with the build's credentials. 1.x read
     * them with each visitor's own access, so a block limited to a role showed to that role alone.
     */
    unknown: DruxtBlockUnknownVisibility
  }
}

/** One placement, read by its machine name or uuid, and the theme it is placed in. */
export interface DruxtHeldPlacement {
  /** The theme the placement is in. */
  theme: string
  /** The placement. */
  placement: DruxtBlockPlacement
}

declare module 'h3' {
  interface H3EventContext {
    /** Gets a theme's placements for a language, from the placements the process holds. It is for a server render. */
    druxtBlocks?: (theme: string, lang?: string) => Promise<DruxtBlockPlacement[]>
    /** Gets one placement for a language, by its machine name or uuid, with its theme. It is for a server render. */
    druxtBlock?: (block: string, lang?: string) => Promise<DruxtHeldPlacement>
  }
}

declare module 'vue' {
  interface ComponentCustomOptions {
    /**
     * Marks a bundled block default.
     *
     * With it, `DruxtBlock` tells a default from a site's component that is registered under the same name. Only the
     * defaults that @druxt/blocks ships declare it.
     */
    druxtBlockDefault?: boolean
  }
}
