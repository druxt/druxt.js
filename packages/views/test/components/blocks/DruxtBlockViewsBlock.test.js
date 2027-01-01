import 'regenerator-runtime/runtime'
import { createLocalVue, mount } from '@vue/test-utils'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import Vuex from 'vuex'

import { getMockResource } from '../../../../test-utils/src'
import { DruxtClient, DruxtStore } from '../../../../druxt/src'
import DruxtBlockViewsBlock from '../../../src/components/blocks/DruxtBlockViewsBlock.vue'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

// Setup mock Vuex store.
let store

const stubs = ['druxt-view']

const mountComponent = (entity, options = {}) => {
  const mocks = {
    $fetchState: {
      pending: true,
    },
    $route: { meta: {} },
  }

  const propsData = { block: entity }

  return mount(DruxtBlockViewsBlock, {
    localVue,
    mocks,
    propsData,
    store,
    stubs,
    ...options,
  })
}

describe('Component - DruxtBlockViewsBlock', () => {
  beforeEach(() => {
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')

    store.app = { context: { error: jest.fn() }, store }
  })

  test('default', async () => {
    // The block's own id carries the theme name, so it is found by its plugin.
    const blockQuery = new DrupalJsonApiParams().addFilter(
      'plugin',
      'views_block:promoted_items-block_1',
    )
    const mockBlock = await getMockResource('block--block', blockQuery)
    const viewQuery = new DrupalJsonApiParams().addFilter(
      'drupal_internal__id',
      'promoted_items',
    )
    const mockView = await getMockResource('view--view', viewQuery)

    const wrapper = mountComponent(mockBlock.data)
    await wrapper.vm.$options.fetch.call(wrapper.vm)

    expect(wrapper.vm.uuid).toBe(mockView.data.id)

    expect(wrapper.vm.propsData).toStrictEqual({
      displayId: 'block_1',
      langcode: undefined,
      uuid: mockView.data.id,
      viewId: 'promoted_items',
    })
  })

  // A full static site gives a block created in the browser the data the page
  // stored under its fetch key, so each views block needs a key of its own.
  test('fetch key names the view and display, whatever order blocks render in', () => {
    const fetchKeys = (ids) => {
      const counters = {}
      const getCounter = (key) => {
        counters[key] = (counters[key] || 0) + 1
        return counters[key] - 1
      }
      return ids.map((id) =>
        DruxtBlockViewsBlock.fetchKey.call({ settings: { id } }, getCounter),
      )
    }
    const promoted = 'views_block:promoted_items-block_1'
    const recipes = 'views_block:recipe_collections-block'

    expect(fetchKeys([recipes, promoted])).toStrictEqual([
      `DruxtBlockViewsBlock:${recipes}:0`,
      `DruxtBlockViewsBlock:${promoted}:0`,
    ])
    expect(fetchKeys([promoted])).toStrictEqual([
      `DruxtBlockViewsBlock:${promoted}:0`,
    ])
    expect(fetchKeys([promoted, promoted])).toStrictEqual([
      `DruxtBlockViewsBlock:${promoted}:0`,
      `DruxtBlockViewsBlock:${promoted}:1`,
    ])
  })
})
