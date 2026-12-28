import 'regenerator-runtime/runtime'

import {
  easyRecipes,
  mountPage,
  nodeIds,
  resultsQueries,
} from '../helpers/mountView'

// The settings a DruxtView runs with: the site's, its wrapper's and its own.

// A site's wrapper for the recipes view, with its `druxt` settings.
const wrapperWith = (druxt) => ({
  DruxtViewRecipes: { druxt, render: (h) => h('section') },
})

test("the site's, the wrapper's and the view's query settings are merged", async () => {
  const { views } = await mountPage({
    components: wrapperWith({
      query: { bypassCache: true, fields: ['title', 'body'] },
    }),
    page: {
      data: () => ({ settings: { query: { fields: ['path'] } } }),
      template: '<DruxtView v-bind="view" :settings="settings" />',
    },
    settings: {
      views: {
        query: {
          bundleFilter: false,
          bypassCache: false,
          fields: ['created'],
        },
      },
    },
  })

  // Each key from the closest place that sets it. A list replaces the list
  // before it.
  expect(views[0].vm.component.settings.query).toStrictEqual({
    bundleFilter: false,
    bypassCache: true,
    fields: ['path'],
  })
})

describe('bypassCache as a function', () => {
  test('is called with the view, and its answer decides', async () => {
    const calls = []
    const bypassCache = (view) => {
      calls.push(view)
      return view.$store.state.bypass ? 'yes' : undefined
    }
    const { flush, store, views } = await mountPage({
      components: wrapperWith({ query: { bypassCache } }),
    })
    const [view] = views
    expect(calls).toHaveLength(1)
    expect(calls[0] === view.vm).toBe(true)
    expect(view.vm.component.settings.query.bypassCache).toBe(false)
    expect(resultsQueries()).toHaveLength(1)

    // The store answers while the function says no.
    view.vm.$fetch()
    await flush()
    expect(resultsQueries()).toHaveLength(1)

    store.state.bypass = true
    view.vm.$fetch()
    await flush()
    expect(view.vm.component.settings.query.bypassCache).toBe(true)
    expect(resultsQueries()).toHaveLength(2)
  })
})

test("a wrapper's route setting keeps the view out of the URL", async () => {
  const { flush, router, views } = await mountPage({
    components: wrapperWith({ route: false }),
  })

  views[0].vm.model.filter = { difficulty: 'easy' }
  await flush()

  expect(nodeIds(views[0])).toStrictEqual(easyRecipes)
  expect(router.currentRoute.fullPath).toBe('/recipes')
})
