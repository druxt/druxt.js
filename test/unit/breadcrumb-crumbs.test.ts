// cspell:ignore Inicio Recetas Sección seccion Portada (Spanish titles)
import { describe, expect, it } from 'vitest'
import { buildCrumbs, frontPageTitle, homeLabel, homePath, isFrontPath, normalPath, parentPaths, trailLevels } from '../../packages/breadcrumb/src/runtime/crumbs'
import type { DruxtCrumbRoute } from '../../packages/breadcrumb/src/runtime/crumbs'
import type { DruxtMenuLink } from '../../packages/menu/src/runtime/types'
import { INHERITED_KEYS } from '../inherited'

/** A route as the router store holds it: its label, resolving to its own path. */
const route = (path: string, label = path, extra: Partial<DruxtCrumbRoute> = {}): [string, DruxtCrumbRoute] =>
  [path, { label, isHomePath: false, resolvedPath: path, ...extra }]

describe('the crumb helpers', () => {
  it('normalizes a path, and finds the front page under the prefix', () => {
    expect(normalPath('/en/recipes/?page=2#top')).toBe('/en/recipes')
    expect(normalPath('/')).toBe('/')
    expect(normalPath(`/en/recipes${'?'.repeat(10)}\n`)).toBe('/en/recipes')
    expect(homePath()).toBe('/')
    expect(homePath('es')).toBe('/es')
    expect(isFrontPath('/es', 'es')).toBe(true)
    expect(isFrontPath('/', 'es')).toBe(true)
    expect(isFrontPath('/en', 'es')).toBe(false)
  })

  it('lists the paths above a path, from the top down, without the front page', () => {
    expect(parentPaths('/a/b/c/d')).toEqual(['/a', '/a/b', '/a/b/c'])
    expect(parentPaths('/es/recetas/pasta', 'es')).toEqual(['/es/recetas'])
    expect(parentPaths('/level-1')).toEqual([])
  })

  it('takes the home label from a string, or from a map by langcode, with Home for a langcode it does not name', () => {
    expect(homeLabel({ 'en-gb': 'Home page' }, 'en-gb', 'uk')).toBe('Home page')
    expect(homeLabel({ uk: 'Home page' }, 'en-gb', 'uk')).toBe('Home page')
    expect(homeLabel(undefined)).toBe('Home')
    expect(homeLabel('Start', 'es')).toBe('Start')
    expect(homeLabel({ es: 'Inicio' }, 'es')).toBe('Inicio')
    expect(homeLabel({ es: 'Inicio' }, 'en')).toBe('Home')
    expect(homeLabel({ es: 'Inicio' })).toBe('Home')
  })
})

// A langcode, a URL prefix and a path are a site's own. Any of them can be one every object inherits a member for,
// such as `constructor`.
describe.each(INHERITED_KEYS)('the crumbs, with the name %s', (name) => {
  it('take Home for that langcode or prefix, unless the setting has a label of its own for it', () => {
    expect(homeLabel({ es: 'Inicio' }, name)).toBe('Home')
    expect(homeLabel({ es: 'Inicio' }, 'en', name)).toBe('Home')
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    expect(homeLabel(Object.fromEntries([[name, 'Own']]), name)).toBe('Own')
    expect(homeLabel(Object.fromEntries([[name, 'Own']]), 'en', name)).toBe('Own')
    const routes = Object.fromEntries([route(`/${name}/level-1`, 'Level 1')])
    expect(buildCrumbs({ path: `/${name}/level-1`, routes, lang: name, homeLabel: { es: 'Inicio' } })).toEqual([{ text: 'Home', to: `/${name}` }, { text: 'Level 1', current: true }])
    expect(trailLevels([], { path: `/${name}/level-1`, siblings: () => [], lang: name, homeLabel: { es: 'Inicio' } }).map((level) => level.crumb)).toEqual([{ text: 'Home', to: `/${name}` }])
  })

  it('build no crumb for a path of that name which the routes do not hold', () => {
    expect(buildCrumbs({ path: name, routes: {} })).toEqual([{ text: 'Home', to: '/' }])
    expect(buildCrumbs({ path: name, routes: Object.fromEntries([route(name, 'Held')]) })).toEqual([{ text: 'Home', to: '/' }, { text: 'Held', current: true }])
  })
})

