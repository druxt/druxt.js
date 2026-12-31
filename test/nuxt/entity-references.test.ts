// cspell:ignore fieldsets (JSON:API's sparse fieldsets)
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp, useRuntimeConfig } from '#imports'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema, SchemaField } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { useDruxtEntity } from '../../packages/entity/src/runtime/composables'
import { druxtEntityProps } from '../../packages/entity/src/runtime/props'
import { BASE_URL, drupal, index, individual, json, requested } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { nest, settle } from './helpers'
import { INHERITED_KEYS } from '../inherited'

enableAutoUnmount(afterEach)

/** A field of a display schema, with its storage and field settings. */
const field = (id: string, type: string, display: Record<string, unknown> = {}, storage?: Record<string, unknown>, config: Record<string, unknown> = {}, cardinality = 1): SchemaField => ({
  id, type, label: { text: null, position: 'hidden' }, description: null, required: false, weight: 0, cardinality, thirdPartySettings: {},
  settings: { config, display, ...(storage ? { storage } : {}) },
} as unknown as SchemaField)

/** A display schema. */
const display = (resourceType: string, mode: string, fields: SchemaField[]): Schema => {
  const [entityType, bundle] = resourceType.split('--') as [string, string]
  return { id: `${resourceType}--${mode}--view`, resourceType, fields, groups: [], config: { entityType, bundle, mode, schemaType: 'view', filter: [], href: '' } } as unknown as Schema
}

const RECIPE = 'c0c0c0c0-0000-4000-8000-000000000001'
const TAG = 'c0c0c0c0-0000-4000-8000-000000000002'
const OTHER_TAG = 'c0c0c0c0-0000-4000-8000-000000000003'
const MEDIA = 'c0c0c0c0-0000-4000-8000-000000000004'
const FILE = 'c0c0c0c0-0000-4000-8000-000000000005'
const CATEGORY = 'c0c0c0c0-0000-4000-8000-000000000006'

const tags = field('field_tags', 'entity_reference_label', { link: true }, { target_type: 'taxonomy_term' }, { handler_settings: { target_bundles: { tags: 'tags' } } }, -1)
const SCHEMAS: Record<string, Schema> = {
  'node--recipe--default--view': display('node--recipe', 'default', [
    field('field_summary', 'text_default'),
    field('field_media_image', 'entity_reference_entity_view', { view_mode: 'responsive_3x2' }, { target_type: 'media' }, { handler_settings: { target_bundles: { image: 'image' } } }),
    field('field_recipe_category', 'entity_reference_label', { link: true }, { target_type: 'taxonomy_term' }, { handler_settings: { target_bundles: { recipe_category: 'recipe_category' } } }, -1),
    tags,
  ]),
  'media--image--responsive_3x2--view': display('media--image', 'responsive_3x2', [field('field_media_image', 'image', {}, { target_type: 'file' })]),
  'taxonomy_term--tags--default--view': display('taxonomy_term--tags', 'default', [field('description', 'text_default')]),
  'taxonomy_term--recipe_category--default--view': display('taxonomy_term--recipe_category', 'default', [field('description', 'text_default')]),
}

const term = (bundle: string, id: string, name: string, tid: number): FakeResource => ({
  type: `taxonomy_term--${bundle}`, id, attributes: { name, path: { alias: `/tags/${name.toLowerCase()}` }, drupal_internal__tid: tid, description: { value: 'A term.', processed: '<p>A term.</p>' } },
})
const RESOURCES: FakeResource[] = [
  term('tags', TAG, 'Pastry', 1),
  term('tags', OTHER_TAG, 'Egg', 2),
  term('recipe_category', CATEGORY, 'Mains', 3),
  { type: 'media--image', id: MEDIA, attributes: { name: 'Quiche' }, relationships: { field_media_image: { data: { type: 'file--file', id: FILE, meta: { alt: 'A quiche' } } as never } } },
  { type: 'file--file', id: FILE, attributes: { filename: 'quiche.jpg', uri: { value: 'public://quiche.jpg', url: '/sites/default/files/quiche.jpg' } } },
]
const recipe: FakeResource = {
  type: 'node--recipe',
  id: RECIPE,
  attributes: { title: 'Quiche', field_summary: { value: 'Eggs.', processed: '<p>Eggs.</p>' } },
  relationships: {
    field_media_image: { data: { type: 'media--image', id: MEDIA } },
    field_recipe_category: { data: [{ type: 'taxonomy_term--recipe_category', id: CATEGORY }] },
    field_tags: { data: [{ type: 'taxonomy_term--tags', id: TAG }, { type: 'taxonomy_term--tags', id: OTHER_TAG }] },
  },
}

let calls: Call[]
const resourceCalls = () => requested(calls).filter((r) => !r.endsWith('/jsonapi'))
const param = (call: string, name: string) => new URL(`${BASE_URL}${call.split(' ')[1]}`).searchParams.get(name)

const site = (resource: FakeResource = recipe, related: FakeResource[] = RESOURCES) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category']),
    [`GET /jsonapi/node/recipe/${RECIPE}`]: individual(resource, related),
    ...Object.fromEntries(related.map((r) => [`GET /jsonapi/${r.type.replace('--', '/')}/${r.id}`, individual(r, related)])),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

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
  site()
})

afterEach(() => vi.restoreAllMocks())

const Entity = nest(DruxtEntityComponent as Component)

