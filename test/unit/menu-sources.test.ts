import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { JsonApiCollection } from '../../packages/client/src'
import { buildTree } from '../../packages/menu/src/runtime/tree/tree'
import { fromLinkset, fromMenuItems, fromMenuLinkContent, withPrefix } from '../../packages/menu/src/runtime/tree/sources'
import type { DruxtMenuLink } from '../../packages/menu/src/runtime/types'

// Recorded from the example Umami backend, with three menu link content items added under its main menu (Explore,
// Sign in and Reset password, three levels deep) and an external link (Drupal), and linkset turned on with
// `system.feature_flags:linkset_endpoint`. Backend origins are stripped from the documents' own links.
//   linkset: GET /<prefix>/system/menu/main/linkset
//   menu_items: GET /<prefix>/jsonapi/menu_items/main
//   menu_link_content: GET /<prefix>/jsonapi/menu_link_content/menu_link_content?filter[menu_name]=main
const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/menu', name), 'utf8')) as T

/** What a tree renders, without the ids, which differ by source. */
interface Shape { title: string, url: string, external: boolean, depth: number, children: Shape[] }
const shape = (tree: DruxtMenuLink[]): Shape[] =>
  tree.map(({ title, url, external, depth, children }) => ({ title, url, external, depth, children: shape(children) }))

const leaf = (title: string, url: string, depth = 1, children: Shape[] = []): Shape => ({ title, url, external: false, depth, children })

/** The menu link content items: the links an editor added. */
const added = (prefix: string): Shape[] => [
  leaf('Explore', `/${prefix}/node`, 1, [
    leaf('Sign in', `/${prefix}/user/login`, 2, [
      leaf('Reset password', `/${prefix}/user/password`, 3),
    ]),
  ]),
  { title: 'Drupal', url: 'https://www.drupal.org', external: true, depth: 1, children: [] },
]

/** The whole menu: Umami's own links, then the added ones. */
const main: Shape[] = [
  leaf('Home', '/en'),
  leaf('Articles', '/en/articles'),
  leaf('Recipes', '/en/recipes'),
  ...added('en'),
]

const linkset = (lang: string) => fixture<unknown>(`linkset.main.${lang}.json`)
const menuItems = (lang: string) => [fixture<JsonApiCollection>(`menu_items.main.${lang}.json`)]
const menuLinkContent = (lang: string) => [fixture<JsonApiCollection>(`menu_link_content.main.${lang}.json`)]

describe('fromLinkset', () => {
  it('reads every link of a linkset, with its hierarchy as the id, its parent and its position as the weight', () => {
    const links = fromLinkset(linkset('en'))
    expect(links.map(({ id, parent, weight }) => ({ id, parent, weight }))).toEqual([
      { id: '0', parent: undefined, weight: 0 },
      { id: '1', parent: undefined, weight: 1 },
      { id: '2', parent: undefined, weight: 2 },
      { id: '3', parent: undefined, weight: 3 },
      { id: '3.0', parent: '3', weight: 0 },
      { id: '3.0.0', parent: '3.0', weight: 0 },
      { id: '4', parent: undefined, weight: 4 },
    ])
    expect(links.every((link) => !link.entity && !link.active && !link.activeTrail && !link.children.length)).toBe(true)
  })

  it('builds Umami\'s main menu, three levels deep', () => {
    expect(shape(buildTree(fromLinkset(linkset('en'))))).toEqual(main)
  })

  it('reads the dotted drupal-menu-hierarchy of the contributed Decoupled Menus module', () => {
    const doc = { linkset: [{ anchor: '/system/menu/main/linkset', item: [
      { 'href': '/a', 'title': 'A', 'drupal-menu-hierarchy': ['.000'] },
      { 'href': '/b', 'title': 'B', 'drupal-menu-hierarchy': ['.000.001'] },
    ] }] }
    expect(fromLinkset(doc).map(({ id, parent, weight }) => ({ id, parent, weight }))).toEqual([
      { id: '000', parent: undefined, weight: 0 },
      { id: '000.001', parent: '000', weight: 1 },
    ])
  })

  it('keeps the language prefix Drupal gave, and an external link\'s href, marked external', () => {
    const tree = shape(buildTree(fromLinkset(linkset('es'), 'es')))
    expect(tree.map((link) => link.url)).toEqual(['/es', '/es/articles', '/es/recipes', '/es/node', 'https://www.drupal.org'])
    expect(tree.at(-1)!.external).toBe(true)
    expect(tree[0]!.title).toBe('Inicio')
  })

  it('reads nothing from a document that is not a linkset', () => {
    for (const doc of [undefined, null, 'linkset', {}, { linkset: [] }, { linkset: [{}] }, { linkset: [{ item: 'x' }] }]) {
      expect(fromLinkset(doc)).toEqual([])
    }
  })
})

