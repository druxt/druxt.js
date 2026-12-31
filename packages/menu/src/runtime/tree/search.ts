// cspell:ignore Crème brûlée strasse Straße (accented titles, in examples)
// The menu as a flat index, and the sectional helpers that a breadcrumb-style menu or a menu search is built on.
//
// The helpers are pure, so the server and the browser give the same answers. A search needs no request, because the
// whole menu is already held.
import type { DruxtMenuLink } from '../types'

/** A link in a menu's flat index, for a search over the menu. */
export interface DruxtMenuIndexEntry {
  /** The link's id. */
  id: string
  /** The link text. */
  title: string
  /** The path, under the URL language's prefix, or an external link's whole URL. */
  url: string
  /** Whether the link leaves the site. */
  external: boolean
  /** The link's level in the tree. The top is 1. */
  depth: number
  /** The titles of the links above it, from the top down, such as `['Recipes', 'Mains']`. */
  ancestors: string[]
}

/**
 * Lists every link of a tree as a flat index, in the tree's order. Each entry has the titles of the links above it.
 *
 * @param tree - A tree from `buildTree()`, in one language.
 * @returns The index.
 *
 * @example @lang ts
 * flatten(tree)
 * // [{ id: 'recipes', title: 'Recipes', url: '/recipes', external: false, depth: 1, ancestors: [] }, ...]
 */
export const flatten = (tree: DruxtMenuLink[]): DruxtMenuIndexEntry[] => {
  const walk = (links: DruxtMenuLink[], ancestors: string[]): DruxtMenuIndexEntry[] => links.flatMap((link) => [
    { id: link.id, title: link.title, url: link.url, external: link.external, depth: link.depth, ancestors },
    ...walk(link.children, [...ancestors, link.title]),
  ])
  return walk(tree, [])
}

/**
 * Finds the entries of an index whose title holds the term, or that sit below a link whose title does.
 *
 * The match ignores case and accents, as the language compares them. So `creme` finds `Crème brûlée`, and `RECIPES`
 * finds `Recipes`. A letter that the language writes as two matches both, so `strasse` finds `Straße`.
 *
 * @param index - The index, from `flatten()`.
 * @param term - The text to look for. A blank term finds nothing.
 * @param langcode - The language the titles are in, such as `es`. Its comparison rules are used.
 * @returns The matching entries, in the index's order.
 *
 * @example @lang ts
 * findLinks(flatten(tree), 'creme', 'en')
 */
export const findLinks = (index: DruxtMenuIndexEntry[], term: string, langcode?: string): DruxtMenuIndexEntry[] => {
  // The term and the titles are composed alike, so an accent typed as a separate mark matches one that Drupal
  // stored composed.
  const wanted = term.normalize('NFC').trim()
  if (!wanted) return []

  let collator: Intl.Collator
  try {
    collator = new Intl.Collator(langcode || undefined, { sensitivity: 'base', usage: 'search' })
  } catch {
    // A langcode the runtime does not know, such as a custom one, compares by the default rules.
    collator = new Intl.Collator(undefined, { sensitivity: 'base', usage: 'search' })
  }

  // A match can be shorter or longer than the term, as one letter equals two in some languages: `ß` is `ss`, and `œ`
  // is `oe`. So a part of the title is compared at the term's own length first, then from half of it to twice.
  const lengths = [wanted.length]
  for (let length = Math.ceil(wanted.length / 2); length <= wanted.length * 2; length += 1) {
    if (length !== wanted.length) lengths.push(length)
  }
  const holds = (text: string): boolean => lengths.some((length) => {
    for (let at = 0; at + length <= text.length; at += 1) {
      if (collator.compare(text.slice(at, at + length), wanted) === 0) return true
    }
    return false
  })
  const composed = (text: string): boolean => holds(text.normalize('NFC'))
  return index.filter((entry) => composed(entry.title) || entry.ancestors.some(composed))
}

/**
 * Lists the links of a tree's trail, from the top down.
 *
 * The list ends at the active link, or at the deepest link in the trail.
 *
 * @param tree - A tree marked by `markTrail()`.
 * @returns The links. The list is empty when no link is in the trail.
 *
 * @example @lang ts
 * trailLinks(markTrail(tree, { path: '/recipes/pasta' })).map((link) => link.title)
 * // ['Recipes', 'Pasta']
 */
export const trailLinks = (tree: DruxtMenuLink[]): DruxtMenuLink[] => {
  const link = tree.find((item) => item.activeTrail)
  return link ? [link, ...trailLinks(link.children)] : []
}

/**
 * Lists the links at the level of a link, under the same parent, in the tree's order. The link itself is included.
 *
 * A breadcrumb-style menu renders one dropdown for each trail level from them.
 *
 * @param tree - A tree from `buildTree()`.
 * @param id - The link's id.
 * @returns The links. The list is empty when the tree has no such link.
 *
 * @example @lang ts
 * siblingsOf(tree, 'recipes').map((link) => link.title)
 * // ['Home', 'Articles', 'Recipes']
 */
export const siblingsOf = (tree: DruxtMenuLink[], id: string): DruxtMenuLink[] => {
  if (tree.some((link) => link.id === id)) return tree
  for (const link of tree) {
    const found = siblingsOf(link.children, id)
    if (found.length) return found
  }
  return []
}
