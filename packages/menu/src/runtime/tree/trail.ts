// Marks the active link and its trail in a menu tree. This file is pure, so the server and the browser mark the same
// links.
import { trimEndSlashes } from '@druxt/core/routes'
import type { DruxtMenuLink } from '../types'

/** The page to mark the trail for. */
export interface DruxtMenuTrailOptions {
  /** The current path, such as `/es/recipes/pasta`. */
  path: string
  /** The path of the route's entity, under the same prefix, such as `/es/node/7`. It matches a link to the entity. */
  systemPath?: string
  /** The URL language's prefix, such as `es`. With it, `/es` is not taken for a parent of every page. */
  prefix?: string
}

/** A path without its trailing slash, query or fragment. */
const normal = (url: string): string => {
  const path = url.split(/[?#]/, 1)[0]!
  // The slashes at its end are removed. A path of slashes alone becomes `/`.
  return trimEndSlashes(path) || (path ? '/' : '')
}

/**
 * Marks the links of a tree for a page.
 *
 * - A link is `active` when its URL is the path or the system path, and no link below it is active. So a parent that
 *   shares its child's URL is in the trail, not active.
 * - A link is `activeTrail` when it is active or above an active link, as in Drupal's active trail.
 * - When no link is active, a link whose URL starts the path, such as `/recipes` for `/recipes/pasta`, is in the
 *   trail, and so is every link above it. None is active.
 *
 * @param tree - The tree, from `buildTree()`.
 * @param options - The page.
 * @returns A copy of the tree with every link marked. The tree given stays as it was.
 */
export const markTrail = (tree: DruxtMenuLink[], { path, systemPath, prefix }: DruxtMenuTrailOptions): DruxtMenuLink[] => {
  const exact = new Set([path, systemPath].filter((url): url is string => !!url).map(normal))

  // The path and every path above it, below the prefix. For `/recipes/pasta`, they are `/recipes` and
  // `/recipes/pasta`.
  const home = prefix ? `/${prefix}` : '/'
  const segments = normal(path).split('/').filter(Boolean)
  const above = new Set(segments.map((_, index) => `/${segments.slice(0, index + 1).join('/')}`).filter((url) => url !== home))

  const internal = (link: DruxtMenuLink): string | undefined => (link.external || !link.url ? undefined : normal(link.url))
  const anyExact = (links: DruxtMenuLink[]): boolean =>
    links.some((link) => exact.has(internal(link) as string) || anyExact(link.children))
  const matches = anyExact(tree) ? exact : above
  const active = matches === exact

  const anyActive = (links: DruxtMenuLink[]): boolean => links.some((link) => link.active || anyActive(link.children))
  const mark = (links: DruxtMenuLink[]): DruxtMenuLink[] => links.map((link) => {
    const children = mark(link.children)
    const hit = matches.has(internal(link) as string)
    return { ...link, children, active: active && hit && !anyActive(children), activeTrail: hit || children.some((child) => child.activeTrail) }
  })
  return mark(tree)
}

/**
 * Lists the ids of the links in a tree's trail, from the top down.
 *
 * @param tree - A tree marked by `markTrail()`.
 * @returns The ids, such as `['recipes', 'recipes-pasta']`. The list is empty when no link is in the trail.
 */
export const trailIds = (tree: DruxtMenuLink[]): string[] => tree.flatMap((link) =>
  link.activeTrail ? [link.id, ...trailIds(link.children)] : [])