describe('a display\'s references', () => {
  it('renders the entity and every reference its display shows from one request', async () => {
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--field-tags a')).toHaveLength(2))
    expect(wrapper.findAll('.druxt-field__item--field-tags a').map((a) => a.text())).toEqual(['Pastry', 'Egg'])
    expect(wrapper.find('.druxt-field__item--field-recipe-category a').text()).toBe('Mains')
    expect(wrapper.find('img').attributes()).toMatchObject({ src: 'https://drupal.test/sites/default/files/quiche.jpg', alt: 'A quiche' })
    await settle()
    expect(resourceCalls()).toHaveLength(1)
    const call = resourceCalls()[0]!
    expect(param(call, 'include')!.split(',').sort()).toEqual(['field_media_image', 'field_media_image.field_media_image', 'field_recipe_category', 'field_tags'])
    // A label needs its target's label and path, the internal id its path falls back to.
    expect(param(call, 'fields[taxonomy_term--tags]')).toBe('name,path,drupal_internal__tid')
    expect(param(call, 'fields[taxonomy_term--recipe_category]')).toBe('name,path,drupal_internal__tid')
    // A referenced entity rendered in a view mode, and a file, are requested whole.
    expect(param(call, 'fields[media--image]')).toBeNull()
    expect(param(call, 'fields[file--file]')).toBeNull()
  })

  it('stores a label\'s target as partial, and a referenced entity in a view mode as full', async () => {
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    const store = useDruxtStore()
    expect(store.resources['taxonomy_term--tags']![TAG]!.undefined!._druxt_partial).toBeTypeOf('number')
    expect(Object.keys(store.peekResource({ type: 'taxonomy_term--tags', id: TAG })!.attributes!)).toEqual(['name', 'path', 'drupal_internal__tid'])
    expect(store.resources['media--image']![MEDIA]!.undefined!._druxt_full).toBeTypeOf('number')
    expect(store.resources['file--file']![FILE]!.undefined!._druxt_full).toBeTypeOf('number')
  })

  it('follows a referenced entity\'s own references only as deep as query.depth', async () => {
    const one = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, settings: { query: { depth: 1 } } } })
    await settle(() => expect(one.find('img').exists()).toBe(true))
    await settle()
    const first = resourceCalls()[0]!
    expect(param(first, 'include')!.split(',').sort()).toEqual(['field_media_image', 'field_recipe_category', 'field_tags'])
    // The media's file is its own request.
    expect(resourceCalls().filter((r) => r.includes('/file/file/'))).toHaveLength(1)
  })

  it('asks for the label fields of a label that points at the entity\'s own type in the entity\'s own fieldset', async () => {
    SCHEMAS['node--recipe--full--view'] = display('node--recipe', 'full', [
      field('field_summary', 'text_default'),
      field('field_related_recipes', 'entity_reference_label', { link: true }, { target_type: 'node' }, { handler_settings: { target_bundles: { recipe: 'recipe' } } }, -1),
    ])
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'full' } })
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    const fields = param(resourceCalls()[0]!, 'fields[node--recipe]')!.split(',')
    expect(fields).toEqual(expect.arrayContaining(['title', 'path', 'drupal_internal__nid', 'field_related_recipes']))
    // Never a sparse fieldset of its own for the requested type, which would limit the entity itself.
    expect(new URL(`${BASE_URL}${resourceCalls()[0]!.split(' ')[1]}`).searchParams.getAll('fields[node--recipe]')).toHaveLength(1)
    delete SCHEMAS['node--recipe--full--view']
  })

  it.each([[2], [1]])('renders a related entity of its own type in another view mode from one request, each with its display\'s fields, at depth %i', async (depth) => {
    const SIBLING = 'c0c0c0c0-0000-4000-8000-000000000007'
    SCHEMAS['node--recipe--full--view'] = display('node--recipe', 'full', [
      field('field_summary', 'text_default'),
      field('field_related', 'entity_reference_entity_view', { view_mode: 'teaser' }, { target_type: 'node' }, { handler_settings: { target_bundles: { recipe: 'recipe' } } }),
    ])
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [field('field_teaser', 'text_default')])
    const sibling: FakeResource = { type: 'node--recipe', id: SIBLING, attributes: { title: 'Tart', langcode: 'en', drupal_internal__nid: 2, path: { alias: '/tart' }, field_summary: { value: 'Not shown', processed: '<p>Not shown</p>' }, field_teaser: { value: 'Short.', processed: '<p>Short.</p>' } } }
    site({ ...recipe, relationships: { ...recipe.relationships, field_related: { data: { type: 'node--recipe', id: SIBLING } } }, attributes: { ...recipe.attributes, field_teaser: { value: 'Hidden', processed: '<p>Hidden</p>' } } }, [...RESOURCES, sibling])
    try {
      const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'full', settings: { query: { depth } } } })
      await settle(() => expect(wrapper.find('.druxt-field__item--field-teaser').exists()).toBe(true))
      expect(wrapper.find('.druxt-field__item--field-teaser').text()).toBe('Short.')
      expect(wrapper.find('.druxt-field__item--field-summary').text()).toBe('Eggs.')
      await settle()
      expect(resourceCalls()).toHaveLength(1)
      // One fieldset for the type, serving both: the root's display and the teaser's.
      expect(param(resourceCalls()[0]!, 'fields[node--recipe]')!.split(',')).toEqual(expect.arrayContaining(['field_summary', 'field_related', 'field_teaser', 'title', 'path', 'drupal_internal__nid']))
    } finally {
      delete SCHEMAS['node--recipe--full--view']
      delete SCHEMAS['node--recipe--teaser--view']
    }
  })

  it.each([[true], [false]])('leaves a display component with no field out of the fieldset, so the include serves (component %s)', async (withComponent) => {
    const SIBLING = 'c0c0c0c0-0000-4000-8000-000000000008'
    // Content Moderation's extra field: a display component with no field definition, which Drupal never returns.
    const extra = withComponent ? [{ ...field('content_moderation_control', 'string'), type: null } as unknown as SchemaField] : []
    SCHEMAS['node--recipe--full--view'] = display('node--recipe', 'full', [
      ...extra,
      field('field_summary', 'text_default'),
      field('field_related', 'entity_reference_entity_view', { view_mode: 'teaser' }, { target_type: 'node' }, { handler_settings: { target_bundles: { recipe: 'recipe' } } }),
    ])
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [...extra, field('field_teaser', 'text_default')])
    const sibling: FakeResource = { type: 'node--recipe', id: SIBLING, attributes: { title: 'Tart', langcode: 'en', drupal_internal__nid: 2, path: { alias: '/tart' }, field_teaser: { value: 'Short.', processed: '<p>Short.</p>' } } }
    site({ ...recipe, relationships: { ...recipe.relationships, field_related: { data: { type: 'node--recipe', id: SIBLING } } } }, [...RESOURCES, sibling])
    try {
      const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'full' } })
      await settle(() => expect(wrapper.find('.druxt-field__item--field-teaser').exists()).toBe(true))
      await settle()
      expect(resourceCalls()).toHaveLength(1)
      expect(param(resourceCalls()[0]!, 'fields[node--recipe]')!.split(',')).not.toContain('content_moderation_control')
    } finally {
      delete SCHEMAS['node--recipe--full--view']
      delete SCHEMAS['node--recipe--teaser--view']
    }
  })

  it('keeps the site\'s fieldset maps when an include\'s targets are unknown, as for a uid with no storage, and renders the label from the one request', async () => {
    const AUTHOR = 'c0c0c0c0-0000-4000-8000-000000000009'
    // A base field's label: the generator gives it no storage, so the planner cannot name the target type.
    SCHEMAS['node--recipe--full--view'] = display('node--recipe', 'full', [field('field_summary', 'text_default'), field('uid', 'entity_reference_label', { link: false })])
    const author: FakeResource = { type: 'user--user', id: AUTHOR, attributes: { display_name: 'Chef', path: { alias: '/user/2' }, drupal_internal__uid: 2 } }
    site({ ...recipe, relationships: { ...recipe.relationships, uid: { data: { type: 'user--user', id: AUTHOR } } } }, [...RESOURCES, author])
    try {
      // The site names the label's fields, so the one request serves the label too. A map short of them costs the label a request of its own.
      const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'full', settings: { query: { fields: [['user--user', ['display_name', 'path', 'drupal_internal__uid']]] } } } })
      await settle(() => expect(wrapper.find('.druxt-field__item--uid').exists()).toBe(true))
      expect(wrapper.find('.druxt-field__item--uid').text()).toBe('Chef')
      await settle()
      expect(resourceCalls()).toEqual([expect.stringContaining('/jsonapi/node/recipe/')])
      const call = resourceCalls()[0]!
      expect(param(call, 'include')!.split(',')).toContain('uid')
      // The planner cannot narrow the response's types, so the site's map for the user stays in the request.
      expect(param(call, 'fields[user--user]')).toBe('display_name,path,drupal_internal__uid')
    } finally {
      delete SCHEMAS['node--recipe--full--view']
    }
  })

  it('includes nothing with query.depth 0, as before', async () => {
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, settings: { query: { depth: 0 } } } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--field-tags a')).toHaveLength(2))
    expect(param(resourceCalls()[0]!, 'include')).toBeNull()
    // Each reference is its own request. The media's own request includes its file, by the media's default depth.
    expect(resourceCalls().map((r) => r.split('?')[0])).toEqual([
      `GET /jsonapi/node/recipe/${RECIPE}`,
      `GET /jsonapi/taxonomy_term/recipe_category/${CATEGORY}`,
      `GET /jsonapi/taxonomy_term/tags/${TAG}`,
      `GET /jsonapi/taxonomy_term/tags/${OTHER_TAG}`,
      `GET /jsonapi/media/image/${MEDIA}`,
    ])
  })
})

