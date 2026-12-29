import { describe, expect, it } from 'vitest'
import { viewPageChange, viewPageQuery, viewPageState, viewRouteGuess, viewRouteQuery, viewRouteState } from '../../packages/views/src/runtime/page-state'
import { INHERITED_KEYS } from '../inherited'
import { viewPageRoutes } from '../../packages/views/src/utils/pages'

const recipes = { viewId: 'recipes', displayId: 'page_1', arguments: ['tag', 'year'] }

describe('viewPageState()', () => {
  it('reads the arguments from the path, in the order the page names them', () => {
    expect(viewPageState(recipes, { tag: 'pasta', year: '2026' }, {}).arguments).toEqual(['pasta', '2026'])
  })

  it('ends the arguments at the first one the path left out, because a view takes them by position', () => {
    expect(viewPageState(recipes, { tag: '', year: '2026' }, {}).arguments).toEqual([])
    expect(viewPageState(recipes, { tag: 'pasta' }, {}).arguments).toEqual(['pasta'])
  })

  it.each(INHERITED_KEYS)('reads a parameter and a filter named %s from the URL alone, not from what every object inherits', (name) => {
    expect(viewPageState({ viewId: 'recipes', arguments: [name] }, {}, {}).arguments).toEqual([])
    expect(viewPageState({ viewId: 'recipes', arguments: [name] }, Object.fromEntries([[name, 'pasta']]), {}).arguments).toEqual(['pasta'])
    // A map can keep no value under `__proto__`, so that filter is left out.
    const { filters } = viewPageState({ viewId: 'recipes' }, {}, { [`${name}[min]`]: '5' })
    expect(Object.entries(filters)).toEqual(name === '__proto__' ? [] : [[name, { min: '5' }]])
  })

  it('reads the filters, the sort and the page from the query, under Drupal\'s names', () => {
    expect(viewPageState(recipes, {}, { title: 'soup', sort_by: 'created', page: '2' })).toEqual({
      arguments: [],
      filters: { title: 'soup' },
      sort: 'created',
      page: 2,
    })
  })

  it('takes the first of a repeated name, and the first page for a page that is not a number', () => {
    expect(viewPageState(recipes, {}, { title: ['soup', 'stew'], page: 'next' })).toMatchObject({ filters: { title: 'soup' }, page: 0 })
    expect(viewPageState(recipes, {}, { page: '-3' }).page).toBe(0)
  })

  it('reads no query for a page with query off', () => {
    expect(viewPageState({ viewId: 'recipes', query: false }, {}, { title: 'soup', page: '2' })).toEqual({ arguments: [], filters: {}, sort: undefined, page: 0 })
  })
})

describe('viewPageQuery()', () => {
  it('leaves out an empty filter, no sort and the first page', () => {
    expect(viewPageQuery({ filters: { title: '' }, sort: undefined, page: 0 })).toEqual({})
  })

  it('writes what viewPageState() reads back', () => {
    const query = viewPageQuery({ filters: { title: 'soup' }, sort: 'created', page: 2 })
    expect(query).toEqual({ title: 'soup', sort_by: 'created', page: '2' })
    expect(viewPageState(recipes, {}, query)).toMatchObject({ filters: { title: 'soup' }, sort: 'created', page: 2 })
  })

  it('never writes a filter over the sort or the page', () => {
    expect(viewPageQuery({ filters: { page: '9', sort_by: 'x', title: 'soup' }, sort: undefined, page: 0 })).toEqual({ title: 'soup' })
  })
})

