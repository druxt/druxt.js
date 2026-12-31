import { createLocalVue, mount } from '@vue/test-utils'
import Vuex from 'vuex'

import { DruxtClient, DruxtStore } from '../../../druxt/src'
import { DruxtSiteMixin } from '../../src/mixins/site'

// Setup local vue instance.
const localVue = createLocalVue()
localVue.use(Vuex)

let store

const component = {
  name: 'DruxtSiteTest',
  mixins: [DruxtSiteMixin],
  render: () => ({}),
}

describe('DruxtSiteMixin', () => {
  beforeEach(() => {
    // Setup vuex store.
    store = new Vuex.Store()

    DruxtStore({ store })
    store.$druxt = new DruxtClient('https://api.umami.demo.druxtjs.org', {})
  })

  test('defaults', () => {
    const propsData = { theme: 'umami' }
    const wrapper = mount(component, { localVue, propsData, store })

    expect(wrapper.vm.theme).toBe('umami')
    expect(wrapper.vm.regions).toStrictEqual([])
  })
})
