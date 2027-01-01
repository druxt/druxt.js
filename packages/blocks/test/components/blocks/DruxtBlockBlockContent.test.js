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

  // Mounts a block whose $fetch() runs the component's fetch, as Nuxt does, and
  // whose requests each wait for `answer()`.
  const mountLive = async (propsData) => {
    const query = new DrupalJsonApiParams().addFilter(
      'settings.provider',
      'block_content',
    )
    const mockBlock = await getMockResource('block--block', query)
    const requests = []
    jest.spyOn(store, 'dispatch').mockImplementation(
      (action, { id, prefix }) =>
        new Promise((resolve) => {
          requests.push({
            id,
            prefix,
            answer: async (resource = mockBlock) => {
              if (resource.data)
                store.commit('druxt/addResource', { resource, prefix })
              resolve(resource)
              await new Promise((done) => setTimeout(done))
            },
          })
        }),
    )
    const $fetchState = Vue.observable({ pending: false })
    const wrapper = mountComponent(mockBlock.data, {
      mocks: {
        $fetchState,
        async $fetch() {
          $fetchState.pending = true
          this._fetchPromise = this.$options.fetch.call(this)
          await this._fetchPromise
          this._fetchPromise = undefined
          $fetchState.pending = false
        },
        $store: store,
        $route: { meta: {} },
      },
      propsData: { block: mockBlock.data, langcode: 'en', ...propsData },
    })
    wrapper.vm.$fetch()
    return {
      entity: () => wrapper.find('druxtentity-stub'),
      mockBlock,
      requests,
      wrapper,
    }
  }

  // The same kind of block, which shows other content.
  const withContent = ({ data }, id, uuid) => ({
    data: {
      ...data,
      id,
      attributes: {
        ...data.attributes,
        dependencies: { content: [`block_content:basic:${uuid}`] },
      },
    },
  })

  test('keeps the block on the page during a language switch', async () => {
    const { entity, requests, wrapper } = await mountLive()
    expect(entity().exists()).toBe(false)
    await requests[0].answer()
    expect(entity().attributes('langcode')).toBe('en')

    await wrapper.setProps({ langcode: 'es' })
    expect(requests[1].prefix).toBe('es')
    expect(entity().attributes('langcode')).toBe('en')

    await requests[1].answer()
    expect(entity().attributes('langcode')).toBe('es')
  })

  test('leaves the answer for a language already switched away from', async () => {
    const { entity, requests, wrapper } = await mountLive()
    await wrapper.setProps({ langcode: 'es' })
    await requests[0].answer()
    expect(entity().exists()).toBe(false)

    expect(requests[1].prefix).toBe('es')
    await requests[1].answer()
    expect(entity().attributes('langcode')).toBe('es')
  })

  test('takes the old block off the page and loads the new one', async () => {
    const { entity, mockBlock, requests, wrapper } = await mountLive()
    await requests[0].answer()
    expect(entity().exists()).toBe(true)

    const other = withContent(mockBlock, 'other-block', 'other-content')
    await wrapper.setProps({ block: other.data })
    expect(entity().exists()).toBe(false)
    expect(requests[1].id).toBe('other-block')

    await requests[1].answer(other)
    expect(entity().attributes('uuid')).toBe('other-content')
  })

  test('follows the block when it is given other content', async () => {
    const { entity, mockBlock, requests, wrapper } = await mountLive()
    await requests[0].answer()
    const { uuid } = wrapper.vm.propsData

    // The parent fetched the same block again, after an edit in Drupal.
    const edited = withContent(mockBlock, mockBlock.data.id, 'other-content')
    await wrapper.setProps({ block: edited.data })
    expect(entity().attributes('uuid')).toBe(uuid)

    await requests[1].answer(edited)
    expect(entity().attributes('uuid')).toBe('other-content')
  })

  test('renders nothing for a block Drupal does not return', async () => {
    const { entity, requests, wrapper } = await mountLive()
    await requests[0].answer()

    await wrapper.setProps({ langcode: 'es' })
    await requests[1].answer({})
    expect(entity().exists()).toBe(false)
  })

  test('stays on the page when the store is cleared', async () => {
    const { entity, requests, wrapper } = await mountLive()
    await requests[0].answer()

    store.commit('druxt/flushResource', {})
    await wrapper.vm.$nextTick()
    expect(entity().exists()).toBe(true)
  })

  test('each block has a fetch key of its own', () => {
    const { fetchKey } = DruxtBlockBlockContent
    const counts = {}
    const getCounter = (id) => (counts[id] = (counts[id] || 0) + 1) - 1
    const key = (id) => fetchKey.call({ block: { id } }, getCounter)
    expect([key('a'), key('b'), key('a')]).toStrictEqual([
      'DruxtBlockBlockContent:a:0',
      'DruxtBlockBlockContent:b:0',
      'DruxtBlockBlockContent:a:1',
    ])
  })
})