// A dynamic entity reference, or any reference whose targets span types, includes by its field name all the same.
// The core store is the one copy of each resource in the payload, and the schema store of each schema.
describe('the payload', () => {
  it('holds each entity and schema by reference in the module state, never as a copy', async () => {
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle()
    const states = Object.entries(useNuxtApp().payload.data)
      .filter(([key, value]) => key.startsWith('druxt:DruxtEntity:') && value)
      .map(([, value]) => (value as { state: Record<string, unknown> }).state)
    expect(states.length).toBeGreaterThan(3)
    const recipeState = states.find((state) => (state.entity as { id?: string }).id === RECIPE)!
    expect(recipeState).toEqual({
      entity: {
        type: 'node--recipe',
        id: RECIPE,
        prefix: undefined,
        fields: [['title', 'field_summary'], ['field_media_image', 'field_recipe_category', 'field_tags']],
        included: expect.arrayContaining([['media--image', MEDIA, [['name'], ['field_media_image']]], ['file--file', FILE, [['filename', 'uri'], null]], ['taxonomy_term--tags', TAG, [['name', 'path', 'drupal_internal__tid'], null]]]),
      },
      display: { id: 'node--recipe--default--view', prefix: '' },
      notice: null,
      // The heading subtree's order: the entities rendered inside the recipe in a view mode, by type, id and display.
      headings: { lang: '', entries: [{ type: 'node--recipe', id: RECIPE, schema: '' }, { type: 'media--image', id: MEDIA, schema: 'media--image--responsive_3x2--view', parent: `node--recipe:${RECIPE}`, field: 'field_media_image' }] },
    })
    // No module state carries an entity's values or a schema's settings, only field names.
    expect(JSON.stringify(states)).not.toContain('Quiche')
    expect(JSON.stringify(states)).not.toContain('Eggs.')
    expect(JSON.stringify(states)).not.toContain('text_default')
    expect(useDruxtStore().peekResource({ type: 'node--recipe', id: RECIPE })!.attributes!.title).toBe('Quiche')
    expect(useDruxtSchemaStore().schemas['']!['node--recipe--default--view']).toBeDefined()
  })

  // The recipe is off the route and adds no ids. An entity inside it is off the route too and has no `headingIds`,
  // so it could never be the root of a heading subtree.
  it('holds no heading order for an entity rendered inside another that could not root a subtree', async () => {
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle()
    const inside = Object.entries(useNuxtApp().payload.data)
      .filter(([key, value]) => key.startsWith('druxt:DruxtEntity:') && value)
      .map(([, value]) => (value as { state: { entity: { type: string, id: string }, headings: unknown } }).state)
      .filter((state) => state.entity.id !== RECIPE)
    // The two tags, the category, the media and its file.
    expect(inside.map((state) => state.entity.id).sort()).toEqual([TAG, OTHER_TAG, MEDIA, FILE, CATEGORY])
    expect(inside.map((state) => [state.entity.type, state.headings])).toEqual(inside.map((state) => [state.entity.type, null]))
  })

  // A site wrapper that records the entity it receives, for the server's render and the browser's alike.
  const seen: Array<Record<string, unknown>> = []
  const Recorder = defineComponent({ props: druxtEntityProps, setup: (props, { slots }) => () => { seen.push(props.entity as never); return h('article', slots.default?.()) } })
  const Recorded = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Recorder } }) as Component
  const Page = defineComponent({ setup: () => () => h(Recorded, { type: 'node--recipe', uuid: RECIPE }) })

  /** The recipe module's payload entry and key, after a first render, as the server leaves it. */
  const serverRender = async () => {
    const first = await mountSuspended(Page)
    await settle(() => expect(first.find('img').exists()).toBe(true))
    await settle()
    const [key, entry] = Object.entries(useNuxtApp().payload.data).find(([k, value]) => k.startsWith('druxt:DruxtEntity:') && (value as { state?: { entity?: { id?: string } } })?.state?.entity?.id === RECIPE)!
    first.unmount()
    seen.length = 0
    return { key, entry: entry as { state: Record<string, unknown> } }
  }
  /** Renders the recipe from a payload entry, hydrating, as the browser does. */
  const hydrate = async (key: string, entry: unknown) => {
    clearNuxtData()
    const nuxtApp = useNuxtApp()
    nuxtApp.payload.data[key] = entry
    calls.length = 0
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(Page)
      await settle()
      return { wrapper, seen }
    } finally {
      nuxtApp.isHydrating = false
    }
  }

  it('restores the entity with the fields the server rendered, though the store has merged more since', async () => {
    const { key, entry } = await serverRender()
    // A later read in the same render merges another field into the stored recipe.
    useDruxtStore().addResource({ resource: { data: { type: 'node--recipe', id: RECIPE, attributes: { field_merged: 'Later' } } }, partial: true })
    // And into an included tag.
    useDruxtStore().addResource({ resource: { data: { type: 'taxonomy_term--tags', id: TAG, attributes: { description: { value: 'Later.' } } } }, partial: true })
    const { seen } = await hydrate(key, entry)
    const entity = seen.at(-1) as { attributes: Record<string, unknown>, included: Array<{ id: string, attributes: Record<string, unknown> }> }
    expect(Object.keys(entity.attributes)).toEqual(['title', 'field_summary'])
    expect(Object.keys(entity.included.find((item) => item.id === TAG)!.attributes)).toEqual(['name', 'path', 'drupal_internal__tid'])
    expect(resourceCalls().filter((r) => r.includes('/node/recipe/'))).toEqual([])
  })

  it('fetches the entity again when the store lacks it and the payload holds no copy', async () => {
    const { key, entry } = await serverRender()
    useDruxtStore().clearCache()
    const { wrapper } = await hydrate(key, entry)
    // Hydration ends.
    await useNuxtApp().callHook('app:suspense:resolve')
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    expect(resourceCalls().filter((r) => r.includes('/node/recipe/'))).toHaveLength(1)
  })

  it('loads the display again when the schema store lacks it and the payload holds no copy, with no read of the entity', async () => {
    const { key, entry } = await serverRender()
    useDruxtSchemaStore().flushSchemas()
    // The browser parses the server's payload, so the entry is not one its own reads made.
    const { wrapper } = await hydrate(key, JSON.parse(JSON.stringify(entry)))
    await useNuxtApp().callHook('app:suspense:resolve')
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    expect(useDruxtSchemaStore().schemas['']!['node--recipe--default--view']).toBeDefined()
    expect(resourceCalls().filter((r) => r.includes('/node/recipe/'))).toEqual([])
  })

  it('renders another entity with the same inputs, mounted after the schemas of a hydrated page were flushed', async () => {
    const { key, entry } = await serverRender()
    clearNuxtData()
    const nuxtApp = useNuxtApp()
    nuxtApp.payload.data[key] = JSON.parse(JSON.stringify(entry))
    calls.length = 0
    const open = ref(false)
    nuxtApp.isHydrating = true
    let wrapper
    try {
      wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Recorded, { type: 'node--recipe', uuid: RECIPE }), open.value ? h('aside', h(Recorded, { type: 'node--recipe', uuid: RECIPE })) : undefined]) }))
      await settle()
    } finally {
      nuxtApp.isHydrating = false
    }
    useDruxtSchemaStore().flushSchemas()
    open.value = true
    await settle(() => expect(wrapper!.find('aside .druxt-field__item--field-summary').exists()).toBe(true))
    expect(resourceCalls().filter((r) => r.includes('/node/recipe/'))).toEqual([])
  })

  it('loads no display again for a resource type that has none', async () => {
    const mountFile = () => mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityComponent as Component, { type: 'file--file', uuid: FILE }) }))
    const first = await mountFile()
    await settle(() => expect(resourceCalls()).toHaveLength(1))
    await settle()
    const [key, entry] = Object.entries(useNuxtApp().payload.data).find(([k, held]) => held && k.startsWith('druxt:DruxtEntity:') && k.includes(FILE))!
    first.unmount()
    await settle()
    clearNuxtData()
    useNuxtApp().payload.data[key] = entry
    const imported = vi.mocked(useNuxtApp().$druxtSchema.import)
    imported.mockClear()
    useNuxtApp().isHydrating = true
    try {
      await mountFile()
      await settle()
    } finally {
      useNuxtApp().isHydrating = false
    }
    expect(imported.mock.calls).toEqual([])
    expect(resourceCalls()).toHaveLength(1)
  })

  // Core reads a restore miss again once per instance and key, and never for data the instance fetched itself.
  it('reads nothing again for a miss on data the page itself just fetched, when the store never keeps the resource', async () => {
    const store = useDruxtStore()
    const addResource = store.addResource
    // A store that keeps nothing of the recipe, so every restore misses.
    vi.spyOn(store, 'addResource').mockImplementation((payload) => {
      if (payload.resource?.data?.type !== 'node--recipe') addResource.call(store, payload)
    })
    const Two = defineComponent({ setup: () => () => h('main', [h(Recorded, { type: 'node--recipe', uuid: RECIPE }), h(Recorded, { type: 'node--recipe', uuid: RECIPE })]) })
    await mountSuspended(Two)
    await settle()
    await settle()
    expect(resourceCalls().filter((r) => r.includes('/node/recipe/'))).toHaveLength(1)
  })

  // A prerendered page's own payload carries no store, so its copy holds what Drupal denied too.
  it('renders no item for a reference a prerender\'s copy names as denied, with no request', async () => {
    const DENIED = 'c0c0c0c0-0000-4000-8000-0000000000de'
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [
      field('field_summary', 'text_default'),
      { ...field('field_recipe_category', 'entity_reference_label', {}, { target_type: 'taxonomy_term' }, { handler_settings: { target_bundles: { recipe_category: 'recipe_category' } } }), label: { text: 'Category', position: 'above' } } as SchemaField,
    ])
    const copy = { ...recipe, relationships: { field_recipe_category: { data: { type: 'taxonomy_term--recipe_category', id: DENIED } } } }
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--recipe', RECIPE, 'teaser', undefined, undefined, 0])}:bare`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: [], settings: { query: {} }, wrapperProps: [], listens: false,
      state: { entity: { copy, omitted: [{ type: 'taxonomy_term--recipe_category', id: DENIED }] }, display: { id: 'node--recipe--teaser--view', prefix: '', copy: SCHEMAS['node--recipe--teaser--view'] }, notice: null },
    }
    nuxtApp.isHydrating = true
    let wrapper
    try {
      wrapper = await mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityComponent as Component, { type: 'node--recipe', uuid: RECIPE, mode: 'teaser', wrapper: false }) }))
      await settle(() => expect(wrapper!.find('.druxt-field__item--field-summary').exists()).toBe(true))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(wrapper!.html()).not.toContain('field-recipe-category')
    expect(calls).toHaveLength(0)
  })
})

