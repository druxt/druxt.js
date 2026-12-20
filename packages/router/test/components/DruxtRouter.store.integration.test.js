import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import mockAxios from 'axios'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtRouter, DruxtRouterStore } from '../../src'
import DruxtRouterComponent from '../../src/components/DruxtRouter.vue'
import DruxtModule from 'druxt/dist/components/DruxtModule.vue'

const { baseUrl, drupal } = require('../../../../test/drupal')
const {
  NuxtFetch,
  holdFetchDelay,
  settle,
} = require('../../../../test/nuxt-fetch')

// A mounted DruxtRouter follows a flush of its route (#1115), against the
// mock's front page.

const lookups = () =>
  drupal.requests().filter(({ path }) => /\/router\/translate-path$/.test(path))
    .length

const mountRouter = async ({ value, path } = {}) => {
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

  const root = mount(
    {
      data: () => ({ value, path }),
      // v-model only for a test that gives the module its data, and the path
      // prop only for a test that changes it.
      template: `<div><DruxtRouter ref="router" ${value ? 'v-model="value"' : ''} ${path ? ':path="path"' : ''} /></div>`,
    },
    {
      localVue,
      mocks: {
        $druxt: { settings: { router: {} } },
        $nuxt: { context: { isDev: false } },
        $redirect: () => {},
        $route: { fullPath: '/', meta: {}, path: '/', query: {} },
      },
      store,
      stubs: ['DruxtDebug', 'DruxtEntity'],
    },
  )
  await settle(localVue)

  return { localVue, store, root, router: root.vm.$refs.router }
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

  test('a new path while the route resolves again resolves the new path', async () => {
    const { localVue, store, root, router } = await mountRouter({ path: '/' })
    const { entered, release } = mockAxios.__hold(/\/router\/translate-path/)
    try {
      store.dispatch('druxt/clearCache')
      await entered
      // The path watcher's fetch joins the one already running for '/'.
      root.vm.path = '/en/recipes'
      await localVue.nextTick()
    } finally {
      release()
    }
    await settle(localVue)

    expect(router.model).toBe(store.state.druxtRouter.routes['/en/recipes'])
    expect(router.model.resolvedPath).toBe('/en/recipes')
  })

  test('a fetch for the old path leaves the route shown as it was', async () => {
    const { localVue, store, root, router } = await mountRouter({ path: '/' })
    const shown = router.model
    const old = mockAxios.__hold(/\/router\/translate-path/)
    let next
    try {
      store.dispatch('druxt/clearCache')
      await old.entered
      root.vm.path = '/en/recipes'
      await localVue.nextTick()
      next = mockAxios.__hold(/\/router\/translate-path/)
      old.release()
      // The fetch for '/' has settled, and the mock is delaying the one for the new path.
      await next.entered
      expect(router.model).toBe(shown)
    } finally {
      old.release()
      if (next) next.release()
    }
    await settle(localVue)

    expect(router.model.resolvedPath).toBe('/en/recipes')
  })

  test('a path that changes and changes back while its route loads shows that route', async () => {
    const { localVue, root, router } = await mountRouter({
      path: '/en/articles',
    })
    expect(router.model.resolvedPath).not.toBe('/en/node')
    const request = mockAxios.__hold(/\/router\/translate-path/)
    const delay = holdFetchDelay()
    try {
      root.vm.path = '/'
      await request.entered
      root.vm.path = '/en/recipes'
      await localVue.nextTick()
      // The answer for '/' arrives while the router shows '/en/recipes', so it is dropped.
      request.release()
      await delay.entered
      root.vm.path = '/'
      await localVue.nextTick()
    } finally {
      request.release()
      delay.release()
    }
    await settle(localVue)

    expect(router.model.resolvedPath).toBe('/en/node')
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

  test('a fetch whose wrapper fails to load is not retried', async () => {
    const wrapper = jest
      .spyOn(DruxtModule.methods, 'getWrapperData')
      .mockRejectedValue(new Error('Wrapper failed to load'))
    const fetches = jest.spyOn(DruxtRouterComponent.druxt, 'fetchConfig')
    try {
      await mountRouter()
      expect(fetches).toHaveBeenCalledTimes(1)
    } finally {
      wrapper.mockRestore()
      fetches.mockRestore()
    }
  })

  test('a route given by v-model resolves nothing after a flush', async () => {
    const { localVue, store } = await mountRouter({
      value: { resolvedPath: '/en/node', isHomePath: true },
    })
    const before = lookups()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(lookups()).toBe(before)
  })
})
