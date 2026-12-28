import 'regenerator-runtime/runtime'

import {
  allFirstPage,
  answerRequests,
  easyRecipes,
  mountPage,
  nodeIds,
  restoreRequests,
  resultsQueries,
  viewConfig,
} from '../helpers/mountView'

// A DruxtView, its filters, sorts and pager, with Vue Router and the URL.

// Holds each navigation in a guard, as a site's async middleware does, until
// `release()`.
const holdNavigation = (router) => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const stop = router.beforeEach(async (to, from, next) => {
    await gate
    next()
  })
  return () => {
    stop()
    release()
  }
}

// Waits for Vue Router to run a guard and commit the navigation.
const committed = () => new Promise((resolve) => setTimeout(resolve, 0))

// The recipes view with its Created sort exposed. The mock has no recording of
// a sorted request, so it answers one without the sort.
const exposeSorts = () => {
  const view = viewConfig()
  const { sorts } = view.attributes.display.default.display_options
  sorts.created.exposed = true
  sorts.created.expose.label = 'Newest'
  answerRequests((url, ask) => {
    if (/\/jsonapi\/view\/view\?/.test(url))
      return Promise.resolve({ status: 200, data: { data: [view] } })
    if (url.includes('views-sort[sort_by]=created')) {
      sorted.push(url)
      return ask('/en/jsonapi/views/recipes/page_1')
    }
  })
}
// The sorted requests of the running test.
const sorted = []

const hrefs = (wrapper) =>
  wrapper.findAll('a').wrappers.map((link) => link.attributes('href'))

afterEach(() => {
  restoreRequests()
  sorted.length = 0
})

describe('the rest of the URL query', () => {
  // A flag, which has no value, and a key given twice.
  const rest = 'preview&tag=a&tag=b'

  test('a filter and a page change keep a flag and a repeated key', async () => {
    const { flush, router, views } = await mountPage({
      url: `/recipes?${rest}`,
    })

    views[0].vm.model.filter = { difficulty: 'medium' }
    await flush()
    expect(router.currentRoute.fullPath).toBe(
      `/recipes?${rest}&filter[difficulty]=medium`,
    )

    views[0].vm.model.page = 1
    await flush()
    expect(router.currentRoute.query).toStrictEqual({
      preview: null,
      tag: ['a', 'b'],
      'filter[difficulty]': 'medium',
      page: '1',
    })
  })

  test("the pager's links keep a flag and a repeated key", async () => {
    const { flush, root, router, views } = await mountPage({
      url: `/recipes?${rest}&page=1`,
    })
    const pager = root.findComponent({ name: 'DruxtViewsPager' })

    expect(hrefs(pager)).toStrictEqual([
      `/recipes?${rest}&page=0`,
      `/recipes?${rest}&page=2`,
    ])

    await pager.findAll('a').at(1).trigger('click')
    await flush()
    expect(router.currentRoute.fullPath).toBe(`/recipes?${rest}&page=2`)
    expect(views[0].vm.model.page).toBe(2)
  })

  test("the sorts' links keep a flag and a repeated key", async () => {
    exposeSorts()
    const { root } = await mountPage({ url: `/recipes?${rest}` })

    expect(
      hrefs(root.findComponent({ name: 'DruxtViewsSorts' })),
    ).toStrictEqual([`/recipes?${rest}&sort=created`])
  })
})

describe('a change made while a navigation waits on a guard', () => {
  test('a page change is kept with the filter still being written', async () => {
    const { flush, router, views } = await mountPage()
    const release = holdNavigation(router)

    views[0].vm.model.filter = { difficulty: 'medium' }
    await flush()
    views[0].vm.model.page = 1
    await flush()
    expect(router.currentRoute.fullPath).toBe('/recipes')

    release()
    await committed()
    await flush()
    expect(router.currentRoute.query).toStrictEqual({
      'filter[difficulty]': 'medium',
      page: '1',
    })
    expect(views[0].vm.model).toStrictEqual({
      filter: { difficulty: 'medium' },
      page: 1,
      sort: null,
    })
    expect(resultsQueries().pop()).toBe(
      'page=1&views-filter[difficulty]=medium',
    )
  })

  test('a filter change is kept when a link was followed first', async () => {
    const { flush, root, router, views } = await mountPage()
    const release = holdNavigation(router)

    // The link's navigation waits, and the reader filters the view meanwhile.
    await root
      .findComponent({ name: 'DruxtViewsPager' })
      .find('a')
      .trigger('click')
    views[0].vm.model.filter = { difficulty: 'easy' }
    await flush()

    release()
    await committed()
    await flush()
    expect(router.currentRoute.query).toStrictEqual({
      'filter[difficulty]': 'easy',
    })
    expect(views[0].vm.model.filter).toStrictEqual({ difficulty: 'easy' })
    expect(nodeIds(views[0])).toStrictEqual(easyRecipes)
  })
})