// 1.x wrote a view's change over the query the URL had, and left what was not the view's own.
describe('viewPageChange()', () => {
  const change = (query: Parameters<typeof viewPageState>[2], next: Partial<ReturnType<typeof viewPageState>>) =>
    viewPageChange(query, { ...viewPageState(recipes, {}, query), ...next })

  it('keeps a flag, an empty value and a repeated key that are nobody\'s when it writes a page', () => {
    const query = { preview: null, empty: '', campaign: ['a', 'b'], utm_source: 'mail' }
    expect(change(query, { page: 1 })).toEqual({ ...query, page: '1' })
  })

  it('writes a changed filter in place of every key it had, and keeps an unchanged one as the URL spells it', () => {
    const query = { 'title': ['soup', 'stew'], 'price[min]': '5', 'price[max]': '20', 'tags[]': ['12', '15'], 'preview': null }
    expect(change(query, { filters: { title: 'pasta', price: { min: '6' }, tags: ['12', '15'] } })).toEqual({ 'title': 'pasta', 'price[min]': '6', 'tags[]': ['12', '15'], 'preview': null })
  })

  it('drops a filter the state no longer has, and gives a flag the value the state has for it', () => {
    expect(change({ title: 'soup', preview: null, category: '' }, { filters: { category: 'pasta' } })).toEqual({ preview: null, category: 'pasta' })
  })

  it('takes the sort and the page from the state alone', () => {
    expect(change({ sort_by: 'created', page: ['2', '3'], title: 'soup' }, { sort: undefined, page: 0 })).toEqual({ title: 'soup' })
  })
})

// What a view placed on a page keeps in the URL, as 0.26.0 kept it (#1043): its own filters under `filter[<id>]`,
// its sort under `sort`, and its page in its pager's place in `page`.
describe('viewRouteState()', () => {
  const keys = { filters: ['difficulty', 'title'], sorts: ['created', 'title'], pagerId: 0, paged: true }

  it('reads the view\'s own filters, and leaves another view\'s and the page\'s other keys', () => {
    const state = viewRouteState({ 'filter[difficulty]': 'easy', 'filter[type]': 'recipe', 'utm_source': 'mail', 'difficulty': 'hard' }, keys)
    expect(state.filters).toEqual({ difficulty: 'easy' })
  })

  it('reads a sort the display exposes, and no other', () => {
    expect(viewRouteState({ sort: 'created' }, keys).sort).toBe('created')
    expect(viewRouteState({ sort: 'nid' }, keys).sort).toBeUndefined()
    expect(viewRouteState({}, keys).sort).toBeUndefined()
  })

  it('reads its page from its pager\'s place in page', () => {
    expect(viewRouteState({ page: '3' }, keys).page).toBe(3)
    expect(viewRouteState({ page: '0,2' }, { ...keys, pagerId: 1 }).page).toBe(2)
    expect(viewRouteState({ page: '0,2' }, keys).page).toBe(0)
    expect(viewRouteState({ page: '4' }, { ...keys, pagerId: 1 }).page).toBe(0)
    expect(viewRouteState({ page: 'two' }, keys).page).toBe(0)
    expect(viewRouteState({ page: '3' }, { ...keys, paged: false }).page).toBe(0)
  })

  it('says which of its filters the URL holds, an empty one included, which clears it', () => {
    const state = viewRouteState({ 'filter[difficulty]': '', 'filter[type]': 'recipe' }, keys)
    expect(state.filters).toEqual({})
    expect(state.held).toEqual(['difficulty'])
  })

  it('takes the first of a repeated key', () => {
    expect(viewRouteState({ 'filter[difficulty]': ['easy', 'hard'], 'sort': ['title', 'created'] }, keys)).toMatchObject({ filters: { difficulty: 'easy' }, sort: 'title' })
  })
})

describe('viewRouteGuess()', () => {
  it('reads every filter, the sort and the first pager\'s page, before the view\'s configuration is known', () => {
    expect(viewRouteGuess({ 'filter[difficulty]': 'easy', 'filter[type]': 'recipe', 'filter[empty]': '', 'sort': 'created', 'page': '2,5', 'utm_source': 'mail' }))
      .toEqual({ filters: { difficulty: 'easy', type: 'recipe' }, sort: 'created', page: 2 })
    expect(viewRouteGuess({})).toEqual({ filters: {}, sort: undefined, page: 0 })
  })
})

