import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import mockAxios from 'axios'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtRouter, DruxtRouterStore } from '../../../router/src'
import DruxtBreadcrumb from '../../src/components/DruxtBreadcrumb.vue'

const { baseUrl, drupal } = require('../../../../test/drupal')
const { NuxtFetch, settle } = require('../../../../test/nuxt-fetch')

// A mounted DruxtBreadcrumb follows a flush of its routes (#1115), against a
// mock recipe page.

const path = '/en/recipes/deep-mediterranean-quiche'
const lookups = () =>
  drupal.requests().filter(({ path }) => /\/router\/translate-path$/.test(path))
    .length

const mountBreadcrumb = async ({ value } = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.mixin(NuxtFetch)
  for (const component of [DruxtBreadcrumb, DruxtWrapper]) {
    localVue.component(component.name, component)
  }

  const store = new Vuex.Store()
  DruxtStore({ store })
  store.$druxt = new DruxtClient(baseUrl)
  DruxtRouterStore({ store })
  store.$druxtRouter = () => new DruxtRouter(baseUrl, {})
  store.app = { context: { error: () => {}, isStatic: false }, store }

  // The page's own route, as the router middleware leaves it.
  await store.dispatch('druxtRouter/get', path)

  const root = mount(
    {
      data: () => ({ value }),
      // v-model only for a test that gives the module its data.
      template: `<div><DruxtBreadcrumb ref="crumbs" ${value ? 'v-model="value"' : ''} /></div>`,
    },
    {
      localVue,
      mocks: {
        $druxt: { settings: {} },
        $nuxt: { context: { isDev: false } },
        $route: { fullPath: path, meta: {}, path, query: {} },
      },
      store,
      stubs: ['DruxtDebug', 'NuxtLink'],
    },
  )
  await settle(localVue)

  return { localVue, store, crumbs: root.vm.$refs.crumbs }
}

const texts = (model) => (model || []).map(({ text }) => text)

describe('DruxtBreadcrumb follows the store', () => {
  test('clearCache fetches the crumbs again', async () => {
    const { localVue, store, crumbs } = await mountBreadcrumb()
    const items = texts(crumbs.model)
    expect(items).toContain('Deep mediterranean quiche')
    const before = lookups()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(lookups()).toBeGreaterThan(before)
    expect(texts(crumbs.model)).toStrictEqual(items)
  })

  test('the crumbs stay while they are fetched again', async () => {
    const { localVue, store, crumbs } = await mountBreadcrumb()
    const items = texts(crumbs.model)
    // Held before the mock answers, so the breadcrumb has nothing new to show yet.
    const { entered, release } = mockAxios.__hold(/\/router\/translate-path/)
    try {
      store.dispatch('druxt/clearCache')
      await entered
      expect(texts(crumbs.model)).toStrictEqual(items)
    } finally {
      release()
    }
    await settle(localVue)
    expect(texts(crumbs.model)).toStrictEqual(items)
  })

  test('crumbs given by v-model fetch nothing after a flush', async () => {
    const { localVue, store } = await mountBreadcrumb({
      value: [{ text: 'Given' }],
    })
    const before = lookups()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(lookups()).toBe(before)
  })
})
