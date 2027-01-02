import 'regenerator-runtime/runtime'

import { DruxtViewsViewMixin } from '../../src'
import {
  allFirstPage,
  answerRequests,
  mountPage,
  nodeIds,
  recipes,
  refused,
  restoreRequests,
  resultsQueries,
  viewConfig,
} from '../helpers/mountView'

// What a DruxtView shows, and gives its wrapper, for what Drupal answers.

const isResults = (url) => url.includes('/jsonapi/views/recipes/page_1')
const isConfig = (url) => /\/jsonapi\/view\/view[/?]/.test(url)

// Exposes the recipes view's Created sort, and leaves the rest of its
// configuration as `change` makes it.
const withSorts = (change = () => {}) => {
  const view = viewConfig()
  const options = view.attributes.display.default.display_options
  options.sorts.created.exposed = true
  options.sorts.created.expose.label = 'Newest'
  options.exposed_form.options.exposed_sorts_label = 'Order the recipes'
  change(options)
  answerRequests(
    (url) =>
      isConfig(url) && Promise.resolve({ status: 200, data: { data: [view] } }),
  )
}

afterEach(restoreRequests)

describe("a view whose configuration Drupal won't give", () => {
  // The URL names a filter, a sort and a page.
  const url = '/recipes?filter[difficulty]=easy&sort=created&page=1'

  test('renders its rows, given its UUID and its view ID', async () => {
    const { id } = viewConfig()
    answerRequests((url) => isConfig(url) && refused())
    const { root, views } = await mountPage({
      page: {
        data: () => ({ id }),
        template: '<DruxtView v-bind="view" :uuid="id" />',
      },
    })

    expect(nodeIds(views[0])).toStrictEqual(allFirstPage)
    expect(root.findAll('article')).toHaveLength(allFirstPage.length)
  })

  test('sends no filter, sort or page from the URL, by UUID', async () => {
    const { id } = viewConfig()
    answerRequests((url) => isConfig(url) && refused())
    const { router, views } = await mountPage({
      page: {
        data: () => ({ id }),
        template: '<DruxtView v-bind="view" :uuid="id" />',
      },
      url,
    })

    expect(resultsQueries()).toStrictEqual([''])
    expect(nodeIds(views[0])).toStrictEqual(allFirstPage)
    expect(router.currentRoute.fullPath).toBe(url)
  })

  test('sends no filter, sort or page from the URL, by view ID', async () => {
    // Drupal lists no view to a visitor who may not see its configuration.
    answerRequests(
      (url) =>
        isConfig(url) && Promise.resolve({ status: 200, data: { data: [] } }),
    )
    const { router, views } = await mountPage({ url })

    expect(resultsQueries()).toStrictEqual([''])
    expect(nodeIds(views[0])).toStrictEqual(allFirstPage)
    expect(router.currentRoute.fullPath).toBe(url)
  })
})

test('an answer with no data leaves no rows, and the earlier rows go', async () => {
  const { flush, root, store, views } = await mountPage()
  expect(root.findAll('article')).toHaveLength(allFirstPage.length)

  answerRequests(
    (url) =>
      isResults(url) &&
      Promise.resolve({ status: 200, data: { jsonapi: { version: '1.0' } } }),
  )
  store.commit('druxt/views/flushResults', {})
  await flush()

  expect(views[0].vm.results).toStrictEqual([])
  expect(root.findAll('article')).toHaveLength(0)
})

test('a page past the last keeps the pager, and its link back', async () => {
  answerRequests(
    (url) =>
      isResults(url) &&
      url.includes('page=9') &&
      Promise.resolve({
        status: 200,
        data: { data: [], links: { prev: { href: '/recipes?page=8' } } },
      }),
  )
  const { root, views } = await mountPage({ url: '/recipes?page=9' })

  expect(views[0].vm.results).toStrictEqual([])
  const pager = root.findComponent({ name: 'DruxtViewsPager' })
  expect(pager.exists()).toBe(true)
  expect(
    pager.findAll('a').wrappers.map((link) => link.attributes('href')),
  ).toStrictEqual(['/recipes?page=8'])
})