describe('a query with a key nested thousands of levels deep, or with thousands of keys', () => {
  const recipesKeys = { filters: ['tags'], sorts: [], pagerId: 0, paged: false }
  const levels = (count: number) => '[a]'.repeat(count)

  // 1.x read five levels, with the default of the library that parsed its URLs.
  it('leaves out a filter nested deeper than five levels, and reads the rest of the query', () => {
    const page = { [`tags${levels(5_000)}`]: 'x', 'title': 'soup' }
    expect(viewPageState(recipes, {}, page).filters).toEqual({ title: 'soup' })
    const placed = { [`filter[tags]${levels(5_000)}`]: 'x', 'filter[title]': 'soup' }
    expect(viewRouteGuess(placed).filters).toEqual({ title: 'soup' })
    expect(viewRouteState(placed, recipesKeys).filters).toEqual({})
  })

  it('reads a filter nested five levels deep', () => {
    const value = { a: { a: { a: { a: { a: 'x' } } } } }
    expect(viewPageState(recipes, {}, { [`tags${levels(5)}`]: 'x' }).filters).toEqual({ tags: value })
    expect(viewRouteState({ [`filter[tags]${levels(5)}`]: 'x' }, recipesKeys).filters).toEqual({ tags: value })
  })

  /** A query that counts how often its keys are listed. */
  const counted = (query: Record<string, string>) => {
    const seen = { times: 0 }
    return { seen, query: new Proxy(query, { ownKeys: (target) => {
      seen.times++
      return Reflect.ownKeys(target)
    } }) }
  }

  it('goes through the query once, however many parts and filters it has', () => {
    const page: Record<string, string> = {}
    const placed: Record<string, string> = {}
    for (let index = 0; index < 50; index += 1) {
      page[`tags[${index}]`] = String(index)
      page[`other${index}[min]`] = '1'
      placed[`filter[tags][${index}]`] = String(index)
      placed[`filter[other${index}][min]`] = '1'
    }
    const read = counted(page)
    const { filters } = viewPageState(recipes, {}, read.query)
    expect(filters.tags).toHaveLength(50)
    expect(Object.keys(filters)).toHaveLength(51)
    expect(read.seen.times).toBe(1)
    const guess = counted(placed)
    expect(viewRouteGuess(guess.query).filters).toEqual(filters)
    expect(guess.seen.times).toBe(1)
  })
})

describe('viewRouteQuery()', () => {
  const keys = { filters: ['difficulty'], sorts: ['created'], pagerId: 0, paged: true }

  it('writes the view\'s keys, and keeps the rest of the query as it is', () => {
    expect(viewRouteQuery({ 'utm_source': 'mail', 'filter[type]': 'recipe' }, keys, { filters: { difficulty: 'easy' }, sort: 'created', page: 2 }))
      .toEqual({ 'utm_source': 'mail', 'filter[type]': 'recipe', 'filter[difficulty]': 'easy', 'sort': 'created', 'page': '2' })
  })

  it('removes a value back at its default', () => {
    const current = { 'filter[difficulty]': 'easy', 'sort': 'created', 'page': '2', 'utm_source': 'mail' }
    expect(viewRouteQuery(current, keys, { filters: {}, sort: undefined, page: 0 })).toEqual({ utm_source: 'mail' })
    expect(viewRouteQuery(current, keys, { filters: { difficulty: '' }, sort: undefined, page: 0 })).toEqual({ utm_source: 'mail' })
  })

  it('leaves a sort that is not the view\'s own', () => {
    expect(viewRouteQuery({ sort: 'price' }, keys, { filters: {}, sort: undefined, page: 0 })).toEqual({ sort: 'price' })
  })

  it('adds no sort the view does not expose, and leaves the one the URL has', () => {
    expect(viewRouteQuery({ utm_source: 'mail' }, keys, { filters: {}, sort: 'nid', page: 0 })).toEqual({ utm_source: 'mail' })
    expect(viewRouteQuery({ sort: 'price' }, keys, { filters: {}, sort: 'nid', page: 0 })).toEqual({ sort: 'price' })
  })

  it('writes its page in its pager\'s place, and keeps the other pagers\' pages', () => {
    const second = { ...keys, pagerId: 1 }
    expect(viewRouteQuery({ page: '3' }, second, { filters: {}, sort: undefined, page: 2 }).page).toBe('3,2')
    expect(viewRouteQuery({}, second, { filters: {}, sort: undefined, page: 2 }).page).toBe('0,2')
    expect(viewRouteQuery({ page: '3,2' }, second, { filters: {}, sort: undefined, page: 0 }).page).toBe('3')
    expect(viewRouteQuery({ page: '0,2' }, second, { filters: {}, sort: undefined, page: 0 })).toEqual({})
    expect(viewRouteQuery({ page: '3,2' }, keys, { filters: {}, sort: undefined, page: 0 }).page).toBe('0,2')
  })

  it('leaves page alone for a display with no pager', () => {
    expect(viewRouteQuery({ page: '3' }, { ...keys, paged: false }, { filters: {}, sort: undefined, page: 0 })).toEqual({ page: '3' })
  })

  it('writes what viewRouteState() reads back', () => {
    const state = { filters: { difficulty: 'easy' }, sort: 'created', page: 2 }
    expect(viewRouteState(viewRouteQuery({}, keys, state), keys)).toMatchObject(state)
  })
})

