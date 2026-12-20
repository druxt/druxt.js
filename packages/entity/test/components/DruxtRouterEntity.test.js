import { shallowMount } from '@vue/test-utils'

import DruxtRouterEntity from '../../src/components/DruxtRouterEntity.vue'

test('DruxtRouterEntity renders the entity its route names, in full', () => {
  const DruxtEntity = {
    props: ['mode', 'type', 'uuid'],
    render: (h) => h('div'),
  }
  const props = { type: 'node--article', uuid: 'a5f7c9a2' }
  const wrapper = shallowMount(DruxtRouterEntity, {
    propsData: { route: { props } },
    stubs: { DruxtEntity },
  })

  expect(wrapper.findComponent(DruxtEntity).props()).toStrictEqual({
    ...props,
    mode: 'full',
  })
})