describe('a reference whose targets span types', () => {
  const PAGE = 'c0c0c0c0-0000-4000-8000-000000000007'
  const ABSENT = 'c0c0c0c0-0000-4000-8000-000000000008'
  const page: FakeResource = { type: 'node--page', id: PAGE, attributes: { title: 'About', path: { alias: '/about' }, drupal_internal__nid: 7 } }
  const absent: FakeResource = { type: 'node--page', id: ABSENT, attributes: { title: 'Elsewhere', path: { alias: '/elsewhere' }, drupal_internal__nid: 8 } }
  const related = field('field_related', 'entity_reference_label', { link: true }, { exclude_entity_types: false, entity_type_ids: { node: 'node', taxonomy_term: 'taxonomy_term' } }, { node: { handler_settings: { target_bundles: { page: 'page' } } }, taxonomy_term: { handler_settings: { target_bundles: { tags: 'tags' } } } }, -1)
  const mixed: FakeResource = { ...recipe, relationships: { field_related: { data: [{ type: 'node--page', id: PAGE }, { type: 'taxonomy_term--tags', id: TAG }] } } }

  beforeEach(() => {
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [related])
    SCHEMAS['node--page--default--view'] = display('node--page', 'default', [])
  })

  it('renders each target, of either type, from one request with a sparse fieldset per type', async () => {
    site(mixed, [...RESOURCES, page])
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' } })
    await settle(() => expect(wrapper.findAll('.druxt-field__item--field-related a').map((a) => a.text())).toEqual(['About', 'Pastry']))
    await settle()
    expect(resourceCalls()).toHaveLength(1)
    const call = resourceCalls()[0]!
    expect(param(call, 'include')).toBe('field_related')
    expect(param(call, 'fields[node--page]')).toBe('title,path,drupal_internal__nid')
    expect(param(call, 'fields[taxonomy_term--tags]')).toBe('name,path,drupal_internal__tid')
  })

  it('gives a wrapper each target from the store, whatever its type, and fetches only what the document lacked', async () => {
    // Drupal includes the page and the tag, and the third target is not in the document.
    const loaded: string[][] = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const { related, loadRelated } = useDruxtEntity(props)
        loadRelated('field_related').then((resources) => loaded.push(resources.map((r) => String(r.attributes?.title ?? r.attributes?.name))))
        return () => h('ul', related('field_related').map((r) => h('li', String(r.attributes?.title ?? r.attributes?.name))))
      },
    })
    const fake = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'node--page', 'taxonomy_term--tags']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual({ ...mixed, relationships: { field_related: { data: [...(mixed.relationships!.field_related!.data as never[]), { type: 'node--page', id: ABSENT }] } } }, [...RESOURCES, page]),
      [`GET /jsonapi/node/page/${ABSENT}`]: individual(absent),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Wrapper } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Row, { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' }) }))
    await settle(() => expect(loaded.at(-1)).toEqual(['About', 'Pastry', 'Elsewhere']))
    // Once fetched, the store holds the third too.
    await settle(() => expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['About', 'Pastry', 'Elsewhere']))
    expect(resourceCalls().map((r) => r.split('?')[0])).toEqual([`GET /jsonapi/node/recipe/${RECIPE}`, `GET /jsonapi/node/page/${ABSENT}`])
  })
})