// 0.26.0 kept a filter with named parts, such as a range's `min` and `max`, and a filter with several values in the
// URL, each part and each value under a key of its own.
describe('a filter with named parts or several values, in the URL of a page', () => {
  const keys = { filters: ['difficulty', 'tags'], sorts: [], pagerId: 0, paged: false }

  it('reads the parts and the values from the keys under the filter\'s own', () => {
    const state = viewRouteState({ 'filter[difficulty][min]': '1', 'filter[difficulty][max]': '3', 'filter[tags][1]': '2', 'filter[tags][0]': '1', 'filter[other][min]': '9' }, keys)
    expect(state.filters).toEqual({ difficulty: { min: '1', max: '3' }, tags: ['1', '2'] })
    expect(state.held).toEqual(['difficulty', 'tags'])
    // A list written with empty brackets, which a route gives as one repeated key.
    expect(viewRouteState({ 'filter[tags][]': ['1', '2'] }, keys).filters).toEqual({ tags: ['1', '2'] })
    // An empty part is no value. The URL still names the filter, which clears it.
    expect(viewRouteState({ 'filter[difficulty][min]': '' }, keys)).toMatchObject({ filters: {}, held: ['difficulty'] })
  })

  it('reads them before the view\'s configuration is known too', () => {
    expect(viewRouteGuess({ 'filter[difficulty][min]': '1', 'filter[tags][0]': '1', 'filter[tags][1]': '2', 'filter[title]': 'soup' }).filters)
      .toEqual({ difficulty: { min: '1' }, tags: ['1', '2'], title: 'soup' })
  })

  it('writes each part and each value under a key of its own, and removes the ones that are gone', () => {
    expect(viewRouteQuery({ 'filter[difficulty][min]': '1', 'filter[difficulty][max]': '3', 'filter[other][min]': '9', 'utm_source': 'mail' }, keys, { filters: { difficulty: { min: '2' }, tags: ['1', '2'] } }))
      .toEqual({ 'utm_source': 'mail', 'filter[other][min]': '9', 'filter[difficulty][min]': '2', 'filter[tags][0]': '1', 'filter[tags][1]': '2' })
    expect(viewRouteQuery({ 'filter[difficulty][min]': '1', 'filter[tags][0]': '1' }, keys, { filters: {} })).toEqual({})
    // An empty part is left out, as an empty value is.
    expect(viewRouteQuery({}, keys, { filters: { difficulty: { min: '', max: '3' } } })).toEqual({ 'filter[difficulty][max]': '3' })
  })

  it('writes what viewRouteState() reads back', () => {
    const filters = { difficulty: { min: '1', max: '3' }, tags: ['1', '2'] }
    expect(viewRouteState(viewRouteQuery({}, keys, { filters }), keys).filters).toEqual(filters)
  })

  it('reads and writes them on a view\'s own route, under Drupal\'s names', () => {
    const filters = { difficulty: { min: '1', max: '3' }, tags: ['1', '2'], title: 'soup' }
    const query = viewPageQuery({ filters, sort: undefined, page: 0 })
    expect(query).toEqual({ 'difficulty[min]': '1', 'difficulty[max]': '3', 'tags[0]': '1', 'tags[1]': '2', 'title': 'soup' })
    expect(viewPageState(recipes, {}, query).filters).toEqual(filters)
    // As Drupal's own exposed form writes a filter with several values.
    expect(viewPageState(recipes, {}, { 'tags[]': ['1', '2'] }).filters).toEqual({ tags: ['1', '2'] })
  })

  it.each(INHERITED_KEYS)('keeps a part named %s out of every built-in', (name) => {
    const state = viewRouteState({ [`filter[difficulty][${name}]`]: 'easy', [`filter[${name}][min]`]: '1' }, { ...keys, filters: ['difficulty', name] })
    expect(Object.getPrototypeOf(state.filters)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).min).toBeUndefined()
    for (const value of Object.values(state.filters)) expect(Object.getPrototypeOf(value)).toBe(Object.prototype)
  })
})

