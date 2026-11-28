import { shallowMount } from '@vue/test-utils'

import DruxtRouterView from '../../src/components/DruxtRouterView.vue'

test('DruxtRouterView renders the view its route names', () => {
  const DruxtView = { props: ['displayId', 'viewId'], render: (h) => h('div') }
  const props = { displayId: 'page_1', viewId: 'recipes' }
  const wrapper = shallowMount(DruxtRouterView, {
    propsData: { route: { props } },
    stubs: { DruxtView },
  })

  expect(wrapper.findComponent(DruxtView).props()).toStrictEqual(props)
})
