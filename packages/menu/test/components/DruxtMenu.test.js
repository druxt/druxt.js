import 'regenerator-runtime/runtime'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import { deprecate } from 'druxt'
import Vuex from 'vuex'
import mockAxios from 'jest-mock-axios'

import { DruxtStore } from '../../../druxt/src'
import { DruxtMenu, DruxtMenuStore } from '../../src'
import DruxtMenuComponent from '../../src/components/DruxtMenu.vue'
import DruxtMenuItemComponent from '../../src/components/DruxtMenuItem.vue'

jest.mock('axios')

const baseUrl = 'https://api.umami.demo.druxtjs.org'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)
localVue.component('DruxtMenuItem', DruxtMenuItemComponent)

let store

const mocks = {
  $druxt: { settings: {} },
  $route: { path: '/' },
  $fetchState: { pending: true },
}

const mountComponent = (options = {}) => {
  return shallowMount(DruxtMenuComponent, {
    ...options,
    store,
    localVue,
    mocks,
  })
}

describe('DruxtMenu', () => {
  beforeEach(() => {
    mockAxios.reset()

    // Setup vuex store.
    store = new Vuex.Store()
    store.$druxtMenu = new DruxtMenu(baseUrl, {})
    DruxtMenuStore({ store })
    DruxtStore({ store })
  })

  test('default', async () => {
    const wrapper = mountComponent()
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Fetch key.
    expect(
      DruxtMenuComponent.fetchKey.call(
        wrapper.vm,
        jest.fn(() => 1),
      ),
    ).toBe('DruxtMenu:main:1')

    // DruxtModule.
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtMenuMain',
      'DruxtMenuDefault',
    ])
    expect(Object.keys(wrapper.vm.getScopedSlots())).toStrictEqual(['default'])

    // TODO - Add mock test data, Umami Profile has none.
    // expect(wrapper.vm.model).toBe(1)
    // expect(wrapper.vm.getScopedSlots().default()).toBe(1)
    // expect(wrapper.vm.getScopedSlots().default()[0].tag).toBe('DruxtMenuItem')

    // Expect 4 items from the store.
    // expect(Object.keys(wrapper.vm.entities).length).toBe(4)

    // Expect 3 items at the root level.
    // expect(wrapper.vm.items.length).toBe(3)

    // Expect the last item to have 1 child.
    // expect(wrapper.vm.items[2].children.length).toBe(1)

    // // Expect trail.
    // expect(wrapper.vm.trail).toStrictEqual(['/'])

    // const watch = {
    //   ...DruxtMenuComponent.watch,
    //   $forceUpdate: jest.fn()
    // }
    // watch.entities()
    // expect(watch.$forceUpdate).toHaveBeenCalled()
  })

  test('depth', async () => {
    const propsData = { depth: 1 }
    const wrapper = mountComponent({ propsData })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // TODO - Add mock test data, Umami Profile has none.
    // Expect 4 items from the store.
    // expect(Object.keys(wrapper.vm.entities).length).toBe(4)

    // Expect 3 items at the root level.
    // expect(wrapper.vm.items.length).toBe(3)

    // Expect the last item to have no children.
    // expect(wrapper.vm.items[2].children.length).toBe(0)

    // Expect trail.
    expect(wrapper.vm.trail).toStrictEqual(['/'])
  })

  test('default slot', async () => {
    const scopedSlots = { default: jest.fn() }
    const wrapper = mountComponent({ scopedSlots })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    wrapper.vm.getScopedSlots().default()
    expect(scopedSlots.default).toHaveBeenCalledWith({
      items: wrapper.vm.model,
      parentId: wrapper.vm.parentId,
      value: wrapper.vm.model,
    })
  })

  test('a flush during the fetch renders the menu fetched after it', async () => {
    const item = (id) => ({
      id,
      attributes: { menu_name: 'main', parent: null },
    })
    const responses = [item('stale'), item('fresh')]
    store.$druxtMenu = {
      get: jest.fn(async () => {
        const entity = responses.shift()
        if (entity.id === 'stale') store.commit('druxtMenu/flushEntities', {})
        return { entities: [entity] }
      }),
    }
    const wrapper = mountComponent()
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.model).toStrictEqual([
      { entity: item('fresh'), children: [] },
    ])
  })

  test('a menu unmounted during a flushed fetch builds no model', async () => {
    const item = {
      id: 'main.home',
      attributes: { menu_name: 'main', parent: null },
    }
    const pending = []
    store.$druxtMenu = {
      get: jest.fn(() => new Promise((resolve) => pending.push(resolve))),
    }

    const first = mountComponent()
    const fetched = first.vm.$options.fetch.call(first.vm)
    await new Promise((resolve) => setTimeout(resolve))
    store.commit('druxtMenu/flushEntities', {})
    await new Promise((resolve) => setTimeout(resolve))
    first.destroy()
    // This flush replaces the store object the unmounted menu last read.
    store.commit('druxtMenu/flushEntities', {})
    pending.shift()({ entities: [item] })
    await new Promise((resolve) => setTimeout(resolve))
    pending.shift()({ entities: [item] })
    await fetched

    expect(first.vm.component.is).not.toBe('DruxtDebug')
    expect(first.vm.model).toBe(null)
  })

  test('getEntitiesByFilter', async () => {
    const mock = {
      entities: {
        undefined: {
          test: {
            attributes: {
              menu_name: 'test',
              parent: null,
            },
          },
        },
      },
      getEntitiesByFilter: jest.fn(({ filter }) => {
        expect(filter('test')).toBe(true)
      }),
      name: 'test',
    }
    DruxtMenuComponent.methods.getMenuItems.call(mock)
    expect(mock.getEntitiesByFilter).toHaveBeenLastCalledWith({
      filter: expect.any(Function),
      prefix: undefined,
    })
  })

  test('a fetch whose language changed while it ran leaves the menu alone', async () => {
    // Each request waits for the test, so the language can change while it runs.
    const pending = []
    const hold = () => new Promise((resolve) => pending.push(resolve))
    const wrapper = shallowMount(DruxtMenuComponent, {
      store,
      localVue,
      mocks: { ...mocks, $fetch: jest.fn() },
      propsData: { langcode: 'es' },
    })
    wrapper.vm.getMenu = hold
    const before = wrapper.vm.model

    const data = wrapper.vm.$options.druxt.fetchData.call(wrapper.vm, {
      query: {},
    })
    await wrapper.setProps({ langcode: 'en' })
    pending.shift()()
    await data
    expect(wrapper.vm.model).toBe(before)
  })

  test('items - warns that the computed property is deprecated when it is read', async () => {
    deprecate.reset()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const message =
      '[druxt-menu] The `items` computed property of `DruxtMenu` is deprecated. See https://druxtjs.org/modules/menu/deprecations#druxtmenu-items'
    const wrapper = mountComponent()
    await wrapper.vm.$options.fetch.call(wrapper.vm)
    expect(warn).not.toHaveBeenCalledWith(message)

    expect(wrapper.vm.items).toBe(wrapper.vm.model)
    expect(warn).toHaveBeenCalledWith(message)
    warn.mockRestore()
  })
})
