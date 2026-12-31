// cspell:ignore principaux Crème brûlée Tarte Tatin BRULEE princ tatin strasse Straße straße Hauptstraße STRASSE cœur coeur (French and German menu titles, for the accent-insensitive search)
import { describe, expect, it } from 'vitest'
import { buildTree } from '../../packages/menu/src/runtime/tree/tree'
import { markTrail } from '../../packages/menu/src/runtime/tree/trail'
import { findLinks, flatten, siblingsOf, trailLinks } from '../../packages/menu/src/runtime/tree/search'
import type { DruxtMenuLink } from '../../packages/menu/src/runtime/types'

/** A link as a parser gives it: flat, with no children and no trail. */
const link = (id: string, title: string, url: string, parent?: string, weight = 0): DruxtMenuLink =>
  ({ id, parent, title, url, external: false, weight, depth: 1, active: false, activeTrail: false, children: [] })

const tree = buildTree([
  link('home', 'Home', '/', undefined, 0),
  link('recipes', 'Recetas', '/recipes', undefined, 2),
  link('articles', 'Articles', '/articles', undefined, 1),
  link('mains', 'Plats principaux', '/recipes/mains', 'recipes', 0),
  link('desserts', 'Crème brûlée', '/recipes/desserts', 'recipes', 1),
  link('tarts', 'Tarte Tatin', '/recipes/desserts/tarts', 'desserts'),
])

describe('flatten()', () => {
  it('lists every link in the tree\'s order, with its title, URL, depth and the titles above it', () => {
    expect(flatten(tree)).toEqual([
      { id: 'home', title: 'Home', url: '/', external: false, depth: 1, ancestors: [] },
      { id: 'articles', title: 'Articles', url: '/articles', external: false, depth: 1, ancestors: [] },
      { id: 'recipes', title: 'Recetas', url: '/recipes', external: false, depth: 1, ancestors: [] },
      { id: 'mains', title: 'Plats principaux', url: '/recipes/mains', external: false, depth: 2, ancestors: ['Recetas'] },
      { id: 'desserts', title: 'Crème brûlée', url: '/recipes/desserts', external: false, depth: 2, ancestors: ['Recetas'] },
      { id: 'tarts', title: 'Tarte Tatin', url: '/recipes/desserts/tarts', external: false, depth: 3, ancestors: ['Recetas', 'Crème brûlée'] },
    ])
  })
})

describe('findLinks()', () => {
  const index = flatten(tree)
  const found = (term: string, langcode?: string) => findLinks(index, term, langcode).map((entry) => entry.id)

  it('finds by title, ignoring case and accents', () => {
    expect(found('creme BRULEE', 'fr')).toEqual(['desserts', 'tarts'])
    expect(found('ARTICLES')).toEqual(['articles'])
    expect(found('princ', 'fr')).toEqual(['mains'])
  })

  it('matches a term and a title composed differently, as NFC', () => {
    // An e followed by a combining grave accent, as some keyboards type it.
    expect(found('Cre\u0300me', 'fr')).toEqual(['desserts', 'tarts'])
    const decomposed = flatten(buildTree([link('x', 'Cre\u0300me', '/x')]))
    expect(findLinks(decomposed, 'Crème', 'fr').map((entry) => entry.id)).toEqual(['x'])
  })

  // `ß` equals `ss`, and `œ` equals `oe`, when the accents are ignored.
  it.each([
    ['Straße', 'strasse', 'de'],
    ['Strasse', 'straße', 'de'],
    ['Hauptstraße 5', 'STRASSE 5', 'de'],
    ['Mon cœur', 'coeur', 'fr'],
  ])('finds %s by %s, a match of another length', (title, term, langcode) => {
    const one = flatten(buildTree([link('x', title, '/x')]))
    expect(findLinks(one, term, langcode)).toHaveLength(1)
    expect(findLinks(one, `${term}x`, langcode)).toHaveLength(0)
  })

  it('finds a link by the title of a link above it', () => {
    expect(found('recetas', 'es')).toEqual(['recipes', 'mains', 'desserts', 'tarts'])
  })

  it('finds nothing for a blank term or no match, and copes with a langcode the runtime does not know', () => {
    expect(found('  ')).toEqual([])
    expect(found('pizza')).toEqual([])
    expect(found('tatin', 'not a language')).toEqual(['tarts'])
  })
})

describe('trailLinks() and siblingsOf()', () => {
  const marked = markTrail(tree, { path: '/recipes/desserts/tarts' })

  it('gives the trail as links, from the top down to the active link', () => {
    expect(trailLinks(marked).map((item) => item.title)).toEqual(['Recetas', 'Crème brûlée', 'Tarte Tatin'])
    expect(trailLinks(markTrail(tree, { path: '/nowhere' }))).toEqual([])
  })

  it('gives the links at a link\'s level, itself included, in order', () => {
    expect(siblingsOf(marked, 'recipes').map((item) => item.id)).toEqual(['home', 'articles', 'recipes'])
    expect(siblingsOf(marked, 'desserts').map((item) => item.id)).toEqual(['mains', 'desserts'])
    expect(siblingsOf(marked, 'tarts').map((item) => item.id)).toEqual(['tarts'])
    expect(siblingsOf(marked, 'missing')).toEqual([])
  })
})
