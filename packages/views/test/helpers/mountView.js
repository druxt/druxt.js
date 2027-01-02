import { createLocalVue, mount } from '@vue/test-utils'
import mockAxios from 'jest-mock-axios'
import VueRouter from 'vue-router'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtViewsStore } from '../../src'
import DruxtRouterView from '../../src/components/DruxtRouterView.vue'
import DruxtView from '../../src/components/DruxtView.vue'
import DruxtViewsFilter from '../../src/components/DruxtViewsFilter.vue'
import DruxtViewsFilters from '../../src/components/DruxtViewsFilters.vue'
import DruxtViewsPager from '../../src/components/DruxtViewsPager.vue'
import DruxtViewsSorts from '../../src/components/DruxtViewsSorts.vue'
import { stringifyQuery } from '../../src/nuxt/stringifyQuery'

const { baseUrl, drupal } = require('../../../../test/drupal')
const {
  NuxtFetch,
  setHydration,
  settle,
} = require('../../../../test/nuxt-fetch')

// The recipes view, as Umami lists it at /recipes. The views-recipes-difficulty
// overlay exposes its Difficulty field as a filter and lists four to a page.
export const recipes = { displayId: 'page_1', viewId: 'recipes' }

// Umami's recipes by node ID, newest first: nodes 3, 4, 5 and 9 are easy, the
// rest medium.
export const allFirstPage = [10, 9, 8, 7]
export const easyRecipes = [9, 5, 4, 3]
export const mediumFirstPage = [10, 8, 7, 6]

/**
 * The query of each results request Drupal has had, decoded, oldest first.
 *
 * @return {string[]} The queries, without the leading `?`.
 */
export const resultsQueries = () =>
  drupal
    .requests()
    .filter(({ path }) => /\/jsonapi\/views\/recipes\/page_1$/.test(path))
    .map(({ search }) => decodeURIComponent(search.replace(/^\?/, '')))

/**
 * The recipes view's configuration, as Drupal sends it, in a copy a test can
 * change.
 *
 * @return {object} The `view--view` resource.
 */
export const viewConfig = () =>
  JSON.parse(
    JSON.stringify(
      drupal.handle(
        'GET',
        `/en/jsonapi/view/view?filter${encodeURIComponent('[drupal_internal__id]')}=recipes`,
      ).body.data[0],
    ),
  )

let restoreGet

/**
 * Answers GET requests in place of the mock, until `restoreRequests()`.
 *
 * @param {Function} answer - Takes the decoded URL and a function that asks the mock for a URL. Returns a response, or nothing to let the mock answer.
 */
export const answerRequests = (answer) => {
  const get = mockAxios.get.getMockImplementation()
  restoreGet = restoreGet || (() => mockAxios.get.mockImplementation(get))
  mockAxios.get.mockImplementation(
    (url, config) =>
      answer(decodeURIComponent(url), (to) => get(to, config)) ||
      get(url, config),
  )
}

/**
 * Lets the mock answer every request again.
 */
export const restoreRequests = () => {
  if (restoreGet) restoreGet()
  restoreGet = undefined
}

/**
 * An answer Drupal gives when it refuses a request.
 *
 * @return {Promise} The rejected request.
 */
export const refused = () => {
  const err = new Error('Request failed with status code 403')
  err.response = {
    status: 403,
    statusText: 'Forbidden',
    data: { errors: [{ status: '403', title: 'Forbidden' }] },
  }
  return Promise.reject(err)
}

/**
 * Mounts a page of a site that renders a DruxtView, with the package's own
 * components, a store and Vue Router, against the mock.
 *
 * @param {object} [options] - The mount options.
 * @param {string} [options.url] - The URL the page opens at.
 * @param {object} [options.page] - The page component. It gets `view`, the recipes view's props, in its data.
 * @param {object} [options.components] - The site's components, by name.
 * @param {object} [options.settings] - The `druxt.settings` of the Nuxt config.
 * @param {object} [options.hydrate] - The `store` and the view's `data` of a page the server rendered. The view then mounts with them and doesn't fetch.
 * @param {boolean} [options.isStatic] - Whether `nuxt generate` built the page.
 * @param {boolean} [options.isDev] - Whether the site runs in development.
 * @return {Promise<object>} The page's `root` wrapper, its `store`, `router` and `views`, and `flush` to wait for its fetches.
 */
