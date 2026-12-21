import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import { DruxtViewsStore } from '../../src'
import DruxtViewsSorts from '../../src/components/DruxtViewsSorts.vue'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

// Setup mock Vuex store.
let store

const mountComponent = (propsData) => {
  const mocks = {
    $fetch: jest.fn(),
    $fetchState: {
      pending: true,
    },
    $nuxt: {
      context: {
        isDev: false,
      },
    },
    $route: {
      query: {},
    },
  }

  return mount(DruxtViewsSorts, { localVue, mocks, propsData, store })
}

describe('DruxtViewsSorts', () => {
  beforeEach(() => {
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')

    DruxtViewsStore({ store })

    store.app = { context: { error: jest.fn() }, store }
  })

  test('Component', async () => {
    const wrapper = mountComponent({
      type: 'test',
    })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Props.
    expect(wrapper.vm.options).toStrictEqual({})
    expect(wrapper.vm.sorts).toStrictEqual([])
    expect(wrapper.vm.type).toBe('test')

    await wrapper.setProps({
      sorts: [
        {
          expose: {
            label: 'Test',
          },
          id: 'test',
        },
      ],
    })
    expect(wrapper.vm.sorts).toStrictEqual([
      {
        expose: { label: 'Test' },
        id: 'test',
      },
    ])

    // Methods.
    expect(wrapper.vm.sortBy({ id: 'title' })).toStrictEqual({
      query: {
        sort: 'title',
      },
    })

    // Slots.
    const defaultSlot = wrapper.vm.getScopedSlots().default.call(wrapper.vm)
    expect(defaultSlot.tag).toBe('div')
    const link = defaultSlot.children[1].children[0].children[0]
    expect(link.data.props.to).toStrictEqual({ query: { sort: 'test' } })
    // The view follows the URL the link opens. A click that also set the sort
    // made the view write the URL while a navigation guard delayed the link's
    // own navigation. That write cancelled it, and Back then skipped a page.
    expect((link.data.nativeOn || {}).click).toBeUndefined()
    expect((link.data.on || {}).click).toBeUndefined()
    expect(wrapper.vm.model).toBe(null)

    // Ensure model change to emit input once.
    wrapper.vm.model = 'title'
    await localVue.nextTick()
    expect(wrapper.emitted().input).toStrictEqual([['title']])

    // DruxtModule.
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtViewsSortsTest',
      'DruxtViewsSortsDefault',
    ])
  })

  test('a wrapper gets the route setting', async () => {
    const wrapper = mountComponent({ type: 'test', route: false })
    expect(DruxtViewsSorts.druxt.propsData(wrapper.vm).route).toBe(false)
  })

  test('sorts used alone take the sort from the URL a link opens', async () => {
    const $route = Vue.observable({ query: {} })
    const mounted = (propsData) =>
      mount(DruxtViewsSorts, {
        localVue,
        mocks: {
          $fetch: jest.fn(),
          $fetchState: { pending: true },
          $nuxt: { context: { isDev: false } },
          $route,
        },
        propsData: {
          type: 'test',
          sorts: [{ expose: { label: 'Test' }, id: 'test' }],
          ...propsData,
        },
        store,
      })
    const wrapper = mounted()
    const kept = mounted({ route: false })

    // A sort the component doesn't have is another view's.
    $route.query = { sort: 'other' }
    await localVue.nextTick()
    expect(wrapper.emitted().input).toBeUndefined()

    $route.query = { sort: 'test' }
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('test')
    expect(wrapper.emitted().input.pop()).toStrictEqual(['test'])
    expect(kept.emitted().input).toBeUndefined()

    // Back to a URL without a sort clears it. A sort of another view's leaves it.
    $route.query = { sort: 'other' }
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('test')
    $route.query = {}
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe(null)
    expect(wrapper.emitted().input.pop()).toStrictEqual([null])
  })

  test('sorts used alone start on the sort in the URL they open at', async () => {
    const mounted = (query, propsData = {}) =>
      mount(DruxtViewsSorts, {
        localVue,
        mocks: {
          $fetch: jest.fn(),
          $fetchState: { pending: true },
          $nuxt: { context: { isDev: false } },
          $route: { query },
        },
        propsData: {
          type: 'test',
          sorts: [{ expose: { label: 'Test' }, id: 'test' }],
          ...propsData,
        },
        store,
      })

    const wrapper = mounted({ sort: 'test' })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('test')
    expect(wrapper.emitted().input).toStrictEqual([['test']])

    // Sorts already on the URL's sort emit nothing.
    const current = mounted({ sort: 'test' }, { value: 'test' })
    await localVue.nextTick()
    expect(current.vm.model).toBe('test')
    expect(current.emitted().input).toBeUndefined()

    // A sort the component doesn't have is another view's.
    const other = mounted({ sort: 'other' })
    await localVue.nextTick()
    expect(other.vm.model).toBeNull()
    expect(other.emitted().input).toBeUndefined()

    // Sorts kept out of the URL ignore it.
    const kept = mounted({ sort: 'test' }, { route: false })
    await localVue.nextTick()
    expect(kept.vm.model).toBeNull()
    expect(kept.emitted().input).toBeUndefined()

    // A URL without a sort clears an initial value.
    const cleared = mounted({}, { value: 'test' })
    await localVue.nextTick()
    expect(cleared.vm.model).toBeNull()
    expect(cleared.emitted().input).toStrictEqual([[null]])
  })

  test('sorts used alone pick up the URL sort when sorts arrive later', async () => {
    const wrapper = mount(DruxtViewsSorts, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: { sort: 'test' } },
      },
      propsData: { type: 'test', sorts: [] },
      store,
    })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBeNull()
    expect(wrapper.emitted().input).toBeUndefined()

    await wrapper.setProps({
      sorts: [{ expose: { label: 'Test' }, id: 'test' }],
    })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('test')
    expect(wrapper.emitted().input).toStrictEqual([['test']])
  })

  test('sorts bound with v-model hear the URL once', async () => {
    const Parent = {
      components: { DruxtViewsSorts },
      data: () => ({ sort: null }),
      template:
        '<DruxtViewsSorts ref="sorts" v-model="sort" type="test" :sorts="[{ id: \'test\', expose: { label: \'Test\' } }]" />',
    }
    const wrapper = mount(Parent, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: { sort: 'test' } },
      },
      store,
    })
    await localVue.nextTick()
    const sorts = wrapper.findComponent(DruxtViewsSorts)
    expect(wrapper.vm.sort).toBe('test')
    expect(sorts.emitted().input).toStrictEqual([['test']])
  })

  test('refreshing sorts keeps a selection the URL does not hold', async () => {
    const wrapper = mount(DruxtViewsSorts, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: {} },
      },
      propsData: { type: 'test', sorts: [] },
      store,
    })
    await wrapper.setProps({ value: 'test' })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('test')
    expect(wrapper.emitted().input).toStrictEqual([['test']])

    await wrapper.setProps({
      sorts: [{ expose: { label: 'Test' }, id: 'test' }],
    })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('test')
    expect(wrapper.emitted().input).toStrictEqual([['test']])
  })

  test('refreshing sorts keeps a selection while the URL has another sort', async () => {
    const wrapper = mount(DruxtViewsSorts, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: { sort: 'test' } },
      },
      propsData: { type: 'test', sorts: [], value: 'other' },
      store,
    })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('other')

    await wrapper.setProps({
      sorts: [
        { expose: { label: 'Test' }, id: 'test' },
        { expose: { label: 'Other' }, id: 'other' },
      ],
    })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe('other')
    expect(wrapper.emitted().input).toBeUndefined()
  })

  test('sorts used alone emit the URL sort on the server', () => {
    const ssrVue = createLocalVue()
    ssrVue.use(Vuex)
    Object.defineProperty(ssrVue.prototype, '$isServer', { value: true })
    const wrapper = mount(DruxtViewsSorts, {
      localVue: ssrVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: { sort: 'test' } },
      },
      propsData: {
        type: 'test',
        sorts: [{ expose: { label: 'Test' }, id: 'test' }],
      },
      store,
    })
    expect(wrapper.vm.model).toBe('test')
    expect(wrapper.emitted().input).toStrictEqual([['test']])
  })

  test('sorts with the route setting off change the sort without navigating', async () => {
    const wrapper = mountComponent({
      type: 'test',
      route: false,
      sorts: [{ expose: { label: 'Test' }, id: 'test' }],
    })
    const sort = wrapper.vm.getScopedSlots().default.call(wrapper.vm)
      .children[1].children[0].children[0]
    expect(sort.tag).toBe('button')
    expect(sort.data.attrs.type).toBe('button')
    sort.data.on.click()
    expect(wrapper.vm.model).toBe('test')
  })
})
