import VueRouter from 'vue-router'
import { stringifyQuery } from '../../src/nuxt/stringifyQuery'

// Vue Router 3's own query string, for comparison.
const router = new VueRouter()
const vueRouter = (query) =>
  router.resolve({ path: '/', query }).href.replace(/^#?\/?/, '')

// Nuxt copies the function into the app's router by its source, so it can use
// nothing from outside itself, and the copy is taken from the built module.
const built = () => {
  const options = { druxt: {}, modules: [], router: {} }
  const DruxtViewsNuxtModule = require('../../dist/druxt-views.ssr.js').default
  return DruxtViewsNuxtModule.call({
    addModule: () => {},
    addPlugin: () => {},
    nuxt: { hook: () => {} },
    options,
  }).then(() =>
    new Function(`return ${options.router.stringifyQuery.toString()}`)(),
  )
}
let copied
beforeAll(async () => {
  copied = await built()
})

const queries = [
  {},
  { page: '0,1' },
  { search: 'a b&c=d/e?f#g', other: '%' },
  { quote: "!'()*~" },
  { empty: '', none: null, missing: undefined },
  { list: ['a', null, undefined, 'b'] },
  { ü: 'café' },
]

test.each(queries)('encodes %j as Vue Router 3 does', (query) => {
  expect(stringifyQuery(query)).toBe(vueRouter(query))
  expect(copied(query)).toBe(vueRouter(query))
})

test('leaves brackets readable, as Vue Router 4 does', () => {
  const query = {
    'filter[difficulty]': 'easy',
    'views-sort[sort_by]': 'created',
    page: '0,1',
  }
  expect(stringifyQuery(query)).toBe(
    '?filter[difficulty]=easy&views-sort[sort_by]=created&page=0,1',
  )
  expect(copied(query)).toBe(
    '?filter[difficulty]=easy&views-sort[sort_by]=created&page=0,1',
  )
})

test('a query Vue Router reads back is the same query', () => {
  const query = { 'filter[difficulty]': 'easy', page: '0,1', search: 'a b&c' }
  const href = stringifyQuery(query)
  expect(router.resolve(`/${href}`).route.query).toStrictEqual(query)
})

test('no query at all', () => {
  expect(stringifyQuery()).toBe('')
  expect(stringifyQuery(null)).toBe('')
})
