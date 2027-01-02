import 'regenerator-runtime/runtime'

import {
  allFirstPage,
  easyRecipes,
  hydratePage,
  nodeIds,
  recipes,
  resultsQueries,
} from '../helpers/mountView'

// A DruxtView that the browser takes over from a page the server rendered, or
// one `nuxt generate` built. It mounts with its results and doesn't fetch.

test('shows newer results stored after it hydrates', async () => {
  const { flush, root, store, views } = await hydratePage()
  const [view] = views
  expect(nodeIds(view)).toStrictEqual(allFirstPage)
  const [hash] = Object.keys(
    store.state['druxt/views'].results.recipes.page_1.en,
  )
  const before = resultsQueries().length

  // Another view that bypasses the cache stores what Drupal answers now.
  const { resource } = view.vm
  store.commit('druxt/views/addResults', {
    ...recipes,
    hash,
    prefix: 'en',
    results: { ...resource, data: resource.data.slice(1) },
  })
  await flush()

  expect(nodeIds(view)).toStrictEqual(allFirstPage.slice(1))
  expect(root.findAll('article')).toHaveLength(allFirstPage.length - 1)
  expect(resultsQueries()).toHaveLength(before)
})

test("leaves the URL alone when its wrapper's route setting is off", async () => {
  const DruxtViewRecipes = {
    druxt: { route: false },
    render: (h) => h('section'),
  }
  const { flush, router, views } = await hydratePage({
    components: { DruxtViewRecipes },
  })

  views[0].vm.model.filter = { difficulty: 'easy' }
  await flush()

  expect(nodeIds(views[0])).toStrictEqual(easyRecipes)
  expect(router.currentRoute.fullPath).toBe('/recipes')
})

test('asks for the first page when a parent first changes the filter', async () => {
  const page = {
    data: () => ({ model: undefined }),
    template: '<DruxtView v-bind="view" v-model="model" />',
  }
  const { flush, root, router, views } = await hydratePage({
    page,
    url: '/recipes?page=1',
  })
  expect(views[0].vm.model.page).toBe(1)

  // The parent keeps the page it had.
  root.vm.model = { filter: { difficulty: 'easy' }, page: 1, sort: null }
  await flush()

  expect(views[0].vm.model.page).toBe(null)
  expect(resultsQueries().pop()).toBe('views-filter[difficulty]=easy')
  expect(nodeIds(views[0])).toStrictEqual(easyRecipes)
  expect(router.currentRoute.query).toStrictEqual({
    'filter[difficulty]': 'easy',
  })
})

test("hydrates beside another view's filter in the URL without a request", async () => {
  const url = '/recipes?filter[other]=x'
  const { root, router, views } = await hydratePage({ url })

  // The server's own request, and no other.
  expect(resultsQueries()).toStrictEqual([''])
  expect(nodeIds(views[0])).toStrictEqual(allFirstPage)
  expect(root.findAll('article')).toHaveLength(allFirstPage.length)
  expect(router.currentRoute.fullPath).toBe(url)
})

describe('on a page nuxt generate built', () => {
  const page = (bypassCache) => ({
    data: () => ({ settings: { query: { bypassCache } } }),
    template: '<DruxtView v-bind="view" :settings="settings" />',
  })

  test('a view that bypasses the cache asks Drupal again', async () => {
    const { views } = await hydratePage(
      { page: page(true) },
      { isStatic: true },
    )
    expect(resultsQueries()).toStrictEqual(['', ''])
    expect(nodeIds(views[0])).toStrictEqual(allFirstPage)
  })

  test('a view that uses the cache takes its results from the store', async () => {
    // The store holds other results than the page did when it was built.
    const { store, views } = await hydratePage(
      { page: page(false) },
      { isStatic: true },
      ({ store }) => {
        const { en } = store.state['druxt/views'].results.recipes.page_1
        const [[hash, stored]] = Object.entries(en)
        store.commit('druxt/views/addResults', {
          ...recipes,
          hash,
          prefix: 'en',
          results: { ...stored, data: stored.data.slice(1) },
        })
      },
    )

    expect(nodeIds(views[0])).toStrictEqual(allFirstPage.slice(1))
    const { en } = store.state['druxt/views'].results.recipes.page_1
    expect(Object.values(en)).toContain(views[0].vm.resource)
    expect(resultsQueries()).toStrictEqual([''])
  })
})
