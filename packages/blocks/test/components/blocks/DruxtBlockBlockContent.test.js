import 'regenerator-runtime/runtime'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import mockAxios from 'jest-mock-axios'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../../druxt/src'
import DruxtBlockBlockContent from '../../../src/components/blocks/DruxtBlockBlockContent.vue'
import { getMockResource } from '../../../../test-utils/src'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

let store

const mountComponent = (entity, options = {}) => {
  const propsData = { block: entity }

  const mocks = {
    $fetchState: {
      pending: false,
    },
    $store: store,
    $route: { meta: {} },
  }

  return mount(DruxtBlockBlockContent, {
    localVue,
    mocks,
    propsData,
    stubs: ['DruxtEntity'],
    ...options,
  })
}

describe('Component - DruxtBlockBlockContent', () => {
  beforeEach(() => {
    mockAxios.reset()

    // Setup vuex store.
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')

    store.app = { context: { error: jest.fn() }, store }
  })

  test('default', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    store.commit('druxt/addResource', { resource: mockBlock })

    const wrapper = mountComponent(mockBlock.data)
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(Object.keys(wrapper.vm.propsData)).toStrictEqual([
      'key',
      'langcode',
      'type',
      'uuid',
    ])
  })

  test('fetches the block again in the language switched to', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'en' })

    const $fetch = jest.fn()
    const wrapper = mountComponent(mockBlock.data, {
      mocks: {
        $fetchState: { pending: false },
        $fetch,
        $store: store,
        $route: { meta: {} },
      },
    })
    await wrapper.setProps({ langcode: 'en' })
    $fetch.mockClear()

    // The same component, reused on the page's translation.
    await wrapper.setProps({ langcode: 'es' })
    expect($fetch).toHaveBeenCalledTimes(1)
  })

  test('a switch during a fetch waits for it, then fetches the new language', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'en' })

    const $fetch = jest.fn()
    const wrapper = mountComponent(mockBlock.data, {
      mocks: {
        $fetchState: { pending: false },
        $fetch,
        $store: store,
        $route: { meta: {} },
      },
      propsData: { block: mockBlock.data, langcode: 'en' },
    })

    // Nuxt 2 keeps a running fetch here, and $fetch() returns it while it runs.
    let settle
    wrapper.vm._fetchPromise = new Promise((resolve) => {
      settle = resolve
    })

    await wrapper.setProps({ langcode: 'es' })
    expect($fetch).not.toHaveBeenCalled()

    settle()
    await new Promise((resolve) => setTimeout(resolve))
    expect($fetch).toHaveBeenCalledTimes(1)
  })

  test('a switch during a fetch skips the fetch once the component is destroyed', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'en' })

    const $fetch = jest.fn()
    const wrapper = mountComponent(mockBlock.data, {
      mocks: {
        $fetchState: { pending: false },
        $fetch,
        $store: store,
        $route: { meta: {} },
      },
      propsData: { block: mockBlock.data, langcode: 'en' },
    })

    let settle
    wrapper.vm._fetchPromise = new Promise((resolve) => {
      settle = resolve
    })
    await wrapper.setProps({ langcode: 'es' })

    // The page leaves before the running fetch ends.
    wrapper.destroy()
    settle()
    await new Promise((resolve) => setTimeout(resolve))
    expect($fetch).not.toHaveBeenCalled()
  })

  test('keeps the block rendered during a language switch and updates when ready', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'en' })

    const $fetch = jest.fn()
    const $fetchState = Vue.observable({ pending: false })
    const wrapper = mountComponent(mockBlock.data, {
      mocks: {
        $fetchState,
        $fetch,
        $store: store,
        $route: { meta: {} },
      },
      propsData: { block: mockBlock.data, langcode: 'en' },
    })

    expect(wrapper.vm.propsData.langcode).toBe('en')
    expect(wrapper.find('druxtentity-stub').exists()).toBe(true)

    // A language switch starts a fetch for the new language.
    $fetchState.pending = true
    await wrapper.setProps({ langcode: 'es' })
    await wrapper.vm.$nextTick()

    expect($fetch).toHaveBeenCalledTimes(1)
    expect(wrapper.vm.propsData).not.toBe(false)
    expect(wrapper.vm.propsData.langcode).toBe('en')
    expect(wrapper.find('druxtentity-stub').exists()).toBe(true)

    // The block updates in place once the new language is stored.
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'es' })
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.propsData.langcode).toBe('es')
    expect(wrapper.find('druxtentity-stub').exists()).toBe(true)
  })

  test('does not reuse the previous block content when the block changes', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'en' })

    const $fetchState = Vue.observable({ pending: false })
    const wrapper = mountComponent(mockBlock.data, {
      mocks: {
        $fetchState,
        $fetch: jest.fn(),
        $store: store,
        $route: { meta: {} },
      },
      propsData: { block: mockBlock.data, langcode: 'en' },
    })

    expect(wrapper.vm.propsData.uuid).toBeDefined()
    expect(wrapper.find('druxtentity-stub').exists()).toBe(true)

    // The parent swaps in another block while a fetch is pending.
    const otherBlock = { ...mockBlock.data, id: 'other-block' }
    $fetchState.pending = true
    await wrapper.setProps({ block: otherBlock })
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.propsData).toBe(false)
    expect(wrapper.find('druxtentity-stub').exists()).toBe(false)
  })

  test('renders nothing while the store holds no resource, and again after a flush', async () => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)

    // Mounted before anything is stored.
    const wrapper = mountComponent(mockBlock.data)
    expect(wrapper.vm.propsData).toBe(false)

    store.commit('druxt/addResource', { resource: mockBlock })
    expect(wrapper.vm.propsData.uuid).toBeDefined()

    // The block is stored under another language only.
    store.commit('druxt/flushResource', {})
    store.commit('druxt/addResource', { resource: mockBlock, prefix: 'es' })
    expect(wrapper.vm.propsData).toBe(false)

    // A clear empties the store while the block is on the page.
    store.commit('druxt/flushResource', {})
    expect(wrapper.vm.propsData).toBe(false)
  })
})
