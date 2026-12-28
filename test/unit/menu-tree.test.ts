import { describe, expect, it } from 'vitest'
import { buildTree } from '../../packages/menu/src/runtime/tree/tree'
import { markTrail, trailIds } from '../../packages/menu/src/runtime/tree/trail'
import type { DruxtMenuLink } from '../../packages/menu/src/runtime/types'
import { DRUXT_MENU_TOGGLE_LABEL, toggleLabel } from '../../packages/menu/src/runtime/utils/toggle'
import { INHERITED_KEYS } from '../inherited'

/** A link as a parser gives it: flat, with no children and no trail. */
const link = (id: string, url: string, parent?: string, weight = 0): DruxtMenuLink =>
  ({ id, parent, title: id, url, external: false, weight, depth: 1, active: false, activeTrail: false, children: [] })

// Given out of order, to show the tree is sorted by weight and then title.
const links: DruxtMenuLink[] = [
  link('recipes-x', '/recipes/x', 'recipes'),
  link('recipes', '/recipes', undefined, 10),
  link('home', '/', undefined, 0),
  link('starters', '/recipes/x/starters', 'recipes-x'),
  link('mains', '/recipes/x/mains', 'recipes-x', -1),
  link('articles', '/articles', undefined, 5),
  // A link whose parent is not in the menu, as menu link content under a system link.
  link('orphan', '/orphan', 'views_view:views.frontpage.page_1'),
]

/** The tree as nested ids. */
type Ids = Array<string | [string, Ids]>
const ids = (tree: DruxtMenuLink[]): Ids => tree.map((item) => (item.children.length ? [item.id, ids(item.children)] : item.id))

describe('buildTree', () => {
  it('nests every level under its parent, sorted by weight and then title, and leaves out orphans', () => {
    expect(ids(buildTree(links))).toEqual(['home', 'articles', ['recipes', [['recipes-x', ['mains', 'starters']]]]])
  })

  // Drupal sorts by weight, title and plugin ID, comparing the text by its bytes. 1.x rendered the order Drupal sent.
  it('sorts links of one weight as Drupal does, by code, whatever the language of the server or the browser', () => {
    const titled = (id: string, title: string): DruxtMenuLink => ({ ...link(id, `/${id}`), title })
    const sorted = (...titles: string[]) => buildTree(titles.map((title, at) => titled(String(at), title))).map((item) => item.title)
    expect(sorted('Ä', 'apple', 'Zebra', 'A')).toEqual(['A', 'Zebra', 'apple', 'Ä'])
    expect(ids(buildTree([titled('b', 'Same'), titled('a', 'Same')]))).toEqual(['a', 'b'])
  })

  it('sets each link\'s depth, one for the top level, and copies the links rather than changing them', () => {
    const tree = buildTree(links)
    expect(tree[2]!.depth).toBe(1)
    expect(tree[2]!.children[0]!.depth).toBe(2)
    expect(tree[2]!.children[0]!.children[0]!.depth).toBe(3)
    expect(links.every((item) => item.depth === 1 && !item.children.length)).toBe(true)
  })

  it('renders depth levels from the top: depth 1 is the top level alone, and 0 is every level', () => {
    expect(ids(buildTree(links, { depth: 1 }))).toEqual(['home', 'articles', 'recipes'])
    expect(ids(buildTree(links, { depth: 2 }))).toEqual(['home', 'articles', ['recipes', ['recipes-x']]])
    expect(buildTree(links, { depth: 0 })).toEqual(buildTree(links))
  })

  // Drupal's menu levels: 1 is the top level, so 0 and 1 both start there.
  it('starts at minDepth, lifting the links below a skipped level into its place', () => {
    expect(buildTree(links, { minDepth: 1 })).toEqual(buildTree(links))
    expect(ids(buildTree(links, { minDepth: 2 }))).toEqual([['recipes-x', ['mains', 'starters']]])
    expect(ids(buildTree(links, { minDepth: 3 }))).toEqual(['mains', 'starters'])
  })

  it('stops at maxDepth', () => {
    expect(ids(buildTree(links, { maxDepth: 2 }))).toEqual(['home', 'articles', ['recipes', ['recipes-x']]])
    expect(ids(buildTree(links, { maxDepth: 1 }))).toEqual(['home', 'articles', 'recipes'])
    expect(ids(buildTree(links, { minDepth: 2, maxDepth: 2 }))).toEqual(['recipes-x'])
  })

  it('roots the tree at parentId, counting depth from there', () => {
    expect(ids(buildTree(links, { parentId: 'recipes' }))).toEqual([['recipes-x', ['mains', 'starters']]])
    expect(ids(buildTree(links, { parentId: 'recipes', depth: 1 }))).toEqual(['recipes-x'])
    expect(buildTree(links, { parentId: 'recipes' })[0]!.depth).toBe(2)
    expect(buildTree(links, { parentId: 'missing' })).toEqual([])
  })
})

