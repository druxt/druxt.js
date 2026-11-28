import { shallowMount } from '@vue/test-utils'

import DruxtBlockSystemMainBlock from '../../../src/components/blocks/DruxtBlockSystemMainBlock.vue'

test('the main block renders the Nuxt page', () => {
  const Nuxt = { render: (h) => h('main') }
  const wrapper = shallowMount(DruxtBlockSystemMainBlock, {
    propsData: { block: {} },
    stubs: { Nuxt },
  })

  expect(wrapper.vm.$options.name).toBe('DruxtBlockSystemMainBlock')
  expect(wrapper.findComponent(Nuxt).exists()).toBe(true)
})
