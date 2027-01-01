import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtViewsStore } from '../../src'
import DruxtView from '../../src/components/DruxtView.vue'
import DruxtViewsFilter from '../../src/components/DruxtViewsFilter.vue'
import DruxtViewsFilters from '../../src/components/DruxtViewsFilters.vue'
import { DruxtViewsFilterMixin } from '../../src/mixins/filter'
import { DruxtViewsFiltersMixin } from '../../src/mixins/filters'

import mockAxios from 'jest-mock-axios'

const { baseUrl, drupal } = require('../../../../test/drupal')

// The path every recipes page_1 request goes to, with or without a langcode.
const resultsPath = /\/jsonapi\/views\/recipes\/page_1$/

// A stand-in for Nuxt 2's fetch, which this harness has no Nuxt to give it.
// It reproduces the one behaviour these tests depend on: $fetch() while a
// fetch runs returns the running one rather than starting another, as
// Nuxt 2's fetch.client.js does. Nuxt calls fetch() before mount on the
// client, so this does too.
const inFlight = new Set()

// Nuxt holds a fetch for at least its `fetchDelay`, 200ms unless a component
// sets its own, so a `$fetch()` soon after one that answered at once still
// joins it. Most tests here run without the hold. One sets it.
let fetchDelay = 0

const NuxtFetch = {
  beforeCreate() {
    if (!this.$options.fetch) return
    this.$fetchState = Vue.observable({ pending: false, error: null })
    this.$fetch = () => {
      if (!this._fetchPromise) {
        this.$fetchState.pending = true
        this._fetchPromise = Promise.resolve()
          .then(() => this.$options.fetch.call(this))
          .catch((err) => {
            this.$fetchState.error = err
          })
          .then(
            () =>
              fetchDelay &&
              new Promise((resolve) => setTimeout(resolve, fetchDelay)),
          )
          .then(() => {
            this.$fetchState.pending = false
            inFlight.delete(this._fetchPromise)
            delete this._fetchPromise
          })
        inFlight.add(this._fetchPromise)
      }
      return this._fetchPromise
    }
  },

  beforeMount() {
    if (this.$options.fetch) this.$fetch()
  },
}

// Mounts a real DruxtView, with the real filters components and a real store,
// against the mock in test/drupal.js. DruxtEntity and the pager are stubbed:
// rendering results and pager links is not what these tests are about.
/**
 * Mounts a parent that renders DruxtView with the given props.
 *
 * @param {object} options - The mount options.
 * @param {object} options.propsData - DruxtView's props.
 * @param {object} [options.query] - The starting $route.query.
 * @param {object} [options.components] - Wrapper components to register globally, by name.
 * @param {object} [options.parent] - A parent component to mount instead of the default, given `props` and `onInput`.
 * @param {object} [options.settings] - The `druxt.settings` from the Nuxt config, such as `{ views: { route: false } }`.
 * @return {Promise<object>} `wrapper` (the DruxtView), `root`, `requests`, `inputs`, `route`, `router`, `setQuery` and `flush`.
 */
const mountView = async ({
  propsData,
  query = {},
  components = {},
  parent,
  settings = {},
} = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.mixin(NuxtFetch)
  for (const component of [
    DruxtView,
    DruxtViewsFilter,
    DruxtViewsFilters,
    DruxtWrapper,
  ]) {
    localVue.component(component.name, component)
  }
  for (const [name, component] of Object.entries(components)) {
    localVue.component(name, component)
  }

  const store = new Vuex.Store()
  DruxtStore({ store })
  store.$druxt = new DruxtClient(baseUrl)
  DruxtViewsStore({ store })
  store.app = { context: { error: () => {}, isStatic: false }, store }

  const $route = Vue.observable({ meta: {}, query })
  // Vue Router's replace, for the query alone, with which DruxtView updates
  // the filter, page and sort the URL holds.
  const $router = {
    replace: jest.fn(({ query: to }) => {
      $route.query = to
      return Promise.resolve()
    }),
  }

  // Each payload as it was when emitted: DruxtView emits its own model object,
  // and changes it afterwards.
  const inputs = []
  const snapshot = (value) =>
    value === undefined ? value : JSON.parse(JSON.stringify(value))
  const Parent = parent || {
    template: '<DruxtView v-bind="props" @input="onInput" />',
  }

  const root = mount(
    {
      ...Parent,
      data: () => ({ ...(Parent.data ? Parent.data() : {}), props: propsData }),
      methods: {
        ...(Parent.methods || {}),
        onInput: (value) => inputs.push(snapshot(value)),
      },
    },
    {
      localVue,
      mocks: {
        $druxt: { settings },
        $nuxt: { context: { isDev: false } },
        $route,
        $router,
      },
      store,
      stubs: ['DruxtDebug', 'DruxtEntity', 'DruxtViewsPager'],
    },
  )

  // Waits until no fetch is running and Vue has rendered what they set,
  // including fetches that a watcher started on the way.
  const flush = async () => {
    do {
      await Promise.all([...inFlight])
      await localVue.nextTick()
    } while (inFlight.size)
  }

  const requests = () =>
    drupal
      .requests()
      .filter(({ path }) => resultsPath.test(path))
      .map(({ search, status }) => ({
        search: search.replace(/^\?/, ''),
        status,
      }))

  const setQuery = (to) => {
    $route.query = to
  }

  return {
    inputs,
    requests,
    root,
    route: $route,
    router: $router,
    setQuery,
    flush,
    get wrapper() {
      return root.findComponent({ name: 'DruxtView' })
    },
  }
}

