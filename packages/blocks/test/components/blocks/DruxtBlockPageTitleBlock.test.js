import { createLocalVue, mount } from '@vue/test-utils'
import Vuex from 'vuex'

import { DruxtRouterStore } from '../../../../router/src'
import DruxtRouter from '../../../../router/src/components/DruxtRouter.vue'
import DruxtBlockPageTitleBlock from '../../../src/components/blocks/DruxtBlockPageTitleBlock.vue'

jest.mock('axios')

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

let store

const mockBlock = {
  id: 'test-block',
  attributes: {},
}

const mountComponent = (entity, options = {}) => {
  const propsData = { block: entity }

  return mount(DruxtBlockPageTitleBlock, {
    localVue,
    propsData,
    store,
    ...options,
  })
}

describe('Component - DruxtBlockPageTitleBlock', () => {
  beforeEach(() => {
    // Setup vuex store.
    store = new Vuex.Store()

    DruxtRouterStore({ store })
    store.$druxtRouter = () =>
      new DruxtRouter('https://api.umami.demo.druxtjs.org')

    store.app = { context: { error: jest.fn() }, store }
  })

  test('default', async () => {
    store.commit('druxtRouter/addRoute', {
      path: '/',
      route: { label: 'Test' },
    })
    store.commit('druxtRouter/setRoute', '/')
    const wrapper = mountComponent(mockBlock)

    expect(wrapper.vm.title).toBe('Test')
  })
})