describe('buildCrumbs', () => {
  it('builds the home crumb, each labelled path above, and the current page without a link', () => {
    const routes = Object.fromEntries([route('/level-1'), route('/level-1/level-2')])
    expect(buildCrumbs({ path: '/level-1/level-2', routes })).toEqual([
      { text: 'Home', to: '/' },
      { text: '/level-1', to: '/level-1' },
      { text: '/level-1/level-2', current: true },
    ])
  })

  it('gives the front page the home crumb alone, as the current page, and nothing without home', () => {
    expect(buildCrumbs({ path: '/', routes: {} })).toEqual([{ text: 'Home', current: true }])
    expect(buildCrumbs({ path: '/es', routes: {}, lang: 'es', homeLabel: { es: 'Inicio' } })).toEqual([{ text: 'Inicio', current: true }])
    expect(buildCrumbs({ path: '/node', routes: Object.fromEntries([route('/node', 'Front', { isHomePath: true })]) })).toEqual([{ text: 'Home', current: true }])
    expect(buildCrumbs({ path: '/', routes: {}, home: false })).toEqual([])
  })

  it('skips a path above with no route, an error, or one that resolves to the page', () => {
    const routes = Object.fromEntries([
      route('/a'),
      ['/a/b', { error: { statusCode: 404 } }],
      route('/a/b/c', 'Alias', { resolvedPath: '/a/b/c/d' }),
      route('/a/b/c/d', 'Page'),
    ])
    expect(buildCrumbs({ path: '/a/b/c/d', routes })).toEqual([{ text: 'Home', to: '/' }, { text: '/a', to: '/a' }, { text: 'Page', current: true }])
  })

  it('links the home crumb to the prefixed front page, labelled for the language', () => {
    const routes = Object.fromEntries([route('/es/recetas', 'Recetas'), route('/es/recetas/pasta', 'Pasta')])
    expect(buildCrumbs({ path: '/es/recetas/pasta', routes, lang: 'es', homeLabel: { en: 'Home', es: 'Inicio' } })).toEqual([
      { text: 'Inicio', to: '/es' },
      { text: 'Recetas', to: '/es/recetas' },
      { text: 'Pasta', current: true },
    ])
  })

  it('leaves out the home crumb when home is false', () => {
    expect(buildCrumbs({ path: '/level-1', routes: Object.fromEntries([route('/level-1')]), home: false })).toEqual([{ text: '/level-1', current: true }])
  })
})