describe('fromMenuItems', () => {
  it('builds the same tree as the linkset, with the resource kept', () => {
    const links = fromMenuItems(menuItems('en'))
    expect(shape(buildTree(links))).toEqual(main)
    expect(links[0]!.entity).toMatchObject({ type: 'menu_link_content--menu_link_content', id: 'standard.front_page' })
    expect(links.find((link) => link.title === 'Sign in')!.parent).toMatch(/^menu_link_content:/)
  })

  it('keeps the Spanish prefix, and the external link\'s href', () => {
    const tree = shape(buildTree(fromMenuItems(menuItems('es'), 'es')))
    expect(tree.map((link) => link.url)).toEqual(['/es', '/es/articles', '/es/recipes', '/es/node', 'https://www.drupal.org'])
    expect(tree.at(-1)!.external).toBe(true)
  })

  it('skips a disabled link, and reads every page of a collection', () => {
    const [collection] = menuItems('en')
    const [first, ...rest] = collection!.data
    const disabled = { ...first!, attributes: { ...first!.attributes, enabled: false } }
    const links = fromMenuItems([{ ...collection!, data: [disabled] }, { ...collection!, data: rest }])
    expect(links.map((link) => link.title)).toEqual(['Articles', 'Recipes', 'Explore', 'Sign in', 'Reset password', 'Drupal'])
  })
})

describe('fromMenuLinkContent', () => {
  it('builds the same tree as the other sources for the links an editor added, which are all it can read', () => {
    const links = fromMenuLinkContent(menuLinkContent('en'))
    expect(shape(buildTree(links))).toEqual(added('en'))
    // The plugin id, as the parent names it and as JSON:API Menu Items names the same link.
    const explore = links.find((link) => link.title === 'Explore')!
    expect(explore.id).toBe(`menu_link_content:${explore.entity!.id}`)
    expect(links.find((link) => link.title === 'Sign in')!.parent).toBe(explore.id)
    const items = fromMenuItems(menuItems('en'))
    expect(items.find((link) => link.title === 'Explore')!.id).toBe(explore.id)
  })

  it('keeps the Spanish prefix, and the external link\'s href', () => {
    expect(shape(buildTree(fromMenuLinkContent(menuLinkContent('es'), 'es')))).toEqual(added('es'))
  })

  // An older Drupal sends no resolvable URI, so the link's URI is turned into a path under the prefix.
  it('reads the link\'s URI when Drupal sends no resolvable one', () => {
    const [collection] = menuLinkContent('en')
    const bare = collection!.data.map((resource) => {
      const { resolvable_uri: _, ...link } = resource.attributes!.link as Record<string, unknown>
      return { ...resource, attributes: { ...resource.attributes, link } }
    })
    expect(shape(buildTree(fromMenuLinkContent([{ ...collection!, data: bare }], 'es')))).toEqual(added('es'))
    expect(shape(buildTree(fromMenuLinkContent([{ ...collection!, data: bare }])))).toEqual([
      leaf('Explore', '/node', 1, [leaf('Sign in', '/user/login', 2, [leaf('Reset password', '/user/password', 3)])]),
      { title: 'Drupal', url: 'https://www.drupal.org', external: true, depth: 1, children: [] },
    ])
  })

  // Drupal 11.4 resolves the URI itself. An empty answer is its answer, as for `<nolink>`: the link has no URL.
  it('takes an empty resolvable URI as Drupal\'s answer, whatever the link\'s own URI is', () => {
    const resource = { type: 'menu_link_content--menu_link_content', id: 'a', attributes: { title: 'A', link: { uri: 'internal:/foo', resolvable_uri: '' }, weight: 0 } }
    expect(fromMenuLinkContent([{ data: [resource] }], 'es')[0]!.url).toBe('')
  })

  it.each([
    ['internal:/node/1', '/es/node/1'],
    ['internal:/', '/es'],
    ['internal:/es/recipes', '/es/recipes'],
    ['internal:/recipes?page=1#top', '/es/recipes?page=1#top'],
    ['entity:node/1', '/es/node/1'],
    ['base:recipes', '/es/recipes'],
    // Drupal serves its files, under no language prefix.
    ['base:sites/default/files/guide.pdf', '/sites/default/files/guide.pdf'],
    ['internal:/system/files/private.pdf', '/system/files/private.pdf'],
    ['route:<front>', '/es'],
    ['route:<nolink>', ''],
    ['https://example.com/a', 'https://example.com/a'],
    ['mailto:info@example.com', 'mailto:info@example.com'],
  ])('turns the URI %s into %s under the es prefix', (uri, url) => {
    const resource = { type: 'menu_link_content--menu_link_content', id: 'a', attributes: { title: 'A', link: { uri }, weight: 0 } }
    expect(fromMenuLinkContent([{ data: [resource] }], 'es')[0]!.url).toBe(url)
  })
})