describe('on a Drupal Views page', () => {
  // What DruxtRouter renders for a route that Drupal resolves to a view.
  const page = {
    data: () => ({
      route: { props: { displayId: 'page_1', viewId: 'recipes' } },
    }),
    template: '<DruxtRouterView :route="route" />',
  }

  test('opens at the filter, sort and page a link names', async () => {
    exposeSorts()
    const { views } = await mountPage({
      page,
      url: '/recipes?filter[difficulty]=medium&page=1&sort=created',
    })

    expect(views[0].vm.model).toStrictEqual({
      filter: { difficulty: 'medium' },
      page: 1,
      sort: 'created',
    })
    expect(sorted.pop()).toMatch(
      /\?page=1&views-filter\[difficulty\]=medium&views-sort\[sort_by\]=created$/,
    )
  })

  test('follows a link to another filter, sort and page', async () => {
    exposeSorts()
    const { flush, router, views } = await mountPage({ page })
    expect(nodeIds(views[0])).toStrictEqual(allFirstPage)

    await router.push('/recipes?filter[difficulty]=medium&page=1&sort=created')
    await flush()

    expect(views[0].vm.model).toStrictEqual({
      filter: { difficulty: 'medium' },
      page: 1,
      sort: 'created',
    })
    expect(sorted.pop()).toMatch(
      /\?page=1&views-filter\[difficulty\]=medium&views-sort\[sort_by\]=created$/,
    )
  })

  test('a filter change adds no history entry', async () => {
    const { flush, router, views } = await mountPage({ page, url: '/about' })
    await router.push('/recipes')
    views[0].vm.model.filter = { difficulty: 'easy' }
    await flush()
    expect(router.currentRoute.fullPath).toBe(
      '/recipes?filter[difficulty]=easy',
    )

    router.back()
    await committed()
    expect(router.currentRoute.fullPath).toBe('/about')
  })
})

test("a filter change keeps the URL's hash", async () => {
  const { flush, router, views } = await mountPage({ url: '/recipes#list' })

  views[0].vm.model.filter = { difficulty: 'easy' }
  await flush()

  expect(router.currentRoute.fullPath).toBe(
    '/recipes?filter[difficulty]=easy#list',
  )
})

test('a link that changes the filter opens at the page it names', async () => {
  const { flush, router, views } = await mountPage({
    url: '/recipes?filter[difficulty]=easy',
  })
  expect(nodeIds(views[0])).toStrictEqual(easyRecipes)

  await router.push('/recipes?filter[difficulty]=medium&page=1')
  await flush()

  expect(router.currentRoute.query).toStrictEqual({
    'filter[difficulty]': 'medium',
    page: '1',
  })
  expect(views[0].vm.model.page).toBe(1)
  expect(resultsQueries().pop()).toBe('page=1&views-filter[difficulty]=medium')
})

test("a view opens beside a query key it doesn't own", async () => {
  // Another view's filter, page and sort: the recipes view has pager 0 and no
  // exposed sort.
  const { router, views } = await mountPage({
    url: '/recipes?filter[other]=x&page=0,3&sort=title',
  })

  expect(nodeIds(views[0])).toStrictEqual(allFirstPage)
  expect(resultsQueries()).toStrictEqual([''])
  expect(router.currentRoute.fullPath).toBe(
    '/recipes?filter[other]=x&page=0,3&sort=title',
  )
})