// A site's own wrapper for the `basic` exposed form, which applies the filters
// when its button is pressed rather than as they change.
const DruxtViewsFiltersBasic = {
  name: 'DruxtViewsFiltersBasic',
  mixins: [DruxtViewsFiltersMixin],
  render(h) {
    return h('form', { on: { submit: (event) => event.preventDefault() } }, [
      this.$scopedSlots.difficulty && this.$scopedSlots.difficulty(),
      h(
        'button',
        {
          attrs: { 'data-test': 'apply', type: 'button' },
          on: { click: () => this.$emit('input', this.value) },
        },
        this.options.submit_button,
      ),
    ])
  },
}

// A site's own wrapper for the Difficulty filter, as a select.
const DruxtViewsFilterFieldDifficultyValue = {
  name: 'DruxtViewsFilterFieldDifficultyValue',
  mixins: [DruxtViewsFilterMixin],
  render(h) {
    const options = [
      ['', '- Any -'],
      ['easy', 'Easy'],
      ['medium', 'Medium'],
      ['hard', 'Hard'],
    ]
    return h('label', [
      this.filter.expose.label,
      h(
        'select',
        {
          attrs: { 'data-test': 'difficulty' },
          domProps: { value: this.value || '' },
          on: {
            change: (event) =>
              this.$emit('input', event.target.value || undefined),
          },
        },
        options.map(([value, label]) =>
          h('option', { attrs: { value } }, label),
        ),
      ),
    ])
  },
}

// The recipes view, as Umami lists it at /recipes. The views-recipes-difficulty
// overlay exposes its Difficulty field as a filter and lists four to a page.
const recipes = { displayId: 'page_1', viewId: 'recipes' }

// The query DruxtView sends for each Difficulty value, as qs writes it.
const difficulty = (value) =>
  `views-filter${encodeURIComponent('[difficulty]')}=${value}`
const easy = difficulty('easy')
const medium = difficulty('medium')

// Umami's recipes by node ID, newest first: nodes 3, 4, 5 and 9 are easy, the
// rest medium.
const nodeIds = (wrapper) =>
  wrapper.vm.results.map((result) => result.attributes.drupal_internal__nid)
const allFirstPage = [10, 9, 8, 7]
const easyRecipes = [9, 5, 4, 3]
const mediumFirstPage = [10, 8, 7, 6]

// The overlay also exposes two sorts, Newest and Title. DruxtView names the
// one chosen, and Drupal sorts by it.
const byTitle = `views-sort${encodeURIComponent('[sort_by]')}=title`
const allByTitle = [10, 8, 1, 9]
const easyByTitle = [9, 3, 5, 4]

// Sets a filter as the filter's wrapper would: DruxtViewsFilter emits `input`,
// and DruxtViewsFilters takes it from there. 'through a select' drives a real
// wrapper's select instead, to show the two agree.
const setFilter = (wrapper, value) =>
  wrapper.findComponent({ name: 'DruxtViewsFilter' }).vm.$emit('input', value)