// 1.x added these to each resource it read, and a 1.x wrapper reads them from `item.entity`.
describe('the resource a JSON:API source keeps as a link\'s entity', () => {
  it('has the link field and the null parent 1.x gave a JSON:API Menu Items resource', () => {
    const links = fromMenuItems(menuItems('es'), 'es')
    expect(links[0]!.entity!.attributes).toMatchObject({ title: 'Inicio', url: '/es', link: { uri: 'internal:/es' }, parent: null })
    const child = links.find((link) => link.title === 'Sign in')!
    expect(child.entity!.attributes).toMatchObject({ url: '/es/user/login', link: { uri: 'internal:/es/user/login' }, parent: child.parent })
  })

  it('has the URL 1.x gave a menu link content resource, as Drupal resolved it', () => {
    const links = fromMenuLinkContent(menuLinkContent('es'), 'es')
    expect(links.map((link) => link.entity!.attributes!.url)).toEqual(['/es/node', '/es/user/login', '/es/user/password', 'https://www.drupal.org'])
    // The link field stays as Drupal sent it.
    expect(links[0]!.entity!.attributes!.link).toMatchObject({ uri: 'internal:/node', resolvable_uri: '/es/node' })
  })

  it('is not there for a link read from a linkset, which has no resource', () => {
    expect(fromLinkset(linkset('es'), 'es').some((link) => 'entity' in link)).toBe(false)
  })
})

// A page that failed to read is false, and a page of a resource Drupal lacks has no data.
describe('a collection with a page that has no data', () => {
  it.each([
    ['JSON:API Menu Items', fromMenuItems, ['home', 'about']],
    ['menu link content', fromMenuLinkContent, ['menu_link_content:home', 'menu_link_content:about']],
  ])('reads the links of the pages that have them, from %s', (_source, parse, ids) => {
    const first = { type: 'menu_link_content--menu_link_content', id: 'home', attributes: { title: 'Home', url: '/es' } }
    const last = { type: 'menu_link_content--menu_link_content', id: 'about', attributes: { title: 'About', url: '/es/about', parent: 'home' } }
    const pages = [{ data: [first] }, false, {}, { data: [last] }] as unknown as JsonApiCollection[]
    expect(parse(pages, 'es').map((link) => link.id)).toEqual(ids)
  })
})

// 1.x left a fragment or a query alone on the current page, and compared a path's first segment decoded.
describe('withPrefix', () => {
  it('leaves a fragment or a query alone, on the current page', () => {
    expect(withPrefix('#details', 'es')).toBe('#details')
    expect(withPrefix('?tab=2', 'es')).toBe('?tab=2')
  })

  it('leaves a path under the prefix as it is, however a URL writes the prefix', () => {
    expect(withPrefix('/spanish/recetas', 'spanish')).toBe('/spanish/recetas')
    expect(withPrefix('/fran%C3%A7ais/recetas', 'français')).toBe('/fran%C3%A7ais/recetas')
    expect(withPrefix('/spanish-food', 'spanish')).toBe('/spanish/spanish-food')
    expect(withPrefix('/', 'spanish')).toBe('/spanish')
  })
})
