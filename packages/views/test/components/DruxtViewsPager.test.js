import 'regenerator-runtime/runtime'
import { createLocalVue, mount, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import { DruxtViewsStore } from '../../src'
import DruxtViewsPager from '../../src/components/DruxtViewsPager.vue'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

// Setup mock Vuex store.
let store

const mountComponent = (propsData, query = {}) => {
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
      query,
    },
  }

  return mount(DruxtViewsPager, { localVue, mocks, propsData, store })
}

describe('DruxtViewsPager', () => {
  beforeEach(() => {
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')

    DruxtViewsStore({ store })

    store.app = { context: { error: jest.fn() }, store }
  })

  test('Component', async () => {
    const wrapper = mountComponent({ type: 'test' })
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    // Props
    expect(wrapper.vm.count).toBe(false)
    expect(wrapper.vm.options).toStrictEqual({})
    expect(wrapper.vm.resource).toStrictEqual({})
    expect(wrapper.vm.type).toBe('test')
    expect(wrapper.vm.value).toBe(0)

    // Methods.
    const link = { href: '?page=1' }
    expect(wrapper.vm.getQuery(link)).toStrictEqual({ page: 1 })
    expect(wrapper.vm.getRoute(link)).toStrictEqual({
      query: {
        page: 1,
      },
    })

    // Slots.
    await wrapper.setProps({
      options: { tags: { next: 'Next', previous: 'Previous' } },
      resource: { links: { next: link, prev: { href: '?page=-1' } } },
    })
    const defaultSlot = wrapper.vm.getScopedSlots().default.call(wrapper.vm)
    expect(defaultSlot.tag).toBe('ul')
    expect(defaultSlot.children[0].children[0].data.props.to).toStrictEqual({
      query: { page: -1 },
    })
    expect(defaultSlot.children[1].children[0].data.props.to).toStrictEqual({
      query: { page: 1 },
    })

    // Ensure model change to emit input once.
    wrapper.vm.setPage(link)
    await localVue.nextTick()
    expect(wrapper.emitted().input).toStrictEqual([[1]])

    // DruxtModule.
    expect(wrapper.vm.component.is).toBe('DruxtWrapper')
    expect(wrapper.vm.component.options).toStrictEqual([
      'DruxtViewsPagerTest',
      'DruxtViewsPagerDefault',
    ])
  })

  test('a link leaves the page to the URL it opens', async () => {
    // The view follows the URL. A click handler that also set the page ran
    // after the navigation had re-rendered the pager. By then Vue could have
    // reused the link's element for the other link, whose page it then set.
    const wrapper = mountComponent({ type: 'test', value: 1 }, { page: '1' })
    await wrapper.setProps({
      options: { tags: { next: 'Next', previous: 'Previous' } },
      resource: {
        links: { next: { href: '?page=2' }, prev: { href: '?page=0' } },
      },
    })
    const links = wrapper.vm
      .getScopedSlots()
      .default.call(wrapper.vm)
      .children.map((li) => li.children[0])
    expect(links.map((link) => link.tag)).toStrictEqual(
      ['NuxtLink', 'NuxtLink'].map((tag) => expect.stringContaining(tag)),
    )
    for (const link of links) {
      expect((link.data.nativeOn || {}).click).toBeUndefined()
      expect((link.data.on || {}).click).toBeUndefined()
    }
    expect(wrapper.vm.model).toBe(1)
  })

  test('a wrapper gets the route setting', async () => {
    const wrapper = mountComponent({ type: 'test', route: false })
    expect(DruxtViewsPager.druxt.propsData(wrapper.vm).route).toBe(false)
    await wrapper.setProps({ route: true })
    expect(DruxtViewsPager.druxt.propsData(wrapper.vm).route).toBe(true)
  })

  test('a pager used alone takes its page from the URL its link opens', async () => {
    const $route = Vue.observable({ query: {} })
    const mounted = (propsData) =>
      shallowMount(DruxtViewsPager, {
        localVue,
        mocks: {
          $fetch: jest.fn(),
          $fetchState: { pending: true },
          $nuxt: { context: { isDev: false } },
          $route,
        },
        propsData,
        store,
      })
    const wrapper = mounted({ options: { id: 1 }, type: 'full' })
    const kept = mounted({ route: false, type: 'full' })

    $route.query = { page: '4,2' }
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe(2)
    expect(wrapper.emitted().input.pop()).toStrictEqual([2])
    // A pager kept out of the URL doesn't follow it.
    expect(kept.emitted().input).toBeUndefined()

    $route.query = {}
    await localVue.nextTick()
    // The first page as the URL writes it changes nothing for a pager already there.
    const first = mounted({ type: 'full', value: null })
    await localVue.nextTick()
    expect(first.emitted().input).toBeUndefined()
    expect(wrapper.vm.model).toBe(0)
  })

  test('a pager with the route setting off changes the page without navigating', async () => {
    const wrapper = mountComponent({ type: 'test', route: false })
    const link = { href: '?page=1' }
    await wrapper.setProps({
      options: { tags: { next: 'Next', previous: 'Previous' } },
      resource: { links: { next: link } },
    })
    const next = wrapper.vm.getScopedSlots().default.call(wrapper.vm)
      .children[0].children[0]
    expect(next.tag).toBe('button')
    expect(next.data.attrs.type).toBe('button')
    next.data.on.click()
    expect(wrapper.vm.model).toBe(1)
  })

  test('a pager used alone starts on the page in the URL it opens at', async () => {
    const mounted = (query, propsData = {}) =>
      shallowMount(DruxtViewsPager, {
        localVue,
        mocks: {
          $fetch: jest.fn(),
          $fetchState: { pending: true },
          $nuxt: { context: { isDev: false } },
          $route: { query },
        },
        propsData: {
          options: { id: 1 },
          type: 'full',
          ...propsData,
        },
        store,
      })

    const wrapper = mounted({ page: '4,2' })
    await localVue.nextTick()
    expect(wrapper.vm.model).toBe(2)
    expect(wrapper.emitted().input).toStrictEqual([[2]])

    // A pager already on the URL's page emits nothing.
    const current = mounted({ page: '3' }, { options: {}, value: 3 })
    await localVue.nextTick()
    expect(current.vm.model).toBe(3)
    expect(current.emitted().input).toBeUndefined()

    // A URL without a page starts on the first page.
    const cleared = mounted({}, { value: 2 })
    await localVue.nextTick()
    expect(cleared.vm.model).toBe(0)
    expect(cleared.emitted().input).toStrictEqual([[0]])

    // A pager kept out of the URL ignores it.
    const kept = mounted({ page: '2' }, { route: false })
    await localVue.nextTick()
    expect(kept.vm.model).toBe(0)
    expect(kept.emitted().input).toBeUndefined()
  })

  test('a pager bound with v-model hears the URL once', async () => {
    const $route = Vue.observable({ query: { page: '4,2' } })
    const Parent = {
      components: { DruxtViewsPager },
      data: () => ({ page: 0 }),
      template:
        '<DruxtViewsPager ref="pager" v-model="page" :options="{ id: 1 }" type="full" />',
    }
    const wrapper = mount(Parent, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route,
      },
      store,
    })
    await localVue.nextTick()
    const pager = wrapper.findComponent(DruxtViewsPager)
    expect(wrapper.vm.page).toBe(2)
    expect(pager.emitted().input).toStrictEqual([[2]])

    $route.query = { page: '0,1' }
    await localVue.nextTick()
    expect(wrapper.vm.page).toBe(1)
    expect(pager.emitted().input).toStrictEqual([[2], [1]])
  })

  test('a pager used alone emits the URL page on the server', () => {
    const ssrVue = createLocalVue()
    ssrVue.use(Vuex)
    Object.defineProperty(ssrVue.prototype, '$isServer', { value: true })
    const wrapper = mount(DruxtViewsPager, {
      localVue: ssrVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: { page: '2' } },
      },
      propsData: { type: 'full' },
      store,
    })
    expect(wrapper.vm.model).toBe(2)
    expect(wrapper.emitted().input).toStrictEqual([[2]])
  })

  test('a custom wrapper emits input once', async () => {
    localVue.component('DruxtViewsPagerTestWrapper', {
      props: ['value'],
      template: '<div />',
    })
    const Parent = {
      components: { DruxtViewsPager },
      data: () => ({ page: 0 }),
      template:
        '<DruxtViewsPager ref="pager" v-model="page" :options="{ id: 1 }" type="full" />',
    }
    const wrapper = mount(Parent, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: false },
        $nuxt: { context: { isDev: false } },
        $route: { query: {} },
      },
      store,
    })
    await localVue.nextTick()
    const pager = wrapper.findComponent(DruxtViewsPager)
    pager.vm.component.is = 'DruxtViewsPagerTestWrapper'
    await localVue.nextTick()

    // The wrapper's own input is already passed on by DruxtModule.
    pager.vm.$refs.component.$emit('input', 3)
    await localVue.nextTick()
    expect(wrapper.vm.page).toBe(3)
    expect(pager.emitted().input).toStrictEqual([[3]])

    // A page change from outside the wrapper still reaches the parent.
    pager.vm.model = 4
    await localVue.nextTick()
    expect(wrapper.vm.page).toBe(4)
    expect(pager.emitted().input).toStrictEqual([[3], [4]])
  })

  test('a pager whose ID is not 0 reads and writes its own place in the page', () => {
    const mount = (query) =>
      shallowMount(DruxtViewsPager, {
        localVue,
        mocks: {
          $fetch: jest.fn(),
          $fetchState: { pending: true },
          $nuxt: { context: { isDev: false } },
          $route: { query },
        },
        propsData: { options: { id: 1 }, type: 'full' },
        store,
      })

    // Drupal writes every pager on the page into one page, by ID.
    const link = { href: '?page=0,2' }
    let wrapper = mount({ page: '3', utm: 'a' })
    expect(wrapper.vm.getQuery(link)).toStrictEqual({ page: 2 })
    expect(wrapper.vm.getRoute(link)).toStrictEqual({
      query: { page: '3,2', utm: 'a' },
    })
    expect(wrapper.vm.getRoute({ href: '?page=0,0' })).toStrictEqual({
      query: { page: '3', utm: 'a' },
    })

    // Pager 0 keeps another pager's place.
    wrapper = shallowMount(DruxtViewsPager, {
      localVue,
      mocks: {
        $fetch: jest.fn(),
        $fetchState: { pending: true },
        $nuxt: { context: { isDev: false } },
        $route: { query: { page: '0,2' } },
      },
      propsData: { type: 'full' },
      store,
    })
    expect(wrapper.vm.getRoute({ href: '?page=1' })).toStrictEqual({
      query: { page: '1,2' },
    })
  })
})
