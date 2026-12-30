// cspell:ignore años (Spanish, in a path pattern)
import { describe, expect, it } from 'vitest'
import { isVisible, pagePath } from '../../packages/blocks/src/runtime/visibility/visibility'
import { pluginParts } from '../../packages/blocks/src/runtime/visibility/plugin'
import type { DruxtBlockPlacement, DruxtBlockVisibilityContext } from '../../packages/blocks/src/runtime/types'
import { INHERITED_KEYS } from '../inherited'

/** A placement with the visibility conditions given. */
const block = (visibility: Record<string, Record<string, unknown>> | unknown[] = []): DruxtBlockPlacement => ({
  type: 'block--block',
  id: 'b1',
  attributes: { drupal_internal__id: 'b1', plugin: 'system_powered_by_block', region: 'footer', theme: 'umami', weight: 0, status: true, settings: { id: 'system_powered_by_block', label: 'Powered by', label_display: '0' }, visibility, dependencies: {} },
})

const requestPath = (pages: string, negate = false) => block({ request_path: { id: 'request_path', negate, context_mapping: [], pages } })
const page = (context: Partial<DruxtBlockVisibilityContext>): DruxtBlockVisibilityContext => ({ path: '/', front: false, ...context })

describe('isVisible()', () => {
  it('shows a block with no conditions, whether Drupal sends an empty list or an empty object', () => {
    expect(isVisible(block([]), page({}), 'hide')).toEqual({ visible: true })
    expect(isVisible(block({}), page({}), 'hide')).toEqual({ visible: true })
  })

  it.each([
    ['<front> on the front page', requestPath('<front>'), page({ path: '/', front: true }), true],
    ['<front> on the Spanish front page, its prefix stripped', requestPath('<front>'), page({ path: pagePath('/es', 'es'), front: true, lang: 'es' }), true],
    ['<front> on another page', requestPath('<front>'), page({ path: '/recipes' }), false],
    ['<front> negated on the front page', requestPath('<front>', true), page({ path: '/', front: true }), false],
    ['<front> negated on another page', requestPath('<front>', true), page({ path: '/recipes' }), true],
    ['/recipes/* on a recipe', requestPath('/recipes/*'), page({ path: '/recipes/borscht' }), true],
    ['/recipes/* on the recipes page', requestPath('/recipes/*'), page({ path: '/recipes' }), false],
    ['/recipes/* negated on a recipe', requestPath('/recipes/*', true), page({ path: '/recipes/borscht' }), false],
    ['/recipes/* negated on an article', requestPath('/recipes/*', true), page({ path: '/articles/give-it-a-go' }), true],
    ['/recipes on a Spanish page, its prefix stripped', requestPath('/recipes\r\n'), page({ path: pagePath('/es/recipes', 'es') }), true],
    ['/node/1 through the system path of an aliased page', requestPath('/node/1'), page({ path: '/recipes/borscht', systemPath: '/node/1' }), true],
    ['/node/1 on another node', requestPath('/node/1'), page({ path: '/recipes/pasta', systemPath: '/node/2' }), false],
    ['a pattern in another case, as Drupal lowers both', requestPath('/Recipes'), page({ path: '/recipes' }), true],
    ['one of several lines', requestPath('/articles\n/recipes\r\n<front>'), page({ path: '/recipes' }), true],
    ['a pattern with ñ against an encoded path', requestPath('/es-años/*'), page({ path: pagePath('/es/es-a%C3%B1os/2026', 'es') }), true],
  ])('request_path: %s', (_name, placement, context, visible) => {
    expect(isVisible(placement, context, 'hide').visible).toBe(visible)
  })

  // 1.x's own rows for the Pages setting, on a Spanish page whose home is `/en/node`. Each runs with negate off and
  // on: hiding a block on the listed pages is showing it everywhere else.
  it.each([
    ['matches a listed path', '/recipes', '/recipes', true],
    ['matches <front> on the home page', '<front>', '/en/node', true],
    ['matches one of several pages on Windows line endings', '<front>\r\n/recipes', '/recipes', true],
    ['matches none of several other pages', '<front>\n/recipes', '/about', false],
    ['matches regardless of case', '/RECIPES', '/recipes', true],
    ['matches a percent-encoded alias', '/recetas/café', '/es/recetas/caf%C3%A9', true],
    ['matches a percent-encoded capital regardless of case', '/café', '/caf%C3%89', true],
    ['keeps a path that is not valid percent-encoding', '/100%', '/100%', true],
    ['decodes the alias once', '/a%20b', '/a%2520b', true],
    ['matches anything below a wildcard', '/recipes/*', '/Recipes/soup/tomato', true],
    ['matches a wildcard from the start of the path only', '/recipes/*', '/other/recipes/soup', false],
    ['matches the text after a wildcard at the end of the path only', '/recipes/*/edit', '/recipes/soup/edit/more', false],
    ['matches dots and pluses as themselves', '/v1.0/c++/*', '/v1.0/c++/guide', true],
    ['does not read a dot as any character', '/v1.0/*', '/v1x0/guide', false],
    ['matches two wildcards', '/recipes/*/tags/*', '/recipes/soup/tags/red', true],
    ['matches two wildcards only with the text between them', '/recipes/*/tags/*', '/recipes/soup', false],
    // Drupal writes a plus, an ampersand and a comma encoded in the URLs it generates, a menu link's among them.
    ['matches a plus that the URL has encoded', '/c++/*', '/c%2B%2B/guide', true],
    ['matches an ampersand that the URL has encoded', '/r&d', '/r%26d', true],
    ['matches a comma that the URL has encoded', '/a,b', '/es/a%2Cb', true],
  ])('the Pages setting %s', (_name, pages, resolvedPath, matches) => {
    const context = page({ path: pagePath(resolvedPath, 'es'), front: resolvedPath === '/en/node', lang: 'es' })
    expect(isVisible(requestPath(pages), context, 'hide').visible).toBe(matches)
    expect(isVisible(requestPath(pages, true), context, 'hide').visible).toBe(!matches)
  })

  it.each([
    ['takes no text twice for two parts', '/a*a', '/a', false],
    ['matches an empty text between two parts', '/a*a', '/aa', true],
    ['finds the end after the parts between, however often they repeat', '/*/tags/*/tags', '/x/tags/tags/y/tags', true],
    ['matches several wildcards in a row', '/recipes/**', '/recipes/soup', true],
    ['matches a wildcard alone', '*', '/recipes', true],
  ])('the Pages setting %s', (_name, pages, path, matches) => {
    expect(isVisible(requestPath(pages), page({ path }), 'hide').visible).toBe(matches)
  })

  // As 1.x did, the literal parts are looked for in order. The time a pattern takes then follows the path's length.
  it('checks a pattern with several wildcards against a long path it does not match at once', () => {
    const start = performance.now()
    expect(isVisible(requestPath('/*a*a*a*a*b'), page({ path: `/${'a'.repeat(160)}` }), 'hide').visible).toBe(false)
    expect(performance.now() - start).toBeLessThan(500)
  })

  // Drupal's own rule: a condition that lists no pages passes, and its negation fails. 1.x had it the other way.
  it('shows a block whose Pages setting lists no page, and hides it when the setting is negated, as Drupal does', () => {
    for (const pages of ['', ' \n ']) {
      expect(isVisible(requestPath(pages), page({ path: '/recipes' }), 'hide')).toEqual({ visible: true })
      expect(isVisible(requestPath(pages, true), page({ path: '/recipes' }), 'hide')).toEqual({ visible: false, failed: ['request_path'] })
    }
  })

  it('matches the language condition against the page\'s langcode', () => {
    const spanish = block({ language: { id: 'language', negate: false, context_mapping: { language: '@language.current_language_context:language_interface' }, langcodes: { es: 'es' } } })
    expect(isVisible(spanish, page({ lang: 'es' }), 'hide')).toEqual({ visible: true })
    expect(isVisible(spanish, page({ lang: 'en' }), 'hide')).toEqual({ visible: false, failed: ['language'] })
    expect(isVisible(spanish, page({}), 'hide').visible).toBe(false)
  })

  // A check with missing context fails, whatever `negate` says.
  it('hides a block limited by language, negated too, on a page whose language is not known', () => {
    const language = (langcodes: Record<string, string>, negate: boolean) => block({ language: { id: 'language', negate, langcodes } })
    expect(isVisible(language({ es: 'es' }, true), page({ lang: 'en' }), 'hide')).toEqual({ visible: true })
    expect(isVisible(language({ es: 'es' }, true), page({}), 'hide')).toEqual({ visible: false, failed: ['language'] })
    // A condition that selects no language passes on every page.
    expect(isVisible(language({}, false), page({}), 'hide')).toEqual({ visible: true })
  })

  it('matches entity_bundle and the legacy node_type against the route\'s entity', () => {
    const articles = block({ 'entity_bundle:node': { id: 'entity_bundle:node', negate: false, context_mapping: { node: '@node.node_route_context:node' }, bundles: { article: 'article' } } })
    expect(isVisible(articles, page({ entity: { type: 'node', bundle: 'article' } }), 'hide')).toEqual({ visible: true })
    expect(isVisible(articles, page({ entity: { type: 'node', bundle: 'recipe' } }), 'hide').visible).toBe(false)
    // No node on the page: Drupal has no context to check, and denies the block.
    expect(isVisible(articles, page({ entity: { type: 'taxonomy_term', bundle: 'tags' } }), 'hide').visible).toBe(false)
    expect(isVisible(articles, page({}), 'hide').visible).toBe(false)
    const legacy = block({ node_type: { id: 'node_type', negate: false, bundles: { article: 'article' } } })
    expect(isVisible(legacy, page({ entity: { type: 'node', bundle: 'article' } }), 'hide').visible).toBe(true)
    expect(isVisible(legacy, page({ entity: { type: 'node', bundle: 'recipe' } }), 'hide').visible).toBe(false)
  })

  it('needs every condition, as Drupal does', () => {
    const both = block({
      request_path: { id: 'request_path', negate: false, pages: '/recipes/*' },
      language: { id: 'language', negate: false, langcodes: { es: 'es' } },
    })
    expect(isVisible(both, page({ path: '/recipes/borscht', lang: 'es' }), 'hide')).toEqual({ visible: true })
    expect(isVisible(both, page({ path: '/recipes/borscht', lang: 'en' }), 'hide')).toEqual({ visible: false, failed: ['language'] })
  })

  it('hides a block with a condition it cannot check, and names it, unless unknown is show', () => {
    const roles = block({ user_role: { id: 'user_role', negate: false, context_mapping: { user: '@user.current_user_context:current_user' }, roles: { editor: 'editor' } } })
    expect(isVisible(roles, page({}), 'hide')).toEqual({ visible: false, unchecked: ['user_role'] })
    expect(isVisible(roles, page({}), 'show')).toEqual({ visible: true, unchecked: ['user_role'] })
  })

  it('names every condition it cannot check, and still hides for a checked one that fails under show', () => {
    const mixed = block({
      request_path: { id: 'request_path', negate: false, pages: '<front>' },
      current_theme: { id: 'current_theme', negate: false, theme: 'umami' },
      response_status: { id: 'response_status', negate: false, status_codes: { 404: 404 } },
    })
    expect(isVisible(mixed, page({ path: '/', front: true }), 'hide')).toEqual({ visible: false, unchecked: ['current_theme', 'response_status'] })
    expect(isVisible(mixed, page({ path: '/recipes' }), 'show')).toEqual({ visible: false, unchecked: ['current_theme', 'response_status'], failed: ['request_path'] })
  })
})