// Drupal leaves a denied target out of `included` and names it in `meta.omitted`, and gives a deleted one the id
// `missing`, so the entity's request tells which items have nothing to render.
describe('denied and missing references', () => {
  const DENIED = 'c0c0c0c0-0000-4000-8000-0000000000dd'
  /** The recipe's response, its omitted targets named in `meta.omitted` as Drupal names them. */
  const withOmitted = (resource: FakeResource, omitted: Array<{ type: string, id: string }>) => (call: Call) => {
    const response = individual(resource, RESOURCES) as (call: Call) => Response
    return (async () => {
      const document = await response(call).json() as Record<string, unknown>
      const links = Object.fromEntries(omitted.map(({ type, id }, i) => [`item${i}`, { href: `${BASE_URL}/jsonapi/${type.replace('--', '/')}/${id}`, meta: { rel: 'item', detail: 'The current user is not allowed to view this relationship.' } }]))
      return json({ ...document, meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: { help: { href: 'https://www.drupal.org/docs/8/modules/json-api/filtering#filters-access-control' }, ...links } } } })
    })()
  }
  const fake = (resource: FakeResource, omitted: Array<{ type: string, id: string }>) => {
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: withOmitted(resource, omitted),
      ...Object.fromEntries(RESOURCES.map((r) => [`GET /jsonapi/${r.type.replace('--', '/')}/${r.id}`, individual(r, RESOURCES)])),
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
  }

  it('renders no item and no label for a single reference Drupal denied, with no request for it', async () => {
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [
      field('field_summary', 'text_default'),
      { ...field('field_recipe_category', 'entity_reference_label', {}, { target_type: 'taxonomy_term' }, { handler_settings: { target_bundles: { recipe_category: 'recipe_category' } } }), label: { text: 'Category', position: 'above' } } as SchemaField,
    ])
    fake({ ...recipe, relationships: { field_recipe_category: { data: { type: 'taxonomy_term--recipe_category', id: DENIED } } } }, [{ type: 'taxonomy_term--recipe_category', id: DENIED }])
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' } })
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    await settle()
    expect(wrapper.html()).not.toContain('field-recipe-category')
    expect(wrapper.text()).not.toContain('Category')
    expect(resourceCalls()).toHaveLength(1)
  })

  // A target the entity's request neither includes nor names as omitted is read by its own nested entity.
  it('renders no item for a referenced entity Drupal denies when its own display is read', async () => {
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [
      field('field_summary', 'text_default'),
      field('field_media_image', 'entity_reference_entity_view', { view_mode: 'responsive_3x2' }, { target_type: 'media' }, { handler_settings: { target_bundles: { image: 'image' } } }),
      field('field_tags', 'entity_reference_entity_view', { view_mode: 'default' }, { target_type: 'taxonomy_term' }, { handler_settings: { target_bundles: { tags: 'tags' } } }, -1),
    ])
    const refused = () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403)
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual(recipe, []),
      [`GET /jsonapi/media/image/${MEDIA}`]: refused,
      [`GET /jsonapi/taxonomy_term/tags/${TAG}`]: individual(RESOURCES[0]!, []),
      [`GET /jsonapi/taxonomy_term/tags/${OTHER_TAG}`]: refused,
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' } })
    await settle(() => expect(wrapper.find('ul > li').text()).toContain('A term.'))
    await settle()
    expect(resourceCalls()).toHaveLength(4)
    expect(wrapper.findAll('ul > li')).toHaveLength(1)
    expect(wrapper.find('ul > li').classes()).toContain('druxt-field__item--field-tags')
    expect(wrapper.find('.druxt-field__item--field-media-image').exists()).toBe(false)
  })

  // The parent holds the entity, so a later read changes nothing of it but what Drupal denied.
  it('leaves out a target that a later read finds denied, for an entity the parent gave', async () => {
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [{ ...tags, label: { text: 'Tags', position: 'above' } } as SchemaField])
    const entity = { ...recipe, relationships: { field_tags: { data: [{ type: 'taxonomy_term--tags', id: TAG }, { type: 'taxonomy_term--tags', id: OTHER_TAG }] } } }
    fake(entity, [])
    const store = useDruxtStore()
    for (const data of RESOURCES.filter((item) => item.type === 'taxonomy_term--tags')) store.addResource({ resource: { data } as never })
    store.addResource({ resource: { data: entity } as never })
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', modelValue: entity, mode: 'teaser' } })
    await settle(() => expect(wrapper.findAll('ul > li')).toHaveLength(2))
    // The entity renders again with the same inputs.
    await wrapper.setProps({ 'data-again': 'yes' } as never)
    await settle()
    store.addResource({ resource: { data: entity, meta: { omitted: { links: { item: { href: `${BASE_URL}/jsonapi/taxonomy_term/tags/${OTHER_TAG}` } } } } } as never })
    await settle(() => expect(wrapper.findAll('ul > li')).toHaveLength(1))
  })

  it('renders one list item of three when one target is denied and one is missing', async () => {
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [{ ...tags, label: { text: 'Tags', position: 'above' } } as SchemaField])
    fake({ ...recipe, relationships: { field_tags: { data: [{ type: 'taxonomy_term--tags', id: DENIED }, { type: 'taxonomy_term--tags', id: TAG }, { type: 'taxonomy_term--tags', id: 'missing' }] } } }, [{ type: 'taxonomy_term--tags', id: DENIED }])
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' } })
    await settle(() => expect(wrapper.findAll('ul > li').map((li) => li.text())).toEqual(['Pastry']))
    await settle()
    expect(wrapper.find('.druxt-field__label').text()).toBe('Tags')
    expect(resourceCalls()).toHaveLength(1)
  })

  // The media's file arrives, or is denied, in the recipe's request, whose document names the denial.
  it('renders no image for a media whose file the recipe\'s request names as denied, one level down, with no request', async () => {
    const DENIED_FILE = 'c0c0c0c0-0000-4000-8000-0000000000df'
    const media = RESOURCES.find((r) => r.type === 'media--image')!
    const deniedMedia = { ...media, relationships: { field_media_image: { data: { type: 'file--file', id: DENIED_FILE } } } }
    const original = [...RESOURCES]
    RESOURCES.splice(RESOURCES.indexOf(media), 1, deniedMedia as FakeResource)
    try {
      fake(recipe, [{ type: 'file--file', id: DENIED_FILE }])
      const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE } })
      await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
      await settle()
      expect(wrapper.find('img').exists()).toBe(false)
      expect(resourceCalls().filter((r) => r.includes('/file/file/'))).toEqual([])
    } finally {
      RESOURCES.splice(0, RESOURCES.length, ...original)
    }
  })

  it('renders no list and no label when every target is denied or missing', async () => {
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [field('field_summary', 'text_default'), { ...tags, label: { text: 'Tags', position: 'above' } } as SchemaField])
    fake({ ...recipe, relationships: { field_tags: { data: [{ type: 'taxonomy_term--tags', id: DENIED }, { type: 'taxonomy_term--tags', id: 'missing' }] } } }, [{ type: 'taxonomy_term--tags', id: DENIED }])
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' } })
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    await settle()
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Tags')
  })
})

// query.schema auto: the display's fields and every field the site's wrappers read, by the build's scan.
describe('query.schema', () => {
  it('asks for every field when a registered wrapper is missing from the build\'s map', async () => {
    wrapperFields({})
    const wrapper = await mount()
    await settle(() => expect(wrapper.find('.other').text()).toBe('Not asked for.'))
    expect(rootFields()).toBeUndefined()
  })

  const HIDDEN = 'field_hidden_note'
  const withHidden: FakeResource = { ...recipe, attributes: { ...recipe.attributes, [HIDDEN]: 'A note the display hides.', field_other: 'Not asked for.' } }
  const wrapperFields = (map?: Record<string, string[] | '*'>) => {
    (useNuxtApp() as unknown as { $druxtWrapperFields?: unknown }).$druxtWrapperFields = map
  }
  /** A site wrapper for the recipe that reads a field the display hides. */
  const Recipe = defineComponent({
    props: druxtEntityProps,
    setup: (props) => () => h('article', { class: 'recipe' }, [h('p', { class: 'note' }, String(props.entity?.attributes?.[HIDDEN] ?? 'none')), h('p', { class: 'other' }, String(props.entity?.attributes?.field_other ?? 'none'))]),
  })
  const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Recipe } }) as Component
  const mount = (settings?: Record<string, unknown>) => mountSuspended(defineComponent({ setup: () => () => h(Row, { type: 'node--recipe', uuid: RECIPE, settings }) }))
  const rootFields = () => param(resourceCalls()[0]!, 'fields[node--recipe]')?.split(',')

  beforeEach(() => site(withHidden))
  afterEach(() => wrapperFields(undefined))

  it('asks for a field the display hides when a wrapper reads it, in auto, the default', async () => {
    wrapperFields({ DruxtEntityNodeRecipe: [HIDDEN] })
    const wrapper = await mount()
    await settle(() => expect(wrapper.find('.note').text()).toBe('A note the display hides.'))
    expect(rootFields()).toEqual(expect.arrayContaining(['field_summary', 'field_media_image', 'field_tags', HIDDEN]))
    expect(rootFields()).not.toContain('field_other')
  })

  it('leaves a field the resource type does not serve out of the fieldset when a wrapper reads it, with no development note', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const config = { data: [{ type: 'jsonapi_resource_config--jsonapi_resource_config', id: 'recipe', attributes: { drupal_internal__id: 'node--recipe', resourceType: 'node--recipe', resourceFields: { [HIDDEN]: { fieldName: HIDDEN, publicName: HIDDEN, disabled: true } } } }] }
    const fake = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category', 'jsonapi_resource_config--jsonapi_resource_config']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual(recipe, RESOURCES),
      ...Object.fromEntries(RESOURCES.map((r) => [`GET /jsonapi/${r.type.replace('--', '/')}/${r.id}`, individual(r, RESOURCES)])),
      'GET /jsonapi/jsonapi_resource_config/jsonapi_resource_config': config,
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    wrapperFields({ DruxtEntityNodeRecipe: [HIDDEN] })
    const wrapper = await mount()
    await settle(() => expect(wrapper.find('.note').text()).toBe('none'))
    await settle()
    const own = param(resourceCalls().find((r) => r.includes('/node/recipe/'))!, 'fields[node--recipe]')!.split(',')
    expect(own).toEqual(expect.arrayContaining(['field_summary', 'field_tags']))
    expect(own).not.toContain(HIDDEN)
    // Asking for the field would change nothing, so the note that says to ask for it stays out.
    expect(warn.mock.calls.map((args) => args.join(' ')).filter((line) => line.includes(`read ${HIDDEN}`))).toEqual([])
  })

  it('asks for every field when a wrapper reads fields its source does not name', async () => {
    wrapperFields({ DruxtEntityNodeRecipe: '*' })
    const wrapper = await mount()
    await settle(() => expect(wrapper.find('.other').text()).toBe('Not asked for.'))
    expect(rootFields()).toBeUndefined()
  })

  // `query.fields` names fields to add. When a wrapper's reads are unknown, every field is asked for all the same.
  it('asks for every field when a wrapper reads fields its source does not name, though query.fields names some', async () => {
    wrapperFields({ DruxtEntityNodeRecipe: '*' })
    const wrapper = await mount({ query: { fields: ['title'] } })
    await settle(() => expect(wrapper.find('.other').text()).toBe('Not asked for.'))
    expect(rootFields()).toBeUndefined()
  })

  it('asks for the display\'s fields alone with true, and every field with false, as before', async () => {
    wrapperFields({ DruxtEntityNodeRecipe: [HIDDEN] })
    const display = await mount({ query: { schema: true } })
    await settle(() => expect(display.find('.note').exists()).toBe(true))
    expect(rootFields()).toEqual(expect.arrayContaining(['field_summary', 'field_tags']))
    expect(rootFields()).not.toContain(HIDDEN)
    // The first entity leaves the page: one still on it reads again after a cache clear.
    display.unmount()
    calls.length = 0
    useDruxtStore().clearCache()
    clearNuxtData()
    const every = await mount({ query: { schema: false } })
    await settle(() => expect(every.find('.other').text()).toBe('Not asked for.'))
    expect(rootFields()).toBeUndefined()
  })

  it('notes, in development, a wrapper\'s read of a field the request did not fetch, and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // The build scanned the wrapper and found no direct read: its reads go through a value it computes.
    wrapperFields({ DruxtEntityNodeRecipe: [] })
    const wrapper = await mount()
    await settle(() => expect(wrapper.find('.note').text()).toBe('none'))
    await settle()
    const warned = warn.mock.calls.map((args) => args.join(' ')).filter((line) => line.includes('did not fetch'))
    expect(warned).toEqual([
      `[druxt] DRUXT_E04003: DruxtEntityNodeRecipe read ${HIDDEN}, which the request for node--recipe did not fetch. query.schema limits the request to the display's fields and the fields the build found in your wrappers. Name ${HIDDEN} in the wrapper's source, add it to query.fields, or set query.schema: false.`,
      `[druxt] DRUXT_E04003: DruxtEntityNodeRecipe read field_other, which the request for node--recipe did not fetch. query.schema limits the request to the display's fields and the fields the build found in your wrappers. Name field_other in the wrapper's source, add it to query.fields, or set query.schema: false.`,
    ])
    const notes = ((useNuxtApp().$druxtDevtools as { channel: { snapshot: () => { modules: Array<{ component: string, notes: Array<{ kind: string, title: string }> }> } } }).channel.snapshot().modules)
      .filter((m) => m.component === 'DruxtEntity').flatMap((m) => m.notes)
    expect(notes.map((note) => note.kind)).toEqual(expect.arrayContaining([`field-not-fetched:${HIDDEN}`, 'field-not-fetched:field_other']))
    // A fetched field, read, is not noted.
    expect(notes.map((note) => note.kind)).not.toContain('field-not-fetched:field_summary')
  })
})

