// Cuts a menu's links into the tree that one instance renders. This file is pure, so every instance of a menu shares
// one read, and applies its own depth and parent.
import type { DruxtMenuLink } from '../types'

/** Which part of the menu a tree holds. Levels count as Drupal counts them: 1 for the top level. */
export interface DruxtMenuTreeOptions {
  /** The link the tree starts below, such as `views_view:views.recipes.page_1`. Unset, it is the top of the menu. */
  parentId?: string
  /**
   * The first level the tree holds.
   *
   * A link above it is left out, and its children take its place. 0 and 1 are both the top.
   */
  minDepth?: number
  /** The last level the tree holds. Every level when unset. */
  maxDepth?: number
  /** How many levels the tree holds below its top, whatever level that is. 0 holds every level. */
  depth?: number
}

/** Compares text by its characters' codes, as Drupal compares it. It gives one answer in every language. */
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Siblings in Drupal's order: by weight, then by title, then by id.
 *
 * Drupal compares titles by their characters' codes, so `Zebra` is before `apple`. The server and the browser each
 * build the tree. A comparison by the rules of a language would differ between a server in one and a visitor in
 * another.
 */
const byWeight = (a: DruxtMenuLink, b: DruxtMenuLink): number => a.weight - b.weight || byCode(a.title, b.title) || byCode(a.id, b.id)

/**
 * Builds the tree of a menu's links, or of part of it.
 *
 * Each link in the tree is a copy, with its `depth` and `children` set, so the links given stay as they were.
 *
 * A link whose parent is not among them has no place in the tree. Menu link content under a system link is one such
 * link.
 *
 * @param links - The menu's links, flat, as a source gives them.
 * @param options - The part of the menu to hold.
 * @returns The tree's top-level links. None when `parentId` names a link that is not among them.
 *
 * @example @lang ts
 * // The second level of the menu, below the top-level link in the active trail.
 * const tree = buildTree(links, { parentId: trailIds(markTrail(buildTree(links), { path }))[0], depth: 1 })
 */
export const buildTree = (links: DruxtMenuLink[], { parentId, minDepth = 0, maxDepth, depth = 0 }: DruxtMenuTreeOptions = {}): DruxtMenuLink[] => {
  const children = new Map<string | undefined, DruxtMenuLink[]>()
  const ids = new Map<string, DruxtMenuLink>()
  for (const link of links) {
    ids.set(link.id, link)
    const siblings = children.get(link.parent)
    if (siblings) siblings.push(link)
    else children.set(link.parent, [link])
  }

  if (parentId !== undefined && !ids.has(parentId)) return []

  // The level of the links directly below the parent. It is one below the parent's own level.
  const above = new Set<string>()
  for (let id = parentId; id !== undefined && ids.has(id) && !above.has(id); id = ids.get(id)!.parent) above.add(id)
  const level = above.size + 1

  // `seen` guards against a parent loop, which a broken source could send.
  const grow = (parent: string | undefined, at: number, seen: Set<string>): DruxtMenuLink[] =>
    [...children.get(parent) || []].sort(byWeight).flatMap((link) => {
      if (seen.has(link.id) || (maxDepth !== undefined && at > maxDepth)) return []
      const below = grow(link.id, at + 1, new Set([...seen, link.id]))
      return at < minDepth ? below : [{ ...link, depth: at, children: below }]
    })

  // Cuts the tree to `depth` levels below its top.
  const cut = (tree: DruxtMenuLink[], left: number): DruxtMenuLink[] =>
    tree.map((link) => ({ ...link, children: left > 1 ? cut(link.children, left - 1) : [] }))

  const tree = grow(parentId, level, new Set(parentId === undefined ? [] : [parentId]))
  return depth > 0 ? cut(tree, depth) : tree
}
