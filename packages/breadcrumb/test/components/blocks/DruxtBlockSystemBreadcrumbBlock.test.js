import { shallowMount } from '@vue/test-utils'

import DruxtBlockSystemBreadcrumbBlock from '../../../src/components/blocks/DruxtBlockSystemBreadcrumbBlock.vue'

test('the breadcrumb block renders the breadcrumb in its language', () => {
  const DruxtBreadcrumb = { props: ['langcode'], render: (h) => h('div') }
  const wrapper = shallowMount(DruxtBlockSystemBreadcrumbBlock, {
    propsData: { block: {}, langcode: 'es' },
    stubs: { DruxtBreadcrumb },
  })

  expect(wrapper.vm.$options.name).toBe('DruxtBlockSystemBreadcrumbBlock')
  expect(wrapper.findComponent(DruxtBreadcrumb).props('langcode')).toBe('es')
})