describe('pagePath()', () => {
  it('strips the language prefix, leaving the root for the prefix alone', () => {
    expect(pagePath('/es', 'es')).toBe('/')
    expect(pagePath('/es/', 'es')).toBe('/')
    expect(pagePath('/es/recetas/borscht', 'es')).toBe('/recetas/borscht')
    expect(pagePath('/espresso', 'es')).toBe('/espresso')
    expect(pagePath('/recipes', undefined)).toBe('/recipes')
    expect(pagePath('/recipes/', undefined)).toBe('/recipes')
    expect(pagePath('/es/a%C3%B1os', 'es')).toBe('/años')
    expect(pagePath('/es/%E0%A4%A', 'es')).toBe('/%E0%A4%A')
  })

  // 0.26.0 (#1118): a prefix is the URL's own first segment, which is not always the langcode and not always ASCII.
  // The region reads it from the route's path, where it is encoded.
  it('strips a prefix that is not ASCII, given encoded as the route has it or decoded', () => {
    expect(pagePath('/fran%C3%A7ais/article', 'fran%C3%A7ais')).toBe('/article')
    expect(pagePath('/fran%C3%A7ais/article', 'français')).toBe('/article')
    expect(pagePath('/fran%C3%A7ais', 'fran%C3%A7ais')).toBe('/')
    expect(pagePath('/spanish/recetas', 'spanish')).toBe('/recetas')
    // The prefix comes off when the rest of the path has a malformed escape too, and the rest is left as it is.
    expect(pagePath('/fran%C3%A7ais/%E0%A4%A', 'français')).toBe('/%E0%A4%A')
    expect(pagePath('/fran%C3%A7ais/%E0%A4%A', 'fran%C3%A7ais')).toBe('/%E0%A4%A')
    // A prefix with a malformed escape is compared as it is.
    expect(pagePath('/%E0%A4%A/recipes', '%E0%A4%A')).toBe('/recipes')
  })
})