test('an argument with no value is left out of the request', async () => {
  // The mock has no recording of a request with an argument.
  const urls = []
  answerRequests((url, ask) => {
    if (!url.includes('views-argument')) return
    urls.push(url)
    return ask('/en/jsonapi/views/recipes/page_1')
  })
  await mountPage({
    page: {
      template: '<DruxtView v-bind="view" :arguments="[undefined, 3]" />',
    },
  })

  expect(urls).toHaveLength(1)
  expect(urls[0]).toMatch(/\/page_1\?views-argument\[1\]=3$/)
})

describe('the sorts', () => {
  const sorts = (root) => root.findComponent({ name: 'DruxtViewsSorts' })

  test("show, with the label Drupal's exposed form has", async () => {
    withSorts()
    const { root } = await mountPage()

    expect(sorts(root).find('strong').text()).toBe('Order the recipes')
    expect(sorts(root).find('a').text()).toBe('Newest')
  })

  test("don't show when the exposed form leaves the sort order out", async () => {
    withSorts(({ exposed_form: form }) => {
      form.options.expose_sort_order = false
    })
    const { root } = await mountPage()
    expect(sorts(root).exists()).toBe(false)
  })

  test("don't show when the view exposes no sort", async () => {
    withSorts(({ sorts: { created } }) => {
      created.exposed = false
    })
    const { root } = await mountPage()
    expect(sorts(root).exists()).toBe(false)
  })
})

describe('a wrapper', () => {
  test('on DruxtViewsViewMixin gets the view, its count, mode, pager and language', async () => {
    const DruxtViewRecipes = {
      mixins: [DruxtViewsViewMixin],
      render: (h) => h('section'),
    }
    const { root } = await mountPage({
      components: { DruxtViewRecipes },
      page: { template: '<DruxtView v-bind="view" langcode="es" />' },
    })

    const wrapper = root.findComponent(DruxtViewRecipes)
    expect(wrapper.props('count')).toBe(5)
    expect(wrapper.props('langcode')).toBe('es')
    expect(wrapper.props('mode')).toBe('card')
    expect(wrapper.props('pager')).toMatchObject({
      options: { id: 0, items_per_page: 4 },
      type: 'mini',
    })
    expect(wrapper.props('results')).toHaveLength(allFirstPage.length)
    expect(wrapper.props('view').data.attributes.drupal_internal__id).toBe(
      'recipes',
    )
    expect(wrapper.props('display').display_options.path).toBe('recipes')
  })

  test('the attributes on its slots go to what each slot renders', async () => {
    withSorts()
    const slots = ['results', 'filters', 'sorts', 'pager']
    const DruxtViewRecipes = {
      render(h) {
        return h(
          'section',
          slots.map((name) => this.$scopedSlots[name]({ 'data-slot': name })),
        )
      },
    }
    const { root } = await mountPage({ components: { DruxtViewRecipes } })

    expect(root.findAll('article[data-slot=results]')).toHaveLength(
      allFirstPage.length,
    )
    for (const [name, component] of [
      ['filters', 'DruxtViewsFilters'],
      ['sorts', 'DruxtViewsSorts'],
      ['pager', 'DruxtViewsPager'],
    ]) {
      expect(
        root.findComponent({ name: component }).vm.$attrs['data-slot'],
      ).toBe(name)
    }
  })
})

test('two views of the same results show the ones stored last', async () => {
  const { flush, store, views } = await mountPage({
    page: {
      template:
        '<div><DruxtView v-bind="view" /><DruxtView v-bind="view" /></div>',
    },
  })
  const [hash] = Object.keys(
    store.state['druxt/views'].results.recipes.page_1.en,
  )
  const before = resultsQueries().length

  // Another view that bypasses the cache stores what Drupal answers now.
  const { resource } = views[0].vm
  store.commit('druxt/views/addResults', {
    ...recipes,
    hash,
    prefix: 'en',
    results: { ...resource, data: resource.data.slice(1) },
  })
  await flush()

  for (const view of views) {
    expect(nodeIds(view)).toStrictEqual(allFirstPage.slice(1))
    expect(view.findAll('article')).toHaveLength(allFirstPage.length - 1)
  }
  expect(resultsQueries()).toHaveLength(before)
})