describe('trailLevels', () => {
  const link = (id: string, title: string, url: string, active = false): DruxtMenuLink =>
    ({ id, title, url, external: false, weight: 0, depth: 1, active, activeTrail: true, children: [] })
  const siblings = (id: string) => [link(`${id}-sibling`, 'Sibling', '/sibling'), link(id, id, `/${id}`)]

  it('gives each trail link a crumb and its siblings, after the home crumb, with the active link current', () => {
    const levels = trailLevels([link('en-home', 'Home', '/en'), link('recipes', 'Recipes', '/en/recipes'), link('pasta', 'Pasta', '/en/recipes/pasta', true)], { path: '/en/recipes/pasta', siblings, lang: 'en' })
    expect(levels.map((level) => level.crumb)).toEqual([
      { text: 'Home', to: '/en' },
      { text: 'Recipes', to: '/en/recipes' },
      { text: 'Pasta', current: true },
    ])
    expect(levels.map((level) => level.siblings.map((item) => item.id))).toEqual([[], ['recipes-sibling', 'recipes'], ['pasta-sibling', 'pasta']])
  })

  it('makes the last crumb alone the current page, though the trail marks more than one link active', () => {
    const levels = trailLevels([link('docs', 'Docs home', '/docs'), link('modules', 'Modules', '/docs/modules', true), link('druxt', 'Druxt modules', '/docs/modules', true)], { path: '/docs/modules', siblings })
    expect(levels.map((level) => level.crumb)).toEqual([
      { text: 'Home', to: '/' },
      { text: 'Docs home', to: '/docs' },
      { text: 'Modules', to: '/docs/modules' },
      { text: 'Druxt modules', current: true },
    ])
  })

  it('links every crumb when no link is active, and leaves a link to nowhere as text', () => {
    const levels = trailLevels([link('section', 'Section', ''), link('recipes', 'Recipes', '/recipes')], { path: '/recipes/unlisted', siblings, home: false })
    expect(levels.map((level) => level.crumb)).toEqual([{ text: 'Section' }, { text: 'Recipes', to: '/recipes' }])
  })

  it('titles the home crumb from the menu\'s link to the front page, at any level, else from homeLabel', () => {
    const tree = [{ ...link('section', 'Sección', '/es/seccion'), children: [link('home', 'Inicio', '/es')] }]
    expect(frontPageTitle(tree, 'es')).toBe('Inicio')
    expect(frontPageTitle([link('recipes', 'Recetas', '/es/recetas')], 'es')).toBeUndefined()
    const levels = trailLevels([link('recipes', 'Recetas', '/es/recetas', true)], { path: '/es/recetas', siblings, lang: 'es', homeTitle: 'Inicio' })
    expect(levels[0]!.crumb).toEqual({ text: 'Inicio', to: '/es' })
    // A homeLabel other than the default wins over the menu's title.
    const explicit = trailLevels([link('recipes', 'Recetas', '/es/recetas', true)], { path: '/es/recetas', siblings, lang: 'es', homeTitle: 'Inicio', homeLabel: { es: 'Portada' } })
    expect(explicit[0]!.crumb).toEqual({ text: 'Portada', to: '/es' })
    // An explicit Home is the site's, not the default.
    const home = trailLevels([link('recipes', 'Recetas', '/es/recetas', true)], { path: '/es/recetas', siblings, lang: 'es', homeTitle: 'Inicio', homeLabel: 'Home' })
    expect(home[0]!.crumb.text).toBe('Home')
    // A map with no label for the language is not the site's word for it: the menu's title, then the default.
    const other = trailLevels([link('recipes', 'Recetas', '/es/recetas', true)], { path: '/es/recetas', siblings, lang: 'es', homeTitle: 'Inicio', homeLabel: { en: 'Home' } })
    expect(other[0]!.crumb.text).toBe('Inicio')
    const neither = trailLevels([link('recipes', 'Recetas', '/es/recetas', true)], { path: '/es/recetas', siblings, lang: 'es', homeLabel: { en: 'Home' } })
    expect(neither[0]!.crumb.text).toBe('Home')
  })

  it('ends a trail with no active link with the page\'s own title, and adds none when a link is the page', () => {
    const outside = trailLevels([link('recipes', 'Recipes', '/en/recipes')], { path: '/en/recipes/borscht', siblings, lang: 'en', currentTitle: 'Borscht' })
    expect(outside.map((level) => level.crumb)).toEqual([{ text: 'Home', to: '/en' }, { text: 'Recipes', to: '/en/recipes' }, { text: 'Borscht', current: true }])
    const inside = trailLevels([link('recipes', 'Recipes', '/en/recipes', true)], { path: '/en/recipes', siblings, lang: 'en', currentTitle: 'Recipes page' })
    expect(inside.map((level) => level.crumb)).toEqual([{ text: 'Home', to: '/en' }, { text: 'Recipes', current: true }])
  })

  it('gives the front page the home crumb alone', () => {
    expect(trailLevels([link('home', 'Home', '/', true)], { path: '/', siblings }).map((level) => level.crumb)).toEqual([{ text: 'Home', current: true }])
  })
})