describe('DruxtViewsFilters, mounted in a DruxtView against the mock', () => {
  test('renders recipes page_1 with no filter, from one request', async () => {
    const { wrapper, requests, flush } = await mountView({ propsData: recipes })
    await flush()

    expect(requests()).toStrictEqual([{ search: '', status: 200 }])
    expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
  })

  describe('auto apply, with the default DruxtWrapper', () => {
    test('one request per filter change', async () => {
      const { wrapper, requests, flush } = await mountView({
        propsData: recipes,
      })
      await flush()

      setFilter(wrapper, 'easy')
      await flush()

      expect(requests().slice(1)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    test('through a select', async () => {
      const { wrapper, requests, flush } = await mountView({
        propsData: recipes,
        components: { DruxtViewsFilterFieldDifficultyValue },
      })
      await flush()

      await wrapper.find('[data-test=difficulty]').setValue('easy')
      await flush()

      expect(requests().slice(1)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    test('back to any', async () => {
      const { wrapper, requests, flush } = await mountView({
        propsData: recipes,
      })
      await flush()
      setFilter(wrapper, 'easy')
      await flush()
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      const before = requests()

      setFilter(wrapper, undefined)
      await flush()

      // The unfiltered first page is still in the store from the first request.
      expect(requests()).toStrictEqual(before)
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })
  })

  describe('manual apply, with a DruxtViewsFiltersBasic wrapper', () => {
    const components = { DruxtViewsFiltersBasic }

    test('no request until Apply', async () => {
      const { wrapper, requests, flush } = await mountView({
        propsData: recipes,
        components,
      })
      await flush()

      setFilter(wrapper, 'medium')
      await flush()

      expect(requests()).toStrictEqual([{ search: '', status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    test('Apply sends one request', async () => {
      const { wrapper, requests, flush } = await mountView({
        propsData: recipes,
        components,
      })
      await flush()
      setFilter(wrapper, 'medium')
      await flush()

      await wrapper.find('[data-test=apply]').trigger('click')
      await flush()

      expect(requests().slice(1)).toStrictEqual([
        { search: medium, status: 200 },
      ])
      expect(nodeIds(wrapper)).toStrictEqual(mediumFirstPage)
    })
  })

  describe('filters from the URL', () => {
    // /recipes?filter[difficulty]=easy, as Vue Router parses it: flat, for
    // DruxtView to nest.
    const fromUrl = { 'filter[difficulty]': 'easy' }

    test('the first request carries the filter, and the parent sees no input', async () => {
      const { wrapper, requests, inputs, flush } = await mountView({
        propsData: recipes,
        query: fromUrl,
      })
      await flush()

      expect(requests()).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      expect(inputs).toStrictEqual([])
    })

    test('clearing the URL sends one request with no filter', async () => {
      const { wrapper, requests, inputs, flush, setQuery } = await mountView({
        propsData: recipes,
        query: fromUrl,
      })
      await flush()
      expect(requests()).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)

      setQuery({})
      await flush()

      expect(requests().slice(1)).toStrictEqual([{ search: '', status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
      // DruxtView's own model is reset, and it emits it to its parent.
      expect(inputs).toStrictEqual([{ filter: {}, page: null, sort: null }])
      // And no null comes back up from DruxtViewsFilter.
      expect(wrapper.vm.model.filter).toStrictEqual({})
    })
  })

  // A filter change goes back to the first page, as a Drupal-rendered view does
  // when its exposed form is submitted, with one request.
  test('a filter change on page 2 returns to the first page', async () => {
    const { wrapper, requests, flush } = await mountView({
      propsData: recipes,
      query: { page: '1' },
    })
    await flush()
    expect(requests()).toStrictEqual([{ search: 'page=1', status: 200 }])

    setFilter(wrapper, 'easy')
    await flush()

    expect(requests().slice(1)).toStrictEqual([{ search: easy, status: 200 }])
    expect(wrapper.vm.model.page).toBeNull()
    expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
  })

  // The URL keeps up with the view. The filter, page and sort the view exposes
  // are written as they change. A value back at its default comes out again.
  describe('the URL', () => {
    test('a filter change on page 2 drops the page from the URL, and writes the filter', async () => {
      const { wrapper, requests, route, flush } = await mountView({
        propsData: recipes,
        query: { page: '1' },
      })
      await flush()

      setFilter(wrapper, 'easy')
      await flush()

      expect(route.query).toStrictEqual({ 'filter[difficulty]': 'easy' })
      // The URL the view wrote is not a reset: the filter stays, with no more requests.
      expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
      expect(requests().slice(1)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    test('a URL cleared after the view wrote it still resets the view', async () => {
      const { wrapper, route, flush, setQuery } = await mountView({
        propsData: recipes,
        query: { page: '1' },
      })
      await flush()
      setFilter(wrapper, 'easy')
      await flush()
      expect(route.query).toStrictEqual({ 'filter[difficulty]': 'easy' })

      // Another navigation, then the bare URL again: a link to the page.
      setQuery({ utm_source: 'news' })
      await flush()
      setQuery({})
      await flush()

      expect(wrapper.vm.model.filter).toStrictEqual({})
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    test('a link that changes only the hash keeps the filter', async () => {
      // Vue Router gives each navigation a new query object, even an empty one.
      for (const query of [{ page: '1' }, {}]) {
        const { wrapper, requests, route, flush, setQuery } = await mountView({
          propsData: recipes,
          query,
        })
        await flush()
        setFilter(wrapper, 'easy')
        await flush()
        const before = requests()

        // The same query, in a new object.
        setQuery({ ...route.query })
        await flush()

        expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
        expect(requests()).toStrictEqual(before)
      }
    })

    test('a filter the URL holds follows the filter, and the page goes', async () => {
      const { wrapper, route, flush } = await mountView({
        propsData: recipes,
        query: {
          'filter[difficulty]': 'medium',
          page: '1',
          utm_source: 'news',
        },
      })
      await flush()

      setFilter(wrapper, 'easy')
      await flush()

      expect(route.query).toStrictEqual({
        'filter[difficulty]': 'easy',
        utm_source: 'news',
      })
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    test('back to any drops the filter from the URL', async () => {
      const { wrapper, requests, route, flush } = await mountView({
        propsData: recipes,
        query: { 'filter[difficulty]': 'easy' },
      })
      await flush()

      setFilter(wrapper, undefined)
      await flush()

      expect(route.query).toStrictEqual({})
      expect(requests().slice(1)).toStrictEqual([{ search: '', status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    test('the page the URL holds follows the pager', async () => {
      const { wrapper, route, flush } = await mountView({
        propsData: recipes,
        query: { page: '1' },
      })
      await flush()

      wrapper.vm.model.page = 2
      await flush()
      expect(route.query).toStrictEqual({ page: '2' })

      wrapper.vm.model.page = null
      await flush()
      expect(route.query).toStrictEqual({})
    })

    test('a filter the URL did not hold is added, and the rest of the query kept', async () => {
      const { wrapper, router, route, flush } = await mountView({
        propsData: recipes,
        query: { utm_source: 'news' },
      })
      await flush()

      setFilter(wrapper, 'easy')
      await flush()

      expect(route.query).toStrictEqual({
        'filter[difficulty]': 'easy',
        utm_source: 'news',
      })
      expect(router.replace).toHaveBeenCalledTimes(1)
      // The written URL is not a reset: the filter stays.
      expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    test('opening the view writes nothing, with or without a query', async () => {
      for (const query of [{}, { 'filter[difficulty]': 'easy', page: '1' }]) {
        const { router, flush } = await mountView({
          propsData: recipes,
          query,
          components: { DruxtViewsFilterFieldDifficultyValue },
        })
        await flush()

        expect(router.replace).not.toHaveBeenCalled()
      }
    })

    test('a URL another link changes is read, not rewritten', async () => {
      const { wrapper, router, route, flush } = await mountView({
        propsData: recipes,
      })
      await flush()

      // The view would write this as `page=1`, without the other pager's first page.
      route.query = { page: '1,0' }
      await flush()

      expect(wrapper.vm.model.page).toBe(1)
      expect(router.replace).not.toHaveBeenCalled()

      // A change of the view's own is still written.
      wrapper.vm.model.page = 2
      await flush()
      expect(route.query).toStrictEqual({ page: '2' })
    })

    test('the page is added as the pager moves, and removed on the first page', async () => {
      const { wrapper, route, flush } = await mountView({ propsData: recipes })
      await flush()

      wrapper.vm.model.page = 1
      await flush()
      expect(route.query).toStrictEqual({ page: '1' })

      wrapper.vm.model.page = null
      await flush()
      expect(route.query).toStrictEqual({})
    })

    test('a filter change after paging writes the filter and drops the page', async () => {
      const { wrapper, route, flush } = await mountView({ propsData: recipes })
      await flush()
      wrapper.vm.model.page = 1
      await flush()

      setFilter(wrapper, 'easy')
      await flush()

      expect(route.query).toStrictEqual({ 'filter[difficulty]': 'easy' })
      expect(wrapper.vm.model.page).toBeNull()
    })

    test('the written URL opens the same results', async () => {
      const first = await mountView({ propsData: recipes })
      await first.flush()
      setFilter(first.wrapper, 'easy')
      await first.flush()

      const reloaded = await mountView({
        propsData: recipes,
        query: { ...first.route.query },
      })
      await reloaded.flush()

      expect(reloaded.wrapper.vm.model.filter).toStrictEqual({
        difficulty: 'easy',
      })
      expect(nodeIds(reloaded.wrapper)).toStrictEqual(easyRecipes)
    })

    test('a sort the view does not expose is not added', async () => {
      // The recipes view sorts by node ID last, and doesn't expose that sort.
      const { wrapper, router, flush } = await mountView({ propsData: recipes })
      await flush()

      wrapper.vm.model.sort = 'nid'
      await flush()

      expect(router.replace).not.toHaveBeenCalled()
    })

    test('a sort the view exposes is written, sent to Drupal and sorts the results', async () => {
      const { wrapper, route, requests, flush } = await mountView({
        propsData: recipes,
      })
      await flush()

      wrapper.vm.model.sort = 'title'
      await flush()

      expect(route.query).toStrictEqual({ sort: 'title' })
      expect(requests()[1]).toStrictEqual({ search: byTitle, status: 200 })
      expect(nodeIds(wrapper)).toStrictEqual(allByTitle)
    })

    test('a sort keeps the filter, and the filter keeps the sort', async () => {
      const { wrapper, route, requests, flush } = await mountView({
        propsData: recipes,
        query: { sort: 'title' },
      })
      await flush()
      expect(requests()).toStrictEqual([{ search: byTitle, status: 200 }])

      setFilter(wrapper, 'easy')
      await flush()

      expect(route.query).toStrictEqual({
        'filter[difficulty]': 'easy',
        sort: 'title',
      })
      expect(requests()[1]).toStrictEqual({
        search: `${easy}&${byTitle}`,
        status: 200,
      })
      expect(nodeIds(wrapper)).toStrictEqual(easyByTitle)
    })

    describe('with the route setting off', () => {
      test("in the view's settings, the URL is left alone", async () => {
        const { wrapper, router, route, flush } = await mountView({
          propsData: { ...recipes, settings: { route: false } },
          query: { page: '1' },
        })
        await flush()

        setFilter(wrapper, 'easy')
        await flush()
        wrapper.vm.model.page = 1
        await flush()

        expect(router.replace).not.toHaveBeenCalled()
        expect(route.query).toStrictEqual({ page: '1' })
        expect(wrapper.vm.model).toMatchObject({
          filter: { difficulty: 'easy' },
          page: 1,
        })
      })

      test("a URL emptied elsewhere keeps the view's own values", async () => {
        const { wrapper, setQuery, flush } = await mountView({
          propsData: { ...recipes, settings: { route: false } },
        })
        await flush()
        setFilter(wrapper, 'easy')
        await flush()
        wrapper.vm.model.page = 1
        await flush()

        setQuery({ 'filter[other]': 'x' })
        await flush()
        setQuery({})
        await flush()
        expect(wrapper.vm.model).toStrictEqual({
          filter: { difficulty: 'easy' },
          page: 1,
          sort: null,
        })
      })

      test('in the Nuxt config, the URL is left alone', async () => {
        const { wrapper, router, flush } = await mountView({
          propsData: recipes,
          settings: { views: { route: false } },
        })
        await flush()

        setFilter(wrapper, 'easy')
        await flush()

        expect(router.replace).not.toHaveBeenCalled()
        expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      })

      test("a view's own setting wins over the Nuxt config", async () => {
        const { wrapper, route, flush } = await mountView({
          propsData: { ...recipes, settings: { route: true } },
          settings: { views: { route: false } },
        })
        await flush()

        setFilter(wrapper, 'easy')
        await flush()

        expect(route.query).toStrictEqual({ 'filter[difficulty]': 'easy' })
      })
    })
  })

  // A parent bound with v-model that changes only the page, in a new model
  // object, keeps the page: the filter is unchanged.
  describe('two views on one page', () => {
    // A parent rendering recipes page_1 twice. Both have the Difficulty
    // filter's identifier and pager 0, so Drupal would give them the same keys.
    const twice = {
      template:
        '<div><DruxtView v-bind="props" /><DruxtView v-bind="props" /></div>',
    }

    test('a filter one changes reaches the other', async () => {
      const { root, route, flush } = await mountView({
        propsData: recipes,
        parent: twice,
      })
      await flush()
      const [first, second] = root.findAllComponents({
        name: 'DruxtView',
      }).wrappers

      setFilter(first, 'easy')
      await flush()

      expect(route.query).toStrictEqual({ 'filter[difficulty]': 'easy' })
      expect(second.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
      expect(nodeIds(second)).toStrictEqual(easyRecipes)
    })

    test('a view with the route setting off keeps its own values', async () => {
      const { root, route, flush } = await mountView({
        propsData: recipes,
        parent: {
          template:
            '<div><DruxtView v-bind="props" /><DruxtView v-bind="props" :settings="{ route: false }" /></div>',
        },
      })
      await flush()
      const [first, second] = root.findAllComponents({
        name: 'DruxtView',
      }).wrappers
      second.vm.model.page = 1
      await flush()

      setFilter(first, 'easy')
      await flush()

      expect(route.query).toStrictEqual({ 'filter[difficulty]': 'easy' })
      expect(second.vm.model).toStrictEqual({ filter: {}, page: 1, sort: null })
    })

    test("two writes in flight at once keep each other's keys", async () => {
      // page_2 is page_1 with pager 1 and without an exposed filter. The two
      // views write different keys of the URL.
      const get = mockAxios.get.getMockImplementation()
      mockAxios.get.mockImplementation((url, config) =>
        get(url.replace('/page_2', '/page_1'), config),
      )
      try {
        const { root, route, router, flush } = await mountView({
          propsData: recipes,
          parent: {
            template:
              '<div><DruxtView v-bind="props" /><DruxtView v-bind="props" :display-id="second" /></div>',
            data: () => ({ second: 'page_1' }),
          },
        })
        await flush()
        const [first, second] = root.findAllComponents({
          name: 'DruxtView',
        }).wrappers
        const filters =
          first.vm.view.data.attributes.display.default.display_options.filters
        const id = Object.keys(filters).find((key) => filters[key].exposed)
        Vue.set(first.vm.view.data.attributes.display, 'page_2', {
          display_options: {
            filters: { [id]: { exposed: false } },
            pager: { options: { id: 1 } },
          },
        })
        root.vm.second = 'page_2'
        await flush()
        expect(second.vm.filterKeys).toStrictEqual([])
        expect(second.vm.pagerId).toBe(1)

        // Each navigation is held back, as an async guard holds it, and only
        // the newest commits.
        const pending = []
        router.replace.mockImplementation(
          ({ query: to }) =>
            new Promise((resolve) => {
              pending.push(() => {
                route.query = to
                resolve()
              })
            }),
        )

        setFilter(first, 'easy')
        await Vue.nextTick()
        second.vm.model.page = 1
        await Vue.nextTick()
        pending[pending.length - 1]()
        await flush()

        expect(route.query).toStrictEqual({
          'filter[difficulty]': 'easy',
          page: '0,1',
        })
        expect(first.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
        expect(second.vm.model.page).toBe(1)
      } finally {
        mockAxios.get.mockImplementation(get)
      }
    })
  })

  test('a display change takes what the new display owns of the URL', async () => {
    // page_2 is page_1 with pager 1, as a second page display can be.
    const get = mockAxios.get.getMockImplementation()
    const urls = []
    mockAxios.get.mockImplementation((url, config) => {
      if (!decodeURIComponent(url).includes('/jsonapi/views/recipes/page_2'))
        return get(url, config)
      urls.push(decodeURIComponent(url))
      return get(url.replace('/page_2', '/page_1'), config)
    })
    try {
      const { root, wrapper, flush } = await mountView({
        propsData: recipes,
        query: { page: '3,2' },
      })
      await flush()
      expect(wrapper.vm.model.page).toBe(3)

      Vue.set(wrapper.vm.view.data.attributes.display, 'page_2', {
        display_options: { pager: { options: { id: 1 } } },
      })
      root.vm.props = { ...recipes, displayId: 'page_2' }
      await flush()

      expect(wrapper.vm.pagerId).toBe(1)
      expect(wrapper.vm.model.page).toBe(2)
      expect(urls[urls.length - 1]).toContain('page=0,2')
    } finally {
      mockAxios.get.mockImplementation(get)
    }
  })

  test('a URL that changes while results load is fetched for, and its results shown', async () => {
    const { wrapper, route, flush, requests } = await mountView({
      propsData: recipes,
    })
    await flush()

    // The request for the easy recipes waits until the URL has moved on.
    const get = mockAxios.get.getMockImplementation()
    let release
    const held = new Promise((resolve) => {
      release = resolve
    })
    let sent
    const asked = new Promise((resolve) => {
      sent = resolve
    })
    mockAxios.get.mockImplementation(async (url, config) => {
      if (decodeURIComponent(url).includes('views-filter[difficulty]=easy')) {
        sent()
        await held
      }
      return get(url, config)
    })
    try {
      setFilter(wrapper, 'easy')
      await asked
      // Another link, or the back button, asks for the medium ones.
      route.query = { 'filter[difficulty]': 'medium' }
      await Vue.nextTick()
      release()
      await flush()

      expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'medium' })
      expect(
        requests()
          .map(({ search }) => decodeURIComponent(search))
          .filter((search) => search.includes('difficulty')),
      ).toStrictEqual([
        'views-filter[difficulty]=easy',
        'views-filter[difficulty]=medium',
      ])
      expect(nodeIds(wrapper)).toStrictEqual(mediumFirstPage)
    } finally {
      mockAxios.get.mockImplementation(get)
    }
  })

  test('a change made after the results arrive, while Nuxt still holds the fetch, is fetched for', async () => {
    const { wrapper, route, flush } = await mountView({ propsData: recipes })
    await flush()

    fetchDelay = 40
    try {
      setFilter(wrapper, 'easy')
      // The easy recipes arrive, and Nuxt holds the fetch for its delay.
      await new Promise((resolve) => setTimeout(resolve, 15))
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      expect(wrapper.vm.$fetchState.pending).toBe(true)

      // A second change in that time, as from a select stepped through by keyboard.
      setFilter(wrapper, 'medium')
      await flush()
      expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'medium' })
      expect(nodeIds(wrapper)).toStrictEqual(mediumFirstPage)

      // The same for a link that changes the URL, such as the pager's.
      route.query = { 'filter[difficulty]': 'medium', page: '1' }
      await new Promise((resolve) => setTimeout(resolve, 15))
      route.query = { 'filter[difficulty]': 'easy' }
      await flush()
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    } finally {
      fetchDelay = 0
    }
  })

  test('clearing a filter while its URL write is pending leaves the URL clear', async () => {
    const { wrapper, route, router, flush } = await mountView({
      propsData: recipes,
    })
    await flush()
    // Each navigation is delayed, as an async guard delays it. The newest one
    // commits, since Vue Router cancels a pending one for a newer one.
    const pending = []
    router.replace.mockImplementation(
      ({ query: to }) =>
        new Promise((resolve) => {
          pending.push(() => {
            route.query = to
            resolve()
          })
        }),
    )

    setFilter(wrapper, 'easy')
    await flush()
    setFilter(wrapper, undefined)
    await flush()
    pending[pending.length - 1]()
    await flush()

    expect(route.query).toStrictEqual({})
  })

  test('a write that a committed navigation overtook leaves no query behind', async () => {
    const { wrapper, route, router, flush } = await mountView({
      propsData: recipes,
      query: { utm: 'old' },
    })
    await flush()
    // Each navigation is held back, as an async guard holds it.
    const pending = []
    router.replace.mockImplementation(
      ({ query: to }) =>
        new Promise((resolve) => {
          pending.push(() => {
            route.query = to
            resolve()
          })
        }),
    )

    setFilter(wrapper, 'easy')
    await flush()
    // Another link commits while the write is held.
    route.query = { utm: 'new' }
    await flush()
    setFilter(wrapper, 'medium')
    await flush()

    const calls = router.replace.mock.calls
    expect(calls[calls.length - 1][0].query).toStrictEqual({
      utm: 'new',
      'filter[difficulty]': 'medium',
    })
  })

  test('a view leaves the keys it does not own', async () => {
    // Another view's filter, and a sort recipes does not expose.
    const { wrapper, route, requests, flush } = await mountView({
      propsData: recipes,
      query: { 'filter[other]': 'x', sort: 'nid' },
    })
    await flush()

    // Neither goes to Drupal.
    expect(requests()).toStrictEqual([{ search: '', status: 200 }])

    setFilter(wrapper, 'easy')
    await flush()

    expect(route.query).toStrictEqual({
      'filter[difficulty]': 'easy',
      'filter[other]': 'x',
      sort: 'nid',
    })
    expect(requests()[1]).toStrictEqual({ search: easy, status: 200 })
  })

  test('a parent changing the page alone keeps the filter and the page', async () => {
    const { root, requests, flush } = await mountView({
      propsData: recipes,
      parent: {
        template:
          '<DruxtView v-model="model" v-bind="props" @input="onInput" />',
        data: () => ({ model: undefined }),
      },
    })
    await flush()

    root.vm.model = { filter: { difficulty: 'medium' }, page: null, sort: null }
    await flush()
    root.vm.model = { ...root.vm.model, page: 1 }
    await flush()

    expect(requests().slice(1)).toStrictEqual([
      { search: medium, status: 200 },
      { search: `page=1&${medium}`, status: 200 },
    ])
    expect(root.findComponent({ name: 'DruxtView' }).vm.model.page).toBe(1)
  })

  test('a parent binding DruxtViewsFilters with v-model', async () => {
    const view = drupal.handle(
      'GET',
      `/en/jsonapi/view/view?filter${encodeURIComponent('[drupal_internal__id]')}=recipes`,
    )
    const filter =
      view.body.data[0].attributes.display.default.display_options.filters
        .field_difficulty_value

    const { root, inputs, flush } = await mountView({
      propsData: { filters: [filter] },
      parent: {
        template:
          '<DruxtViewsFilters v-model="model" v-bind="props" @input="onInput" />',
        data: () => ({ model: {} }),
      },
      components: { DruxtViewsFilterFieldDifficultyValue },
    })
    await flush()

    await root.setData({ model: { difficulty: 'easy' } })
    await flush()

    // The parent set the value, so it does not hear it back.
    expect(inputs).toStrictEqual([])
    // The value reached the control of the filter it belongs to.
    expect(root.find('[data-test=difficulty]').element.value).toBe('easy')
  })

  describe('opening a view', () => {
    test('a page the URL spells with trailing first pages is not rewritten', async () => {
      // recipes with pager 1, which reads its page from the second place.
      const get = mockAxios.get.getMockImplementation()
      mockAxios.get.mockImplementation(async (url, config) => {
        const res = await get(url, config)
        if (!decodeURIComponent(url).includes('/jsonapi/view/view?')) return res
        const data = JSON.parse(JSON.stringify(res.data))
        for (const display of Object.values(data.data[0].attributes.display)) {
          const pager = (display.display_options || {}).pager
          if (pager) pager.options = { ...(pager.options || {}), id: 1 }
        }
        return { ...res, data }
      })
      try {
        const { wrapper, router, flush } = await mountView({
          propsData: recipes,
          query: { page: '0,1,0' },
        })
        await flush()

        expect(wrapper.vm.pagerId).toBe(1)
        expect(wrapper.vm.model.page).toBe(1)
        expect(router.replace).not.toHaveBeenCalled()
      } finally {
        mockAxios.get.mockImplementation(get)
      }
    })

    test('a filter a parent binds is kept when the URL has none', async () => {
      const { root, wrapper, requests, flush } = await mountView({
        propsData: recipes,
        parent: {
          template: '<DruxtView v-model="model" v-bind="props" />',
          data: () => ({
            model: { filter: { difficulty: 'easy' }, page: null, sort: null },
          }),
        },
      })
      await flush()

      expect(requests()).toStrictEqual([{ search: easy, status: 200 }])
      expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
      expect(root.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
    })

    test('a filter a parent binds stays through URL changes that never held it', async () => {
      const { root, wrapper, requests, setQuery, flush } = await mountView({
        propsData: recipes,
        query: { utm: 'x' },
        parent: {
          template: '<DruxtView v-model="model" v-bind="props" />',
          data: () => ({
            model: { filter: { difficulty: 'easy' }, page: null, sort: null },
          }),
        },
      })
      await flush()

      // A key the view doesn't own, then its page.
      setQuery({ utm: 'y' })
      await flush()
      setQuery({ utm: 'y', page: '1' })
      await flush()

      expect(requests()).toStrictEqual([
        { search: easy, status: 200 },
        { search: `page=1&${easy}`, status: 200 },
      ])
      expect(wrapper.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
      expect(root.vm.model.filter).toStrictEqual({ difficulty: 'easy' })
    })

    test('a filter a parent binds stays through a display change', async () => {
      const get = mockAxios.get.getMockImplementation()
      const urls = []
      mockAxios.get.mockImplementation((url, config) => {
        if (!decodeURIComponent(url).includes('/jsonapi/views/recipes/page_2'))
          return get(url, config)
        urls.push(decodeURIComponent(url))
        return get(url.replace('/page_2', '/page_1'), config)
      })
      try {
        const { root, wrapper, flush } = await mountView({
          propsData: recipes,
          query: { page: '3,2' },
          parent: {
            template: '<DruxtView v-model="model" v-bind="props" />',
            data: () => ({
              model: { filter: { difficulty: 'easy' }, page: null, sort: null },
            }),
          },
        })
        await flush()

        Vue.set(wrapper.vm.view.data.attributes.display, 'page_2', {
          display_options: { pager: { options: { id: 1 } } },
        })
        root.vm.props = { ...recipes, displayId: 'page_2' }
        await flush()

        expect(wrapper.vm.model).toMatchObject({
          filter: { difficulty: 'easy' },
          page: 2,
        })
        expect(urls[urls.length - 1]).toContain('page=0,2')
        expect(urls[urls.length - 1]).toContain('views-filter[difficulty]=easy')
      } finally {
        mockAxios.get.mockImplementation(get)
      }
    })

    test('with the route setting off, a display change opens at its own page in the URL', async () => {
      // page_2 is page_1 with pager 1, as in 'a display change takes what the
      // new display owns of the URL'.
      const get = mockAxios.get.getMockImplementation()
      const urls = []
      mockAxios.get.mockImplementation((url, config) => {
        if (!decodeURIComponent(url).includes('/jsonapi/views/recipes/page_2'))
          return get(url, config)
        urls.push(decodeURIComponent(url))
        return get(url.replace('/page_2', '/page_1'), config)
      })
      try {
        const { root, wrapper, router, flush } = await mountView({
          propsData: { ...recipes, settings: { route: false } },
          query: { page: '3,2' },
        })
        await flush()
        expect(wrapper.vm.model.page).toBe(3)

        Vue.set(wrapper.vm.view.data.attributes.display, 'page_2', {
          display_options: { pager: { options: { id: 1 } } },
        })
        root.vm.props = {
          ...recipes,
          displayId: 'page_2',
          settings: { route: false },
        }
        await flush()

        expect(wrapper.vm.model.page).toBe(2)
        expect(urls[urls.length - 1]).toContain('page=0,2')
        expect(router.replace).not.toHaveBeenCalled()
      } finally {
        mockAxios.get.mockImplementation(get)
      }
    })

    test('a filter the URL drops while the view loads is not kept', async () => {
      const get = mockAxios.get.getMockImplementation()
      let release
      const held = new Promise((resolve) => {
        release = resolve
      })
      let sent
      const asked = new Promise((resolve) => {
        sent = resolve
      })
      mockAxios.get.mockImplementation(async (url, config) => {
        if (decodeURIComponent(url).includes('/jsonapi/view/view?')) {
          sent()
          await held
        }
        return get(url, config)
      })
      try {
        const { wrapper, route, requests, flush } = await mountView({
          propsData: recipes,
          query: { 'filter[difficulty]': 'easy', utm: 'x' },
        })
        await asked
        // Another link drops the filter before the view's configuration loads.
        route.query = { utm: 'x' }
        await Vue.nextTick()
        release()
        await flush()

        expect(requests()).toStrictEqual([{ search: '', status: 200 }])
        expect(wrapper.vm.model.filter).toStrictEqual({})
      } finally {
        mockAxios.get.mockImplementation(get)
      }
    })

    test("with the route setting off, a parent's change during the first request leaves the URL alone", async () => {
      const get = mockAxios.get.getMockImplementation()
      let release
      const held = new Promise((resolve) => {
        release = resolve
      })
      let sent
      const asked = new Promise((resolve) => {
        sent = resolve
      })
      mockAxios.get.mockImplementation(async (url, config) => {
        if (
          resultsPath.test(new URL(url, 'http://x').pathname) &&
          !decodeURIComponent(url).includes('difficulty')
        ) {
          sent()
          await held
        }
        return get(url, config)
      })
      try {
        const { root, router, flush } = await mountView({
          propsData: { ...recipes, settings: { route: false } },
          parent: {
            template: '<DruxtView v-model="model" v-bind="props" />',
            data: () => ({ model: undefined }),
          },
        })
        await asked
        root.vm.model = {
          filter: { difficulty: 'easy' },
          page: null,
          sort: null,
        }
        await Vue.nextTick()
        release()
        await flush()

        expect(router.replace).not.toHaveBeenCalled()
      } finally {
        mockAxios.get.mockImplementation(get)
      }
    })
  })
})
