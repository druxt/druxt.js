// cspell:ignore renderiza (Spanish test content)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { consola } from 'consola'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema, SchemaField } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import DruxtRouterEntityComponent from '../../packages/entity/src/runtime/components/DruxtRouterEntity'
import { drupal, index, individual, PAGE_UUID, pageNode, requested } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

/** A field of a display schema. */
const field = (id: string, type: string): SchemaField => ({
  id, type, label: { text: null, position: 'hidden' }, description: null, required: false, weight: 0, thirdPartySettings: {}, settings: { config: {}, display: {} },
} as unknown as SchemaField)

/** A display schema. */
const display = (resourceType: string, mode: string, fields: SchemaField[]): Schema => {
  const [entityType, bundle] = resourceType.split('--') as [string, string]
  return { id: `${resourceType}--${mode}--view`, resourceType, fields, groups: [], config: { entityType, bundle, mode, schemaType: 'view', filter: [], href: '' } } as unknown as Schema
}

const SCHEMAS: Record<string, Schema> = {
  'node--page--full--view': display('node--page', 'full', [field('body', 'text_default')]),
  'node--page--teaser--view': display('node--page', 'teaser', [field('body', 'text_default')]),
}

/** The route DruxtRouter hands its wrapper for the page node, its entity's langcode Drupal's. */
const route = (langcode = 'en') => ({ component: 'druxt-entity', label: 'About Druxt', props: { langcode, type: 'node--page', uuid: PAGE_UUID } })

let calls: Call[]
const resourceCalls = () => requested(calls).filter((r) => !r.endsWith('/jsonapi'))

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  const es = { ...pageNode, attributes: { ...pageNode.attributes, body: { value: '<p>Druxt renderiza Drupal.</p>', processed: '<p>Druxt renderiza Drupal.</p>' } } }
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(pageNode),
    'GET /es/jsonapi': index('/es', ['node--page']),
    [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual(es),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})

afterEach(() => vi.restoreAllMocks())

describe('DruxtRouterEntity', () => {
  it('renders a route\'s entity in the full mode, its fields through DruxtEntity', async () => {
    const wrapper = await mountSuspended(DruxtRouterEntityComponent as Component, { props: { route: route(), path: '/about-druxt' } })
    await settle(() => expect(wrapper.find('.druxt-field__item--text').exists()).toBe(true))
    expect(wrapper.find('.druxt-field__item--text').element.innerHTML).toBe('<p>Druxt renders Drupal.</p>')
    expect(wrapper.findComponent({ name: 'DruxtEntity' }).props()).toMatchObject({ type: 'node--page', uuid: PAGE_UUID, mode: 'full' })
    expect(resourceCalls().map((r) => r.split('?')[0])).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
  })

  // The entity's langcode is Drupal's, `en` on a site with no prefix: the URL's prefix is what the request goes under.
  it('loads the entity under the wrapper\'s langcode, the URL\'s prefix, never the route entity\'s langcode', async () => {
    const spanish = await mountSuspended(DruxtRouterEntityComponent as Component, { props: { route: route('en'), langcode: 'es' } })
    await settle(() => expect(spanish.find('.druxt-field__item--text').exists()).toBe(true))
    expect(spanish.find('.druxt-field__item--text').text()).toBe('Druxt renderiza Drupal.')
    expect(spanish.findComponent({ name: 'DruxtEntity' }).props('langcode')).toBe('es')

    const none = await mountSuspended(DruxtRouterEntityComponent as Component, { props: { route: route('es') } })
    await settle(() => expect(none.find('.druxt-field__item--text').exists()).toBe(true))
    expect(none.findComponent({ name: 'DruxtEntity' }).props('langcode')).toBeUndefined()
    expect(resourceCalls().map((r) => r.split('?')[0])).toEqual([`GET /es/jsonapi/node/page/${PAGE_UUID}`, `GET /jsonapi/node/page/${PAGE_UUID}`])
  })

  it('renders nothing for a route with no entity, and warns once in development', async () => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
    const first = await mountSuspended(DruxtRouterEntityComponent as Component, { props: { route: { component: 'druxt-entity', label: 'Nothing' } } })
    await mountSuspended(DruxtRouterEntityComponent as Component, { props: { route: { component: 'druxt-entity', props: { type: 'node--page' } } } })
    await settle()
    expect(first.html()).toBe('')
    expect(first.findComponent({ name: 'DruxtEntity' }).exists()).toBe(false)
    expect(resourceCalls()).toEqual([])
    const warned = warn.mock.calls.filter((args) => args.join(' ').includes('DRUXT_E04002: DruxtRouterEntity'))
    expect(warned).toHaveLength(1)
  })
})

// What a views row, a menu or a site's own list renders for an entity: the contract its rows are held to.
describe('the row contract', () => {
  it('renders the teaser wrapper given exactly a type, a uuid, the teaser mode and a langcode', async () => {
    const Teaser = defineComponent({ name: 'DruxtEntityNodePageTeaser', setup: (_props, { slots }) => () => h('article', { class: 'teaser' }, slots.default?.()) })
    const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePageTeaser: Teaser } }) as Component
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Row, { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser', langcode: 'es' }),
    }))
    await settle(() => expect(wrapper.find('article.teaser .druxt-field__item--text').exists()).toBe(true))
    expect(wrapper.find('article.teaser').classes()).toEqual(['teaser', 'druxt-entity', 'druxt-entity--teaser', 'druxt-entity--node--page'])
    expect(wrapper.find('.druxt-field__item--text').text()).toBe('Druxt renderiza Drupal.')
  })
})