// A wrapper's druxt.query.include applies to every bundle the wrapper matches, and Drupal answers 400 for an include
// it cannot serve.
describe('includes a bundle cannot answer', () => {
  /** Drupal: 400 for any include naming one of `refused`, else the recipe as `individual()` serves it. */
  const refusing = (refused: string[], extra: Record<string, unknown> = {}) => {
    const answer = individual(recipe, RESOURCES) as (call: Call) => Response
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category', ...Object.keys(extra).length ? ['jsonapi_resource_config--jsonapi_resource_config'] : []]),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: (call: Call) => {
        const include = new URL(call.url).searchParams.get('include')?.split(',') || []
        return include.some((path) => refused.includes(path.split('.')[0]!)) ? json({ errors: [{ status: '400', title: 'Bad Request', detail: `${refused[0]} is not a valid relationship field name.` }] }, 400) : answer(call)
      },
      ...Object.fromEntries(RESOURCES.map((r) => [`GET /jsonapi/${r.type.replace('--', '/')}/${r.id}`, individual(r, RESOURCES)])),
      ...extra,
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
  }
  const Recipe = (settings?: Record<string, unknown>) => mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityComponent as Component, { type: 'node--recipe', uuid: RECIPE, settings }) }))

  const recipeCalls = () => resourceCalls().filter((r) => r.includes('/node/recipe/'))
  const includesOf = (call: string) => param(call, 'include')?.split(',') || []
  /** Mocks the log the refusals go to, and gives its DRUXT_E04004 lines. */
  const refusals = () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const druxt = useNuxtApp().$druxt as unknown as { log?: { warn: (...args: unknown[]) => void } }
    const logged = druxt.log ? vi.spyOn(druxt.log, 'warn').mockImplementation(() => {}) : warn
    return () => [...new Set([...logged.mock.calls, ...warn.mock.calls])].map((args) => args.join(' ')).filter((line) => line.includes('DRUXT_E04004'))
  }
  /** Empties the stores, as another visitor's server render starts with. What the process remembers stays. */
  const forget = () => {
    calls.length = 0
    useDruxtStore().clearCache()
    clearNuxtData()
  }

  it('never includes a field JSON:API Extras disables, nor asks for it in a sparse fieldset', async () => {
    const config = { data: [{ type: 'jsonapi_resource_config--jsonapi_resource_config', id: 'recipe', attributes: { drupal_internal__id: 'node--recipe', resourceType: 'node--recipe', resourceFields: { field_tags: { fieldName: 'field_tags', publicName: 'field_tags', disabled: true }, title: { fieldName: 'title', publicName: 'title', disabled: false } } } }] }
    refusing(['field_tags'], { 'GET /jsonapi/jsonapi_resource_config/jsonapi_resource_config': config })
    const wrapper = await Recipe()
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle()
    const recipeCalls = resourceCalls().filter((r) => r.includes('/node/recipe/'))
    expect(recipeCalls).toHaveLength(1)
    expect(param(recipeCalls[0]!, 'include')!.split(',')).not.toContain('field_tags')
    // The display shows the field, and the entity's own fieldset still leaves it out. Drupal would drop it from the
    // answer, and the store would ask again for it on every later read.
    const own = param(recipeCalls[0]!, 'fields[node--recipe]')!.split(',')
    expect(own).not.toContain('field_tags')
    expect(own).toEqual(expect.arrayContaining(['field_summary', 'title']))
  })

  it('leaves a field JSON:API Extras disables out of the fieldset of the read that follows a refused include', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const druxt = useNuxtApp().$druxt as unknown as { log?: { warn: (...args: unknown[]) => void } }
    if (druxt.log) vi.spyOn(druxt.log, 'warn').mockImplementation(() => {})
    const config = { data: [{ type: 'jsonapi_resource_config--jsonapi_resource_config', id: 'recipe', attributes: { drupal_internal__id: 'node--recipe', resourceType: 'node--recipe', resourceFields: { field_tags: { fieldName: 'field_tags', publicName: 'field_tags', disabled: true }, uid: { fieldName: 'uid', publicName: 'uid', disabled: false } } } }] }
    refusing(['uid'], { 'GET /jsonapi/jsonapi_resource_config/jsonapi_resource_config': config })
    const wrapper = await Recipe({ query: { include: ['uid'] } })
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    const recipeCalls = resourceCalls().filter((r) => r.includes('/node/recipe/'))
    expect(recipeCalls).toHaveLength(2)
    for (const call of recipeCalls) expect(param(call, 'fields[node--recipe]')!.split(',')).not.toContain('field_tags')
  })

  it('logs DRUXT_E04004 with the status and the request\'s shape for a refused read with no includes, and after a failed retry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const druxt = useNuxtApp().$druxt as unknown as { log?: { warn: (...args: unknown[]) => void } }
    const logged = druxt.log ? vi.spyOn(druxt.log, 'warn').mockImplementation(() => {}) : warn
    const lines = () => [...logged.mock.calls, ...warn.mock.calls].map((args) => args.join(' ')).filter((line) => line.includes('DRUXT_E04004'))
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403),
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
    const denied = await Recipe({ query: { depth: 0, schema: false } })
    await settle()
    expect(denied.find('.druxt-field__item').exists()).toBe(false)
    expect(lines()).toEqual([expect.stringContaining('Drupal answered 403 for /jsonapi/node/recipe/{id}')])
    // The shape names no id and no value.
    expect(lines()[0]).not.toContain(RECIPE)

    // A 400 that the retry without includes gets too: the include's line, then the read's own.
    const routesBoth = drupal({
      'GET /jsonapi': index('', ['node--recipe']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: () => json({ errors: [{ status: '400', title: 'Bad Request' }] }, 400),
    })
    calls = routesBoth.calls
    vi.stubGlobal('fetch', routesBoth.fetch)
    await Recipe({ query: { include: ['uid'], depth: 0 } })
    await settle()
    expect(lines().slice(1)).toEqual([expect.stringContaining('include=uid'), expect.stringMatching(/Drupal answered 400 for \/jsonapi\/node\/recipe\/\{id\}\?fields%5Bnode--recipe%5D|Drupal answered 400 for \/jsonapi\/node\/recipe\/\{id\}\?fields\[node--recipe\]/)])
  })

  it('logs DRUXT_E04004 with the refused include, once, and reads the entity again without its includes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const druxt = useNuxtApp().$druxt as unknown as { log?: { warn: (...args: unknown[]) => void } }
    const logged = druxt.log ? vi.spyOn(druxt.log, 'warn').mockImplementation(() => {}) : warn
    refusing(['uid'])
    const wrapper = await Recipe({ query: { include: ['uid'] } })
    await settle(() => expect(wrapper.find('.druxt-field__item--field-summary').exists()).toBe(true))
    const recipeCalls = resourceCalls().filter((r) => r.includes('/node/recipe/'))
    expect(recipeCalls).toHaveLength(2)
    expect(param(recipeCalls[1]!, 'include')).toBeNull()
    const lines = [...logged.mock.calls, ...warn.mock.calls].map((args) => args.join(' ')).filter((line) => line.includes('DRUXT_E04004'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('include=')
    expect(lines[0]).toContain('uid')
  })

  // The refusals are remembered for the process, and each is logged once, so each test names fields of its
  // own.
  it('reads again without an include Drupal refuses that no display confirms, and renders', async () => {
    const lines = refusals()
    refusing(['field_of_another_bundle'])
    const wrapper = await Recipe({ query: { include: ['field_of_another_bundle', 'uid'] } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle()
    expect(recipeCalls()).toHaveLength(2)
    expect(includesOf(recipeCalls()[0]!)).toContain('field_of_another_bundle')
    // The other includes stay: a base field, which the displays do not show every one of, and the display's own.
    expect(includesOf(recipeCalls()[1]!)).toEqual(['uid', 'field_media_image', 'field_recipe_category', 'field_tags', 'field_media_image.field_media_image'])
    // Each nested entity still reads the store.
    expect(resourceCalls()).toHaveLength(2)
    expect(lines()).toEqual([expect.stringMatching(/Drupal answered 400 for node--recipe with include=field_of_another_bundle,uid,.*read again without field_of_another_bundle\./)])
  })

  it('leaves a refused include out of the next read of its type at once, after a cache clear too', async () => {
    refusals()
    refusing(['field_refused_once'])
    const settings = { query: { include: ['field_refused_once'] } }
    const first = await Recipe(settings)
    await settle(() => expect(first.find('img').exists()).toBe(true))
    expect(recipeCalls()).toHaveLength(2)
    first.unmount()
    forget()
    const second = await Recipe(settings)
    await settle(() => expect(second.find('img').exists()).toBe(true))
    expect(recipeCalls()).toHaveLength(1)
    expect(includesOf(recipeCalls()[0]!)).not.toContain('field_refused_once')
    second.unmount()
    // Drupal refuses a request as a whole, so another list of includes is asked for in full once.
    forget()
    const other = await Recipe({ query: { include: ['field_refused_once', 'uid'] } })
    await settle(() => expect(other.find('img').exists()).toBe(true))
    expect(recipeCalls()).toHaveLength(2)
    expect(includesOf(recipeCalls()[0]!)).toContain('field_refused_once')
  })

  it('reads without any include when Drupal refuses the filtered list too, and starts there with the filtered list next time', async () => {
    refusals()
    refusing(['field_refused_with_uid', 'uid'])
    const settings = { query: { include: ['field_refused_with_uid', 'uid'] } }
    const first = await Recipe(settings)
    await settle(() => expect(first.find('.druxt-field__item--field-summary').exists()).toBe(true))
    expect(recipeCalls().map((call) => [includesOf(call).includes('field_refused_with_uid'), includesOf(call).includes('uid')])).toEqual([[true, true], [false, true], [false, false]])
    first.unmount()
    forget()
    const second = await Recipe(settings)
    await settle(() => expect(second.find('.druxt-field__item--field-summary').exists()).toBe(true))
    expect(recipeCalls().map((call) => [includesOf(call).includes('field_refused_with_uid'), includesOf(call).includes('uid')])).toEqual([[false, true], [false, false]])
  })

  it('asks for an unconfirmed include again once an include Drupal refused beside it is gone', async () => {
    refusals()
    const relationships = { ...recipe.relationships, field_valid_beside: { data: { type: 'taxonomy_term--tags', id: TAG } } }
    const answer = individual({ ...recipe, relationships }, RESOURCES) as (call: Call) => Response
    // Drupal refuses a reference of the display's, so both requests with an include fail.
    refusing([], {
      [`GET /jsonapi/node/recipe/${RECIPE}`]: (call: Call) => (new URL(call.url).searchParams.get('include') || '').includes('field_media_image')
        ? json({ errors: [{ status: '400', title: 'Bad Request' }] }, 400)
        : answer(call),
    })
    const include = ['field_valid_beside']
    const first = await Recipe({ query: { include } })
    await settle(() => expect(first.find('.druxt-field__item--field-summary').exists()).toBe(true))
    expect(recipeCalls().map((call) => [includesOf(call).includes('field_valid_beside'), includesOf(call).includes('field_media_image')])).toEqual([[true, true], [false, true], [false, false]])
    first.unmount()
    forget()
    // Without the display's references, the include is one Drupal answers.
    const second = await Recipe({ query: { include, depth: 0 } })
    await settle(() => expect(second.find('.druxt-field__item--field-summary').exists()).toBe(true))
    expect(recipeCalls().map(includesOf)).toEqual([['field_valid_beside']])
  })

  it('drops only the field include Drupal refuses for a type with no display, and leaves it out of the next read', async () => {
    refusals()
    const answer = individual(RESOURCES.at(-1)!, RESOURCES) as (call: Call) => Response
    refusing([], {
      [`GET /jsonapi/file/file/${FILE}`]: (call: Call) => (new URL(call.url).searchParams.get('include') || '').includes('field_not_of_files')
        ? json({ errors: [{ status: '400', title: 'Bad Request' }] }, 400)
        : answer(call),
    })
    const File = () => mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityComponent as Component, { type: 'file--file', uuid: FILE, settings: { query: { include: ['field_not_of_files', 'uid'] } } }) }))
    const fileIncludes = () => resourceCalls().filter((r) => r.includes('/file/file/')).map(includesOf)
    const first = await File()
    await settle(() => expect(fileIncludes()).toEqual([['field_not_of_files', 'uid'], ['uid']]))
    first.unmount()
    forget()
    await File()
    await settle()
    expect(fileIncludes()).toEqual([['uid']])
  })

  it('remembers no refusal when the reads without the include fail too', async () => {
    refusals()
    let refuseAll = true
    const answer = individual(recipe, RESOURCES) as (call: Call) => Response
    refusing([], { [`GET /jsonapi/node/recipe/${RECIPE}`]: (call: Call) => refuseAll ? json({ errors: [{ status: '400', title: 'Bad Request' }] }, 400) : answer(call) })
    const settings = { query: { include: ['field_never_blamed'] } }
    const first = await Recipe(settings)
    await settle(() => expect(recipeCalls()).toHaveLength(3))
    await settle()
    first.unmount()
    forget()
    refuseAll = false
    const second = await Recipe(settings)
    await settle(() => expect(second.find('img').exists()).toBe(true))
    expect(recipeCalls()).toHaveLength(1)
    expect(includesOf(recipeCalls()[0]!)).toContain('field_never_blamed')
  })

  it('sends one request for a 400 with no include, and for a 403 or a 500 with an include no display confirms', async () => {
    refusals()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const [status, query] of [[400, { depth: 0 }], [403, { include: ['field_unconfirmed'] }], [500, { include: ['field_unconfirmed'] }]] as const) {
      refusing([], { [`GET /jsonapi/node/recipe/${RECIPE}`]: () => json({ errors: [{ status: String(status) }] }, status) })
      const wrapper = await Recipe({ query })
      await settle(() => expect(recipeCalls()).toHaveLength(1))
      await settle()
      expect(recipeCalls(), String(status)).toHaveLength(1)
      wrapper.unmount()
      forget()
    }
  })

  // Nothing at run time lists a bundle's displays, so only the entity's own and the two defaults are read.
  it('sends an include of a field only another display shows, as 1.x did, and its target arrives in the one request', async () => {
    SCHEMAS['node--recipe--card--view'] = display('node--recipe', 'card', [field('field_source', 'entity_reference_label', {}, { target_type: 'taxonomy_term' }, { handler_settings: { target_bundles: { tags: 'tags' } } })])
    onTestFinished(() => {
      delete SCHEMAS['node--recipe--card--view']
    })
    const SOURCE = 'c0c0c0c0-0000-4000-8000-0000000000af'
    const source = term('tags', SOURCE, 'Grandmother', 9)
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual({ ...recipe, relationships: { ...recipe.relationships, field_source: { data: { type: source.type, id: SOURCE } } } }, [...RESOURCES, source]),
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const { related } = useDruxtEntity(props)
        return () => h('article', related('field_source').map((resource) => String(resource.attributes?.name)))
      },
    })
    const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Wrapper } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Row, { type: 'node--recipe', uuid: RECIPE, settings: { query: { include: ['field_source'] } } }) }))
    await settle(() => expect(wrapper.find('article').text()).toBe('Grandmother'))
    await settle()
    expect(resourceCalls()).toHaveLength(1)
    expect(includesOf(resourceCalls()[0]!)).toContain('field_source')
  })

  it('asks for no include the store\'s copy lacks in the browser of a static build, which has no Drupal to refuse it', async () => {
    // The copy the build read has each field the page asks for, but not the include Drupal refused then.
    site({ ...recipe, attributes: { ...recipe.attributes, path: { alias: '/quiche' }, drupal_internal__nid: 1, langcode: 'en' } })
    const built = await Recipe()
    await settle(() => expect(built.find('img').exists()).toBe(true))
    built.unmount()
    calls.length = 0
    clearNuxtData()
    const druxt = useRuntimeConfig().public.druxt as { staticBuild?: boolean }
    druxt.staticBuild = true
    onTestFinished(() => {
      delete druxt.staticBuild
    })
    const wrapper = await Recipe({ query: { include: ['field_not_generated'] } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    expect(resourceCalls()).toEqual([])
  })
})

