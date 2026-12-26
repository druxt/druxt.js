// Drupal's decoupled settings, as the `decoupled_settings` module publishes them, and what Druxt's settings take from
// them. Nothing here imports Vue, Nuxt or h3.

import { DRUXT_API_BASE, ownValue, trimEndSlashes } from '@druxt/core/routes'

/** `druxt.decoupledSettings` in nuxt.config. `false` in its place turns the read off. */
export interface DruxtDecoupledSettingsOptions {
  /**
   * The Consumer whose resolved settings are read, by client id. Unset, it is the connection's Consumer, and with none
   * the site's global values.
   */
  consumerId?: string
  /**
   * Whether the logo and favicon are served from the site's own origin, by a route that knows those two files alone.
   * On by default. Off, and on a static build, their URLs point at Drupal.
   */
  assets?: boolean
  /**
   * Exposed config objects to publish to the browser as well, by name, such as `system.site`. Only the `site` keys are
   * public otherwise, because a build that signs in can read settings a visitor may not.
   */
  public?: string[]
}

/** A theme's logo or favicon, as Drupal's theme settings resolve it. */
export interface DruxtDecoupledThemeAsset {
  url?: string
  use_default?: boolean
  mimetype?: string
}

/** The theme structure Drupal publishes when "Expose the active theme structure" is on. */
export interface DruxtDecoupledThemeManifest {
  /** The active theme's machine name, or the Consumer's own. */
  default: string
  /** The admin theme's machine name, or null. */
  admin?: string | null
  /** The config object the theme's settings are read from, such as `olivero.settings`. */
  settings_object?: string
  /** Machine name to label, in the theme's declared order. */
  regions: Record<string, string>
  /** The regions the theme hides. Not a subset of `regions`. */
  regions_hidden: string[]
  /** Each declared breakpoint's label, media query, weight and multipliers. */
  breakpoints?: Record<string, { label?: string, mediaQuery?: string, weight?: number, multipliers?: string[] }>
}

/** The decoupled settings document's attributes, as `/jsonapi/decoupled/settings` answers them. */
export interface DruxtDecoupledSettingsDocument {
  /** The Consumer the settings were resolved for, by client id, or null for the site's global values. */
  consumer?: string | null
  /** The exposed settings, keyed by config object name, such as `system.site`, then by key. */
  settings: Record<string, Record<string, unknown>>
  /** The theme structure, when Drupal exposes it. */
  theme?: DruxtDecoupledThemeManifest | null
}

/** The `site` keys the document fills, as `@druxt/site` and `@druxt/blocks` read them. */
export interface DruxtDecoupledSiteSettings {
  name?: string
  slogan?: string
  frontPage?: string
  logo?: string
  favicon?: string
  theme?: string
  regions?: string[]
  regionsHidden?: string[]
}

/** The path the site serves the logo and favicon under, beside Druxt's other routes. */
export const DRUXT_SETTINGS_ASSETS_PATH = `${DRUXT_API_BASE}/settings/assets`

/** The files the asset route knows. */
export const DRUXT_SETTINGS_ASSET_NAMES = ['logo', 'favicon'] as const