export const mountPage = async ({
  url = '/recipes',
  page = { template: '<DruxtView v-bind="view" />' },
  components = {},
  settings = {},
  hydrate,
  isStatic = false,
  isDev = false,
} = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.use(VueRouter)
  localVue.mixin(NuxtFetch)
  for (const component of [
    DruxtRouterView,
    DruxtView,
    DruxtViewsFilter,
    DruxtViewsFilters,
    DruxtViewsPager,
    DruxtViewsSorts,
    DruxtWrapper,
  ]) {
    localVue.component(component.name || 'DruxtRouterView', component)
  }
  localVue.component('NuxtLink', {
    extends: localVue.component('RouterLink'),
  })
  // A row that shows where it is, and the attributes it gets.
  localVue.component('DruxtEntity', {
    props: { langcode: String, mode: String, type: String, uuid: String },
    render: (h) => h('article'),
  })
  for (const [name, component] of Object.entries(components)) {
    localVue.component(name, component)
  }

  const store = hydrate ? hydrate.store : new Vuex.Store()
  if (!hydrate) {
    DruxtStore({ store })
    store.$druxt = new DruxtClient(baseUrl)
    DruxtViewsStore({ store })
  }
  store.app = { context: { error: () => {}, isStatic }, store }
  // The payload holds copies, never the store's own objects.
  if (hydrate) {
    const data = JSON.stringify(hydrate.data)
    setHydration((vm) =>
      vm.$options.name === 'DruxtView' ? JSON.parse(data) : undefined,
    )
  }

  // As Nuxt sets the router up, with the query string this package's module
  // gives it.
  const router = new VueRouter({
    mode: 'abstract',
    routes: [
      { path: '/recipes', meta: { langcode: 'en' } },
      { path: '/about', meta: { langcode: 'en' } },
    ],
    stringifyQuery,
  })
  await router.push(url)

  let root
  try {
    root = mount(
      {
        ...page,
        data: () => ({ view: recipes, ...(page.data ? page.data() : {}) }),
      },
      {
        localVue,
        mocks: {
          $druxt: { settings },
          $nuxt: { context: { isDev } },
        },
        router,
        store,
        stubs: ['DruxtDebug', 'DruxtDevelTemplate'],
      },
    )
    await settle(localVue)
  } finally {
    setHydration(null)
  }

  return {
    root,
    router,
    store,
    flush: () => settle(localVue),
    get views() {
      return root.findAllComponents({ name: 'DruxtView' }).wrappers
    },
  }
}

/**
 * Renders a page as the server does, and mounts it again from its payload as
 * the browser does.
 *
 * @param {object} [server] - The mount options on the server.
 * @param {object} [browser] - The mount options that differ in the browser.
 * @param {Function} [between] - Takes the page's `store`, after the server renders and before the browser mounts.
 * @return {Promise<object>} The page in the browser.
 */
export const hydratePage = async (
  server = {},
  browser = {},
  between = () => {},
) => {
  const { root, store, views } = await mountPage(server)
  const { component, model, resource, view } = views[0].vm.$data
  root.destroy()
  between({ store })
  return mountPage({
    ...server,
    ...browser,
    hydrate: { store, data: { component, model, resource, view } },
  })
}

/**
 * The node IDs of the rows a view shows.
 *
 * @param {object} view - The DruxtView wrapper.
 * @return {number[]} The node IDs.
 */
export const nodeIds = (view) =>
  view.vm.results.map((result) => result.attributes.drupal_internal__nid)