describe('pluginParts()', () => {
  it('splits a derivative plugin at its first colon', () => {
    expect(pluginParts('system_menu_block:main')).toEqual({ plugin: 'system_menu_block', pluginId: 'main' })
    expect(pluginParts('block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf')).toEqual({ plugin: 'block_content', pluginId: '9aadf4a1-ded6-4017-a10d-a5e043396edf' })
    expect(pluginParts('views_block:promoted_items-block_1')).toEqual({ plugin: 'views_block', pluginId: 'promoted_items-block_1' })
    expect(pluginParts('a:b:c')).toEqual({ plugin: 'a', pluginId: 'b:c' })
    expect(pluginParts('system_branding_block')).toEqual({ plugin: 'system_branding_block' })
    expect(pluginParts('')).toEqual({ plugin: '' })
  })
})

// A condition's id is Drupal's own name. It can be one every object inherits a member for, such as `constructor`.
describe.each(INHERITED_KEYS)('isVisible(), with a condition named %s', (name) => {
  it('takes it as a condition the frontend cannot check, by its id or by its key', () => {
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    for (const conditional of [block(Object.fromEntries([['custom', { id: name, negate: false }]])), block(Object.fromEntries([[name, { negate: false }]]))]) {
      const key = Object.keys(conditional.attributes.visibility as object)[0]
      expect(isVisible(conditional, page({}), 'hide')).toEqual({ visible: false, unchecked: [key] })
      expect(isVisible(conditional, page({}), 'show')).toEqual({ visible: true, unchecked: [key] })
    }
  })
})