// A label's target is held with its label and path only, so a wrapper reading more of it asks for what it lacks.
describe('loadRelated() and partial targets', () => {
  it('fetches the fields a label-included target lacks, and a missing one with just those', async () => {
    const tagged = { ...RESOURCES[0]!, attributes: { ...RESOURCES[0]!.attributes, field_image: 'pastry.jpg' } }
    const loaded: unknown[][] = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const { loadRelated } = useDruxtEntity(props)
        loadRelated('field_tags', ['field_image']).then((resources) => loaded.push(resources.map((r) => r.attributes?.field_image)))
        return () => h('article')
      },
    })
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category']),
      // The other tag is not in the document, as if denied to the include: it is fetched outright.
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual(recipe, RESOURCES.filter((r) => r.id !== OTHER_TAG)),
      [`GET /jsonapi/taxonomy_term/tags/${TAG}`]: individual(tagged),
      [`GET /jsonapi/taxonomy_term/tags/${OTHER_TAG}`]: individual({ ...RESOURCES[1]!, attributes: { ...RESOURCES[1]!.attributes, field_image: 'egg.jpg' } }),
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
    const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Wrapper } }) as Component
    await mountSuspended(defineComponent({ setup: () => () => h(Row, { type: 'node--recipe', uuid: RECIPE }) }))
    await settle(() => expect(loaded.at(-1)).toEqual(['pastry.jpg', 'egg.jpg']))
    // One tag held with its label alone, one missing: a request each, for just the field wanted.
    const tagCalls = resourceCalls().filter((r) => r.includes('/taxonomy_term/tags/'))
    expect(tagCalls).toHaveLength(2)
    for (const call of tagCalls) expect(param(call, 'fields[taxonomy_term--tags]')).toBe('field_image')
  })
})