describe('viewPageRoutes()', () => {
  const languages = [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }]

  it('gives each pattern a route, and one under each prefixed language with its langcode', () => {
    expect(viewPageRoutes({ '/recipes/:tag?': recipes }, languages, '/page.ts')).toEqual([
      { name: 'druxt-view-0__es', path: '/spanish/recipes/:tag?', file: '/page.ts', meta: { druxtView: recipes, langcode: 'es' } },
      { name: 'druxt-view-0', path: '/recipes/:tag?', file: '/page.ts', meta: { druxtView: recipes } },
    ])
  })

  // 0.26.0 matched a language's pages under a prefix outside ASCII as written and as a browser sends it, and read a
  // prefix as text, never as route syntax. A view's own pages are a language's pages too.
  it('routes a prefix outside ASCII in each of its spellings, and reads a prefix as text', () => {
    const [french] = viewPageRoutes({ '/recipes/:tag?': recipes }, [{ langcode: 'fr', prefix: 'français' }], '/page.ts')
    expect(french).toMatchObject({ name: 'druxt-view-0__fr', path: '/français/recipes/:tag?', alias: ['/fran%C3%A7ais/recipes/:tag?'] })
    const [canadian] = viewPageRoutes({ '/recipes/:tag?': recipes }, [{ langcode: 'fr-ca', prefix: 'fr:ca' }], '/page.ts')
    expect(canadian).toMatchObject({ path: '/fr\\:ca/recipes/:tag?', alias: ['/fr%3Aca/recipes/:tag?'] })
  })

  it('refuses a pattern that is not a path, and a page that names no view', () => {
    expect(() => viewPageRoutes({ recipes }, [], '/page.ts')).toThrow('has to start with "/"')
    expect(() => viewPageRoutes({ '/recipes': {} as never }, [], '/page.ts')).toThrow('needs a viewId')
  })
})

// An exposed filter's identifier is the view's own name in Drupal, and a URL's `filter[<name>]` is a visitor's. Either
// can be one every object inherits a member for, such as `constructor`.
describe.each(INHERITED_KEYS)('a view\'s state in the URL, with a filter named %s', (name) => {
  const keys = { filters: [name, 'title'], sorts: [], pagerId: 0, paged: false }

  it('writes no value for that filter until the view has one', () => {
    expect(viewRouteQuery({ utm_source: 'mail' }, keys, { filters: { title: 'soup' } })).toEqual({ 'utm_source': 'mail', 'filter[title]': 'soup' })
    expect(viewRouteQuery({ [`filter[${name}]`]: 'old' }, keys, { filters: {} })).toEqual({})
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    expect(viewRouteQuery({}, keys, { filters: Object.fromEntries([[name, 'easy']]) })).toEqual({ [`filter[${name}]`]: 'easy' })
  })

  it('reads that filter from the URL as text, into a map of its own', () => {
    for (const state of [viewRouteState({ [`filter[${name}]`]: 'easy' }, keys), viewRouteGuess({ [`filter[${name}]`]: 'easy' }), viewPageState({ viewId: 'recipes' }, {}, { [name]: 'easy' })]) {
      expect(Object.getPrototypeOf(state.filters)).toBe(Object.prototype)
      // A text written to `__proto__` is no value, so that filter is not kept.
      expect(Object.entries(state.filters)).toEqual(name === '__proto__' ? [] : [[name, 'easy']])
    }
    expect(viewPageQuery({ filters: Object.fromEntries([[name, 'easy']]), sort: undefined, page: 0 })).toEqual(name === '__proto__' ? {} : { [name]: 'easy' })
  })
})
