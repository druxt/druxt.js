import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp } from '#imports'
import { findAnchor } from '@druxt/core/anchors'
import { useDruxtAnchors } from '@druxt/core/runtime'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtFieldSchema, Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, individual, PAGE_UUID, umamiPageNode, USER_UUID, userResource } from '../unit/fake-drupal'
import { nest, settle } from './helpers'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

enableAutoUnmount(afterEach)

// The page's display, with the author as a list of labels.
const view = {
  ...pageView,
  fields: [pageView.fields[0], { ...pageView.fields[0], id: 'uid', type: 'entity_reference_label', cardinality: -1, label: { text: 'Author', position: 'above' }, settings: { config: {}, display: { link: false } } }],
} as unknown as Schema

const tags = {
  id: 'field_tags',
  description: '',
  label: { text: 'Tags', position: 'above' },
  required: false,
  type: 'string',
  weight: 0,
  cardinality: -1,
  thirdPartySettings: {},
  settings: { config: {}, display: {} },
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view', filter: [], href: '' },
} as unknown as DruxtFieldSchema

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    if (id.startsWith('node--page--')) return view
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
  }).fetch)
})

afterEach(() => vi.restoreAllMocks())

// The component tests' app runs in development, with no module requiring anchors.
describe('Druxt\'s anchors, in development', () => {
  it('are on, and useDruxtAnchors() says so', async () => {
    let state: unknown
    await mountSuspended(defineComponent({ setup: () => { state = useDruxtAnchors(); return () => null } }))
    expect(state).toEqual({ enabled: true, requiredBy: [] })
  })

  it('name the entity on its root, and the field on each item, with the delta on a multi-value field\'s', async () => {
    const wrapper = await mountSuspended(nest(DruxtEntityComponent as Component), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('li').exists()).toBe(true))
    const root = wrapper.find('.druxt-entity')
    expect(root.attributes()).toMatchObject({ 'data-druxt-entity': PAGE_UUID, 'data-druxt-type': 'node--page', 'data-druxt-langcode': 'en' })
    expect(wrapper.find('.druxt-field__item--field-body').attributes()).toMatchObject({ 'data-druxt-field': 'field_body' })
    expect(wrapper.find('.druxt-field__item--field-body').attributes('data-druxt-delta')).toBeUndefined()
    expect(wrapper.find('li').attributes()).toMatchObject({ 'data-druxt-field': 'uid', 'data-druxt-delta': '0' })
    // The nested entity rendering the label has a root of its own only around content it renders itself.
    expect(wrapper.findAll('[data-druxt-entity]')).toHaveLength(1)
  })

  it('let findAnchor() find an item DruxtField rendered', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: tags, modelValue: ['Pastry', 'Egg'] })]) }))
    await settle(() => expect(wrapper.findAll('li')).toHaveLength(2))
    expect(findAnchor(wrapper.element as Element, { field: 'field_tags', delta: 1 })?.textContent).toBe('Egg')
    expect(findAnchor(wrapper.element as Element, { field: 'field_tags', delta: 2 })).toBeNull()
  })

  it('name the entity and the field on a standalone field\'s root', async () => {
    const wrapper = await mountSuspended(nest(DruxtFieldComponent as Component), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_body' } })
    await settle(() => expect(wrapper.find('.druxt-field__item').exists()).toBe(true))
    expect(wrapper.find('.druxt-field--standalone').attributes()).toMatchObject({ 'data-druxt-entity': PAGE_UUID, 'data-druxt-type': 'node--page', 'data-druxt-langcode': 'en', 'data-druxt-field': 'field_body' })
    // The root is the component's own element, so its parent is searched.
    expect(findAnchor(wrapper.element.parentElement, { entity: PAGE_UUID, field: 'field_body' })).toBe(wrapper.find('.druxt-field--standalone').element)
  })

  it('name a form widget with the field, and each control of a field that allows several values with its delta', async () => {
    const form = { ...tags, type: 'string_textfield', cardinality: 1, config: { ...tags.config, schemaType: 'form' } } as DruxtFieldSchema
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: form, modelValue: 'Pastry' })]) }))
    await settle(() => expect(wrapper.find('input').exists()).toBe(true))
    expect(wrapper.find('.druxt-form__widget').attributes('data-druxt-field')).toBe('field_tags')
    expect(wrapper.find('input').attributes('data-druxt-field')).toBeUndefined()

    const several = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: { ...form, cardinality: 2 }, modelValue: ['Pastry'] })]) }))
    await settle(() => expect(several.findAll('input')).toHaveLength(2))
    expect(several.findAll('input').map((input) => [input.attributes('data-druxt-field'), input.attributes('data-druxt-delta')])).toEqual([['field_tags', '0'], ['field_tags', '1']])
    expect(findAnchor(several.element as Element, { field: 'field_tags', delta: 1 })).toBe(several.findAll('input')[1]!.element)
  })

  it('reach a site wrapper\'s root, as the classes do', async () => {
    const Wrapper = defineComponent({ setup: (_props, { slots }) => () => h('article', slots.default?.()) })
    const wrapper = await mountSuspended(nest(defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Wrapper } }) as Component), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    expect(wrapper.find('article').attributes()).toMatchObject({ 'data-druxt-entity': PAGE_UUID, 'data-druxt-type': 'node--page' })
  })
})
