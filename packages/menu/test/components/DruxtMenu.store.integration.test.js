import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import mockAxios from 'axios'
import Vuex from 'vuex'

import { DruxtStore } from '../../../druxt/src'
import DruxtWrapper from '../../../druxt/src/components/DruxtWrapper.vue'
import { DruxtMenu, DruxtMenuStore } from '../../src'
import DruxtMenuComponent from '../../src/components/DruxtMenu.vue'

const { baseUrl, drupal } = require('../../../../test/drupal')
const { NuxtFetch, settle } = require('../../../../test/nuxt-fetch')

// A mounted DruxtMenu follows a flush of its menu (#1115), against the mock's
// main menu.

const menuRequests = () =>
  drupal.requests().filter(({ path }) => /\/menu_items\/main$/.test(path))
    .length

// Answers the main menu's requests with an error until the returned function is
// called.
const failMenu = () => {
  const get = mockAxios.get.getMockImplementation()
  mockAxios.get.mockImplementation((url, config) => {
    if (!/\/menu_items\/main(\?|$)/.test(url)) return get(url, config)
    const err = new Error('Request failed with status code 500')
    err.response = { status: 500, statusText: 'Internal Server Error' }
    return Promise.reject(err)
  })
  return () => mockAxios.get.mockImplementation(get)
}

// With `from`, the menu mounts on that store, as another menu on the site does.
const mountMenu = async ({ value, auth, from } = {}) => {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  localVue.mixin(NuxtFetch)
  for (const component of [DruxtMenuComponent, DruxtWrapper]) {
    localVue.component(component.name, component)
  }

  // The auth module's state, for a test that signs out.
  const store =
    from ||
    new Vuex.Store(
      auth
        ? {
            modules: {
              auth: {
                namespaced: true,
                state: () => ({ loggedIn: true }),
                mutations: {
                  SET: (state, value) => {
                    state.loggedIn = value
                  },
                },
              },
            },
          }
        : {},
    )
  if (!from) {
    DruxtStore({ store })
    store.$druxtMenu = new DruxtMenu(baseUrl, {
      menu: { jsonApiMenuItems: true },
    })
    DruxtMenuStore({ store })
    store.app = { context: { error: () => {}, isStatic: false }, store }
  }

  const root = mount(
    {
      data: () => ({ value }),
      // v-model only for a test that gives the menu its items.
      template: `<div><DruxtMenu ref="menu" ${value ? 'v-model="value"' : ''} name="main" /></div>`,
    },
    {
      localVue,
      mocks: {
        $druxt: { settings: {} },
        $nuxt: { context: { isDev: false } },
        $route: { meta: {}, path: '/' },
      },
      store,
      stubs: ['DruxtDebug', 'DruxtMenuItem'],
    },
  )
  await settle(localVue)

  return { localVue, store, menu: root.vm.$refs.menu }
}

const titles = (model) =>
  (model || []).map(({ entity }) => entity.attributes.title)

describe('DruxtMenu follows the store', () => {
  test('a mounted menu fetches once', async () => {
    const fetches = jest.spyOn(DruxtMenuComponent.druxt, 'fetchData')
    try {
      const before = menuRequests()
      const { menu } = await mountMenu()
      expect(titles(menu.model).length).toBeGreaterThan(0)
      expect(menuRequests()).toBe(before + 1)
      expect(fetches).toHaveBeenCalledTimes(1)
    } finally {
      fetches.mockRestore()
    }
  })

  test('clearCache fetches the menu again', async () => {
    const { localVue, store, menu } = await mountMenu()
    const items = titles(menu.model)
    expect(items.length).toBeGreaterThan(0)
    const before = menuRequests()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(menuRequests()).toBe(before + 1)
    expect(titles(menu.model)).toStrictEqual(items)
  })

  test('the menu keeps its items while it fetches again', async () => {
    const { localVue, store, menu } = await mountMenu()
    const items = titles(menu.model)
    const before = menuRequests()
    // Held before the mock answers, so the menu has nothing new to show yet.
    const { entered, release } = mockAxios.__hold(/\/menu_items\/main(\?|$)/)
    try {
      store.dispatch('druxt/clearCache')
      await entered
      expect(titles(menu.model)).toStrictEqual(items)
    } finally {
      release()
    }
    await settle(localVue)
    expect(menuRequests()).toBe(before + 1)
    expect(titles(menu.model)).toStrictEqual(items)
  })

  test('a menu given by v-model fetches nothing after a flush', async () => {
    const { localVue, store } = await mountMenu({ value: [] })
    const before = menuRequests()

    store.dispatch('druxt/clearCache')
    await settle(localVue)

    expect(menuRequests()).toBe(before)
  })

  test('a sign-out fetches the menu again', async () => {
    const { localVue, store, menu } = await mountMenu({ auth: true })
    const items = titles(menu.model)
    const before = menuRequests()

    store.commit('auth/SET', false)
    await settle(localVue)

    expect(menuRequests()).toBe(before + 1)
    expect(titles(menu.model)).toStrictEqual(items)
  })

  test('a menu whose request failed is asked for again by the next menu', async () => {
    const restore = failMenu()
    let failed
    try {
      failed = await mountMenu()
    } finally {
      restore()
    }
    // The page still renders, without the menu's items.
    expect(titles(failed.menu.model)).toStrictEqual([])
    expect(failed.menu.component.is).toBe('DruxtWrapper')

    const { menu } = await mountMenu({ from: failed.store })
    expect(titles(menu.model).length).toBeGreaterThan(0)
  })

  test('a mounted menu whose request failed fetches again after a clear', async () => {
    const restore = failMenu()
    let failed
    try {
      failed = await mountMenu()
    } finally {
      restore()
    }
    expect(titles(failed.menu.model)).toStrictEqual([])

    failed.store.dispatch('druxt/clearCache')
    await settle(failed.localVue)
    expect(titles(failed.menu.model).length).toBeGreaterThan(0)
  })
})