describe('markTrail', () => {
  it('makes only the deepest of the links to the page active, its parents with the same URL trail only', () => {
    const same = buildTree([link('recipes', '/recipes'), link('all', '/recipes', 'recipes'), link('pasta', '/recipes/pasta', 'recipes')])
    const marked = markTrail(same, { path: '/recipes' })
    expect([marked[0]!.active, marked[0]!.activeTrail]).toEqual([false, true])
    const all = marked[0]!.children.find((child) => child.id === 'all')!
    expect([all.active, all.activeTrail]).toEqual([true, true])
  })

  const tree = buildTree(links)
  const find = (marked: DruxtMenuLink[], id: string): DruxtMenuLink | undefined => {
    for (const item of marked) {
      if (item.id === id) return item
      const found = find(item.children, id)
      if (found) return found
    }
  }
  const flags = (marked: DruxtMenuLink[]) => Object.fromEntries(['home', 'articles', 'recipes', 'recipes-x', 'mains', 'starters']
    .map((id) => [id, [find(marked, id)!.active, find(marked, id)!.activeTrail]]))

  it('marks the link whose URL is the path active, and it and its ancestors in the trail', () => {
    expect(flags(markTrail(tree, { path: '/recipes/x/mains' }))).toEqual({
      'home': [false, false],
      'articles': [false, false],
      'recipes': [false, true],
      'recipes-x': [false, true],
      'mains': [true, true],
      'starters': [false, false],
    })
  })

  it('matches the route entity\'s system path when no link has the alias', () => {
    const withNode = buildTree([...links, link('node', '/node/7', 'recipes')])
    const marked = markTrail(withNode, { path: '/recipes/seven', systemPath: '/node/7' })
    expect([find(marked, 'node')!.active, find(marked, 'node')!.activeTrail]).toEqual([true, true])
    expect([find(marked, 'recipes')!.active, find(marked, 'recipes')!.activeTrail]).toEqual([false, true])
  })

  it('falls back to the path\'s prefixes, so /recipes/y is in the trail of /recipes, with nothing active', () => {
    expect(flags(markTrail(tree, { path: '/recipes/y' }))).toEqual({
      'home': [false, false],
      'articles': [false, false],
      'recipes': [false, true],
      'recipes-x': [false, false],
      'mains': [false, false],
      'starters': [false, false],
    })
  })

  it('never takes the language prefix\'s front page for a prefix of every path', () => {
    const prefixed = buildTree([link('home', '/es'), link('recipes', '/es/recipes', undefined, 1)])
    const marked = markTrail(prefixed, { path: '/es/recipes/y', prefix: 'es' })
    expect(marked.map((item) => [item.id, item.activeTrail])).toEqual([['home', false], ['recipes', true]])
    expect(markTrail(prefixed, { path: '/es', prefix: 'es' })[0]!.active).toBe(true)
  })

  it('ignores a trailing slash, and never marks an external link', () => {
    const external = { ...link('out', 'https://example.com/recipes'), external: true }
    const marked = markTrail(buildTree([...links, external]), { path: '/recipes/' })
    expect(find(marked, 'recipes')!.active).toBe(true)
    expect(find(marked, 'out')!.activeTrail).toBe(false)
  })

  it('leaves the tree it was given unchanged, and clears an earlier trail', () => {
    const first = markTrail(tree, { path: '/recipes/x/mains' })
    expect(tree.some((item) => item.activeTrail)).toBe(false)
    expect(flags(markTrail(first, { path: '/articles' }))).toMatchObject({ articles: [true, true], recipes: [false, false], mains: [false, false] })
  })
})

describe('trailIds', () => {
  it('lists the trail from the top down', () => {
    expect(trailIds(markTrail(buildTree(links), { path: '/recipes/x/starters' }))).toEqual(['recipes', 'recipes-x', 'starters'])
  })

  it('is empty with no trail', () => {
    expect(trailIds(buildTree(links))).toEqual([])
    expect(trailIds(markTrail(buildTree(links), { path: '/nowhere' }))).toEqual([])
  })
})

// cspell:ignore Mostrar submenú (Spanish, in a toggle label example)
describe('toggleLabel()', () => {
  it('names the button from one label, or from the label of the menu\'s language', () => {
    expect(toggleLabel(undefined, 'Recipes')).toBe('Show Recipes submenu')
    expect(toggleLabel('Open %title', 'Recipes', 'es')).toBe('Open Recipes')
    expect(toggleLabel({ es: 'Mostrar el submenú %title' }, 'Recetas', 'es')).toBe('Mostrar el submenú Recetas')
    expect(toggleLabel({ es: 'Mostrar el submenú %title' }, 'Recipes', 'en')).toBe(DRUXT_MENU_TOGGLE_LABEL.replace('%title', 'Recipes'))
  })

  it.each(['Price $&', 'Earn $$', 'A $\' b'])('names the button for %s with the title as it is', (title) => {
    expect(toggleLabel(undefined, title)).toBe(`Show ${title} submenu`)
  })

  // A langcode is the site's own. One every object inherits a member for has a label only when the setting has one.
  it.each(INHERITED_KEYS)('names the button with the default label for the langcode %s, unless the setting has its own', (langcode) => {
    expect(toggleLabel({ es: 'Mostrar el submenú %title' }, 'Recipes', langcode)).toBe('Show Recipes submenu')
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    expect(toggleLabel(Object.fromEntries([[langcode, 'Own %title']]), 'Recipes', langcode)).toBe('Own Recipes')
  })
})

