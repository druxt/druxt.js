import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import mockAxios from 'axios'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtRouter, DruxtRouterStore } from '../../src'
import DruxtRouterComponent from '../../src/components/DruxtRouter.vue'

const { baseUrl, drupal } = require('../../../../test/drupal')
const { NuxtFetch, holdFetchDelay, settle } = require('../../../../test/nuxt-fetch')

// A mounted DruxtRouter follows a flush of its route (#1115), against the
// mock's front page.

const lookups = () => drupal.requests().filter(({ path }) => /\/router\/translate-path$/.test(path)).length

const mountRouter = async ({ value } = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.mixin(NuxtFetch)
  for (const component of [DruxtRouterComponent, DruxtWrapper]) {
    localVue.component(component.name, component)
  }

  const store = new Vuex.Store()
  DruxtStore({ store })
  store.$druxt = new DruxtClient(baseUrl)
  DruxtRouterStore({ store })
  store.$druxtRouter = () => new DruxtRouter(baseUrl, {})
  store.app = { context: { error: () => {}, isStatic: false }, store }

  const root = mount({
    data: () => ({ value }),
    // v-model only for a test that gives the module its data.
    template: `<div><DruxtRouter ref="router" ${value ? 'v-model="value"' : ''} /></div>`,
  }, {
    localVue,
    mocks: {
      $druxt: { settings: { router: {} } },
      $nuxt: { context: { isDev: false } },
      $redirect: () => {},
      $route: { fullPath: '/', meta: {}, path: '/', query: {} },
    },
    store,
    stubs: ['DruxtDebug', 'DruxtEntity'],
  })
  await settle(localVue)

  return { localVue, store, router: root.vm.$refs.router }
}

describe('DruxtRouter follows the store', () => {
  test('clearCache resolves the route again', async () => {
    const { localVue, store, router } = await mountRouter()
    const { resolvedPath } = router.model
    expect(resolvedPath).toBeTruthy()
    const before = lookups()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(lookups()).toBe(before + 1)
    expect(router.model.resolvedPath).toBe(resolvedPath)
    expect(store.state.druxtRouter.routes['/']).toBe(router.model)
  })

  test('the route stays while it resolves again', async () => {
    const { localVue, store, router } = await mountRouter()
    const route = JSON.parse(JSON.stringify(router.model))
    // Held before the mock answers, so the router has nothing new to show yet.
    const { entered, release } = mockAxios.__hold(/\/router\/translate-path/)
    try {
      store.dispatch('druxt/clearCache')
      await entered
      expect(router.model).toEqual(route)
    } finally {
      release()
    }
    await settle(localVue)
    expect(router.model).toBe(store.state.druxtRouter.routes['/'])
  })

  test('a second clearCache while the route resolves again resolves it once more', async () => {
    const { localVue, store, router } = await mountRouter()
    const before = lookups()
    const { entered, release } = mockAxios.__hold(/\/router\/translate-path/)
    try {
      store.dispatch('druxt/clearCache')
      await entered
      // The held request started before this flush, so the store won't keep its answer.
      store.dispatch('druxt/clearCache')
    } finally {
      release()
    }
    await settle(localVue)

    expect(lookups()).toBe(before + 2)
    expect(store.state.druxtRouter.routes['/']).toBeTruthy()
    expect(router.model).toBe(store.state.druxtRouter.routes['/'])
  })

  test('a route stored again during a running fetch is the one shown', async () => {
    const { localVue, store, router } = await mountRouter()
    const { entered, release } = holdFetchDelay()
    try {
      router.$fetch()
      await entered
      store.dispatch('druxt/clearCache')
      await localVue.nextTick()
      // Another component resolves the same path before this fetch settles.
      await store.dispatch('druxtRouter/getRoute', '/')
    } finally {
      release()
    }
    await settle(localVue)

    expect(router.model).toBe(store.state.druxtRouter.routes['/'])
  })

  test('a route given by v-model resolves nothing after a flush', async () => {
    const { localVue, store } = await mountRouter({ value: { resolvedPath: '/en/node', isHomePath: true } })
    const before = lookups()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(lookups()).toBe(before)
  })
})
