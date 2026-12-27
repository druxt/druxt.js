// Turns each menu source Drupal offers into one list of links.
//
// This file is pure: it has no Vue, Nuxt or request code. So the server, the browser and a test read a source alike.
import { underPrefix } from '@druxt/client'
import type { JsonApiCollection, JsonApiResource } from '@druxt/client'
import { isFilePath } from '@druxt/core/files'
import type { DruxtMenuLink } from '../types'

/** Whether a URL leaves the site. It does when it has a scheme, such as `https:` or `mailto:`, or starts with `//`. */
export const isExternal = (url: string): boolean => /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)

/**
 * Puts an internal path under a language prefix, unless it is there already.
 *
 * A path's first segment is compared with the prefix decoded, so `/fran%C3%A7ais/recetas` is under `français`. A
 * fragment or a query alone, such as `#details`, is on the current page, and is left as it is.
 *
 * @param url - The path, such as `/recipes`. An external URL is returned as it is, and so is a path to a Drupal file,
 *   which Drupal serves under no language prefix.
 * @param prefix - The URL prefix the site serves the language at, such as `es` or `spanish`, or none.
 * @returns The path under the prefix, such as `/es/recipes`. The front page becomes `/es`.
 */
export const withPrefix = (url: string, prefix?: string): string => {
  if (!prefix || !url || isExternal(url) || isFilePath(url.split(/[?#]/)[0]!)) return url
  // Already under the prefix: `/es`, `/es/recipes` and `/es?page=1` are, but `/espresso` is not.
  return underPrefix(url, prefix)
}

/** Makes a link as a source gives it: flat, with no children and no trail. The tree and trail helpers add those. */
const link = (fields: Pick<DruxtMenuLink, 'id' | 'parent' | 'title' | 'url' | 'weight'> & Partial<DruxtMenuLink>): DruxtMenuLink => ({
  external: isExternal(fields.url),
  depth: 1,
  active: false,
  activeTrail: false,
  children: [],
  ...fields,
})

// Readers for a source's untyped data. `text()` gives an empty string for a value that is not a string. `number()`
// gives 0 for one that is not a finite number.
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const number = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0)

/** Lists the resources of every page of a collection. A disabled link is left out. */
const resources = (collections: JsonApiCollection[]): JsonApiResource[] => (collections || [])
  .flatMap((collection) => (Array.isArray(collection?.data) ? collection.data : []))
  .filter((resource) => isObject(resource) && resource.attributes?.enabled !== false)

/**
 * Reads a linkset item's place in the tree, as its segments.
 *
 * - Core sends one segment for each level, such as `["3", "0"]`.
 * - The contributed Decoupled Menus module sends one dotted string, such as `[".003.000"]`.
 */
const hierarchy = (item: Record<string, unknown>): string[] => {
  const value = item.hierarchy ?? item['drupal-menu-hierarchy']
  const segments = (Array.isArray(value) ? value : [value]).map(text).filter(Boolean)
  return segments.length === 1 && segments[0]!.includes('.') ? segments[0]!.split('.').filter(Boolean) : segments
}

/**
 * Reads a linkset, from Drupal core's `/<prefix>/system/menu/<name>/linkset`.
 *
 * Each link's id is its place in the tree, such as `3.0` for the first child of the fourth top-level link. Its parent
 * is the place above. Its weight is its position among its siblings.
 *
 * @param doc - The linkset document.
 * @param prefix - The URL language's prefix, such as `es`. Drupal has usually given it to the links already.
 * @returns The menu's links, flat, in Drupal's order. None for a document that is not a linkset.
 *
 * @example @lang ts
 * const links = fromLinkset(await $fetch('/es/system/menu/main/linkset'), 'es')
 */
export const fromLinkset = (doc: unknown, prefix?: string): DruxtMenuLink[] => {
  const linkset = isObject(doc) && Array.isArray(doc.linkset) ? doc.linkset : []
  const items = linkset.flatMap((entry: unknown) => (isObject(entry) && Array.isArray(entry.item) ? entry.item : []))
  return items.filter(isObject).flatMap((item) => {
    const segments = hierarchy(item)
    if (!segments.length) return []
    const href = text(item.href)
    return [link({
      id: segments.join('.'),
      parent: segments.length > 1 ? segments.slice(0, -1).join('.') : undefined,
      title: text(item.title),
      url: withPrefix(href, prefix),
      weight: number(segments.at(-1)),
    })]
  })
}

/**
 * Reads the JSON:API Menu Items module's collection, from `/<prefix>/jsonapi/menu_items/<name>`.
 *
 * Each link's id is its menu link plugin id, such as `standard.front_page`. Its resource is kept as `entity`, with
 * the two attributes 1.x added: `link.uri`, which is `internal:` and the URL, and a `parent` of null at the top level.
 *
 * @param collections - Every page of the collection.
 * @param prefix - The URL language's prefix, such as `es`. Drupal has usually given it to the links already.
 * @returns The menu's links, flat, without disabled ones.
 */
export const fromMenuItems = (collections: JsonApiCollection[], prefix?: string): DruxtMenuLink[] =>
  resources(collections).map((resource) => {
    const attributes = resource.attributes || {}
    return link({
      id: resource.id,
      parent: text(attributes.parent) || undefined,
      title: text(attributes.title),
      url: withPrefix(text(attributes.url), prefix),
      weight: number(attributes.weight),
      // The resource, with the link field and the null parent 1.x gave it, which a 1.x wrapper reads.
      entity: { ...resource, attributes: { ...attributes, link: { uri: `internal:${text(attributes.url)}` }, parent: text(attributes.parent) || null } },
    })
  })

/**
 * Turns a menu link content URI into a path. `internal:/node/1` and `entity:node/1` both become `/node/1`.
 *
 * A route other than the front page cannot be resolved here, so it becomes empty, as `<nolink>` does.
 */
const fromUri = (uri: string): string => {
  const [, scheme = '', rest = ''] = /^([a-z][a-z\d+.-]*):(.*)$/i.exec(uri) || []
  switch (scheme) {
    case 'internal':
      return rest
    case 'entity':
    case 'base':
      return `/${rest.replace(/^\//, '')}`
    case 'route':
      return rest === '<front>' ? '/' : ''
    default:
      return uri
  }
}

/**
 * Reads core's JSON:API collection of menu link content entities, from
 * `/<prefix>/jsonapi/menu_link_content/menu_link_content?filter[menu_name]=<name>`.
 *
 * - Each link's id is its menu link plugin id, `menu_link_content:<uuid>`. That is how a child names its parent.
 * - Its resource is kept as `entity`, with the `url` attribute 1.x added: the URL as Drupal sent it.
 * - Its URL is the one Drupal resolved, which is its alias under the prefix, when Drupal sends
 *   `link.resolvable_uri`. An empty one is a link with no URL. When Drupal sends none, the URL is `link.uri` as a
 *   path under the prefix.
 * - Whether it is external is read from the URL, because Drupal's own `external` flag is false for a link saved
 *   without its form.
 * - A link whose parent is a system link has no place in the tree, because this source cannot read a system link.
 *
 * @param collections - Every page of the collection.
 * @param prefix - The URL language's prefix, such as `es`.
 * @returns The menu's links, flat, without disabled ones.
 */
export const fromMenuLinkContent = (collections: JsonApiCollection[], prefix?: string): DruxtMenuLink[] =>
  resources(collections).map((resource) => {
    const attributes = resource.attributes || {}
    const field = isObject(attributes.link) ? attributes.link : {}
    // An empty resolvable URI is Drupal's answer: the link has no URL.
    const url = typeof field.resolvable_uri === 'string' ? field.resolvable_uri : fromUri(text(field.uri))
    return link({
      id: `menu_link_content:${resource.id}`,
      parent: text(attributes.parent) || undefined,
      title: text(attributes.title),
      url: withPrefix(url, prefix),
      weight: number(attributes.weight),
      // The resource, with the URL 1.x gave it, which a 1.x wrapper reads.
      entity: { ...resource, attributes: { ...attributes, url } },
    })
  })