/** What a document becomes. */
export interface DruxtSettingsFromDecoupled {
  /** The public tier: the `site` keys, and any config object the site named in `public`. */
  public: { site: DruxtDecoupledSiteSettings, decoupled?: { settings: Record<string, Record<string, unknown>> } }
  /** The server tier: the whole document, which never reaches the browser. */
  server: { decoupled: { consumer: string | null, settings: Record<string, Record<string, unknown>>, theme: DruxtDecoupledThemeManifest | null } }
  /** Each proxied file's URL on Drupal, by name, for the asset route. */
  assets: Record<string, string>
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

const absolute = (url: string, baseUrl: string): string => {
  if (/^https?:\/\//.test(url)) return url
  const base = trimEndSlashes(baseUrl)
  let drupal: URL | undefined
  try {
    drupal = new URL(base)
  } catch {
    drupal = undefined
  }
  // A URL with a host and no scheme is another host's. The base gives it its scheme.
  if (url.startsWith('//')) {
    try {
      return new URL(url, drupal ?? 'https://druxt.invalid').href
    } catch {
      return url
    }
  }
  // A Drupal served under a path writes that path into a file's URL, so it is not added a second time.
  const under = drupal ? trimEndSlashes(drupal.pathname) : ''
  if (drupal && under && url.startsWith(`${under}/`)) return `${drupal.origin}${url}`
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`
}

// A file URL's extension, such as `.svg`, or nothing when it has none worth keeping.
const extensionOf = (url: string): string => {
  const path = url.split(/[?#]/)[0]!
  const match = /\.[a-z0-9]{1,5}$/i.exec(path.slice(path.lastIndexOf('/') + 1))
  return match ? match[0].toLowerCase() : ''
}

/**
 * Gets the name of the file an asset path asks for: `logo` for `logo`, `logo.svg` and `logo.png`.
 *
 * @param name - The last segment of the asset route's path.
 * @returns The asset's name, or undefined when the route does not know it.
 */
export const settingsAssetName = (name: string): (typeof DRUXT_SETTINGS_ASSET_NAMES)[number] | undefined => {
  const bare = name.replace(/\.[a-z0-9]{1,5}$/i, '')
  return (DRUXT_SETTINGS_ASSET_NAMES as readonly string[]).includes(bare) ? bare as (typeof DRUXT_SETTINGS_ASSET_NAMES)[number] : undefined
}

/**
 * Finds the config object that holds the theme's settings.
 *
 * It is the one the theme structure names. When that object is not exposed there is none: another theme's settings
 * are not the site's. Without a structure, it is the first exposed object named `<theme>.settings`.
 *
 * @param document - The decoupled settings document.
 * @returns The object's name, or undefined when none is exposed.
 */
export const themeSettingsObject = (document: DruxtDecoupledSettingsDocument): string | undefined => {
  const named = document.theme?.settings_object
  // The name is Drupal's. One that every object inherits a member for, such as `constructor`, is no exposed object.
  if (named) return ownValue(document.settings, named) ? named : undefined
  return Object.keys(document.settings).find((name) => name !== 'system.site' && name.endsWith('.settings'))
}

/**
 * Turns a decoupled settings document into Druxt's two tiers of settings.
 *
 * - The site's name, slogan and front page come from `system.site`.
 * - The logo and favicon come from the theme's settings. Proxied, each is a path on the site that keeps the file's
 *   extension, and its URL on Drupal is returned for the asset route.
 * - The theme, regions and hidden regions come from the theme structure. Without one, the theme is the settings
 *   object's name and the regions are left to the site module.
 * - The whole document goes to the server tier. A config object named in `publish` goes to the public tier too.
 *
 * @param document - The decoupled settings document.
 * @param options - Drupal's base URL, whether the files are proxied, and the config objects to publish.
 * @returns The public tier, the server tier and the proxied files.
 */
export const druxtSettingsFromDecoupled = (document: DruxtDecoupledSettingsDocument, { baseUrl, proxyAssets = true, publish = [] }: { baseUrl: string, proxyAssets?: boolean, publish?: string[] }): DruxtSettingsFromDecoupled => {
  const site: DruxtDecoupledSiteSettings = {}
  const system = (document.settings['system.site'] || {}) as { name?: unknown, slogan?: unknown, page?: { front?: unknown } }
  const name = text(system.name)
  const slogan = text(system.slogan)
  const frontPage = text(system.page?.front)
  if (name) site.name = name
  if (slogan) site.slogan = slogan
  if (frontPage) site.frontPage = frontPage

  const assets: Record<string, string> = {}
  const settingsObject = themeSettingsObject(document)
  const theme = settingsObject ? (ownValue(document.settings, settingsObject) as Record<string, DruxtDecoupledThemeAsset | undefined> | undefined) : undefined
  for (const asset of DRUXT_SETTINGS_ASSET_NAMES) {
    const url = text(theme?.[asset]?.url)
    if (!url) continue
    const target = absolute(url, baseUrl)
    if (proxyAssets) {
      assets[asset] = target
      // The file keeps its extension, so a static host serves a copy of it with the right type.
      site[asset] = `${DRUXT_SETTINGS_ASSETS_PATH}/${asset}${extensionOf(target)}`
    } else {
      site[asset] = target
    }
  }

  if (document.theme) {
    site.theme = document.theme.default
    site.regions = Object.keys(document.theme.regions || {})
    site.regionsHidden = [...(document.theme.regions_hidden || [])]
  } else if (settingsObject) {
    site.theme = settingsObject.replace(/\.settings$/, '')
  }

  const published = Object.fromEntries(publish.filter((object) => ownValue(document.settings, object)).map((object) => [object, document.settings[object]!]))
  return {
    public: { site, ...(Object.keys(published).length ? { decoupled: { settings: published } } : {}) },
    server: { decoupled: { consumer: document.consumer ?? null, settings: document.settings, theme: document.theme ?? null } },
    assets,
  }
}