// A field is Drupal's own name. A target has one only when Drupal sent it, even one every object inherits a member
// for, such as `constructor`.
describe('loadRelated() and a field named after an inherited member', () => {
  it.each(INHERITED_KEYS)('fetches a field named %s that a held target lacks', async (name) => {
    const loaded: unknown[] = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const { loadRelated } = useDruxtEntity(props)
        loadRelated('field_tags', [name]).then((resources) => loaded.push(resources.length))
        return () => h('article')
      },
    })
    const routes = drupal({
      'GET /jsonapi': index('', ['node--recipe', 'media--image', 'file--file', 'taxonomy_term--tags', 'taxonomy_term--recipe_category']),
      [`GET /jsonapi/node/recipe/${RECIPE}`]: individual(recipe, RESOURCES),
      [`GET /jsonapi/taxonomy_term/tags/${TAG}`]: individual(RESOURCES[0]!),
      [`GET /jsonapi/taxonomy_term/tags/${OTHER_TAG}`]: individual(RESOURCES[1]!),
    })
    calls = routes.calls
    vi.stubGlobal('fetch', routes.fetch)
    const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Wrapper } }) as Component
    await mountSuspended(defineComponent({ setup: () => () => h(Row, { type: 'node--recipe', uuid: RECIPE }) }))
    await settle(() => expect(loaded).toEqual([2]))
    // Each tag is held with its label and path alone, so each is asked for the field.
    const tagCalls = resourceCalls().filter((r) => r.includes('/taxonomy_term/tags/'))
    expect(tagCalls.map((call) => param(call, 'fields[taxonomy_term--tags]'))).toEqual([name, name])
  })
})

// A prerendered page's payload carries no store: the copy's included targets answer.
describe('loadRelated() on a prerender\'s copy', () => {
  it('answers from the copy\'s included targets when they hold the fields, with an empty store and no request', async () => {
    const tag = { ...RESOURCES[0]!, attributes: { ...RESOURCES[0]!.attributes, field_image: 'pastry.jpg' } }
    SCHEMAS['node--recipe--teaser--view'] = display('node--recipe', 'teaser', [field('field_summary', 'text_default')])
    const copy = { ...recipe, relationships: { field_tags: { data: [{ type: tag.type, id: tag.id }] } }, included: [tag] }
    const loaded: unknown[][] = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const { loadRelated } = useDruxtEntity(props)
        loadRelated('field_tags', ['field_image']).then((resources) => loaded.push(resources.map((r) => r.attributes?.field_image)))
        return () => h('article')
      },
    })
    const Row = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeRecipe: Wrapper } }) as Component
    const refused = vi.fn(async () => { throw new Error('No backend.') })
    vi.stubGlobal('fetch', refused)
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--recipe', RECIPE, 'teaser', undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtEntityNodeRecipe', options: ['DruxtEntityNodeRecipe'], settings: { query: {} }, wrapperProps: ['entity'], listens: false,
      state: { entity: { copy }, display: { id: 'node--recipe--teaser--view', prefix: '', copy: SCHEMAS['node--recipe--teaser--view'] }, notice: null },
    }
    nuxtApp.isHydrating = true
    try {
      await mountSuspended(defineComponent({ setup: () => () => h(Row, { type: 'node--recipe', uuid: RECIPE, mode: 'teaser' }) }))
      await settle(() => expect(loaded.at(-1)).toEqual(['pastry.jpg']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(refused).not.toHaveBeenCalled()
  })
})
