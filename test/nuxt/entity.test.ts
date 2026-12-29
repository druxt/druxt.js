// cspell:ignore modelvalue (a prop name, lower-cased as an HTML attribute)
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, reactive, ref, useModel, watch } from 'vue'
import type { Component, ComponentObjectPropsOptions, PropType } from 'vue'
import { clearNuxtData, useNuxtApp, useRuntimeConfig, useState } from '#imports'
import { DRUXT_PAGE_TITLE_STATE, useDruxtModuleContext, useDruxtPageTitle } from '@druxt/core/runtime'
import { missingWrappers } from '@druxt/core/devel'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import { createSchemaService, useDruxtSchemaStore } from '@druxt/schema/runtime'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import type { Schema } from '@druxt/schema/types'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import { druxtEntityProps } from '../../packages/entity/src/runtime/props'
import { useDruxtEntity } from '../../packages/entity/src/runtime/composables'
import { drupal, FILE_UUID, fileResource, index, individual, json, PAGE_UUID, requested, umamiPageNode, userResource } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'
import { INHERITED_KEYS, watchBuiltIns } from '../inherited'
import pageForm from '../__fixtures__/schemas/node--page--default--form.json'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

enableAutoUnmount(afterEach)

// Imported, not read from disk: the Nuxt environment's import.meta.url is not a file URL.
const SCHEMAS = { 'node--page--default--view': pageView, 'node--page--default--form': pageForm } as unknown as Record<string, Schema>

// DruxtEntity with wrapper candidates of its own: @nuxt/test-utils keeps one app registry for the file, so a global one would answer later tests.
const entity = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtEntityComponent, components }) as Component)

/** What the DruxtField stub received, by field id. */
let received: Record<string, { props: Record<string, unknown>, attrs: Record<string, unknown> }> = {}
// DruxtField is a later task's: this stub records what DruxtEntity hands it.
const DruxtField = defineComponent({
  name: 'DruxtField',
  props: {
    schema: { type: Object as PropType<{ id: string }>, required: true },
    relationship: Boolean,
    errors: { type: Array, default: undefined },
    langcode: { type: String, default: undefined },
    modelValue: { type: null as unknown as PropType<unknown>, default: undefined },
  },
  emits: ['update:modelValue'],
  setup(props, { attrs }) {
    return () => {
      received[props.schema.id] = { props: { ...props }, attrs: { ...attrs } }
      return h('div', { class: 'field-stub' }, props.schema.id)
    }
  },
})

// The wrapper names a DruxtEntity with no wrapper reported to the development tools.
const candidates = () => [...missingWrappers.values()].find((e) => e.component === 'DruxtEntity')?.options

/** The resource requests, without the index, by path: a view's request names its display's fields. */
const resourceCalls = (calls: Call[]) => requested(calls).filter((r) => !r.endsWith('/jsonapi')).map((r) => r.split('?')[0]!)

/**
 * The state a server leaves for a loaded entity: references into the core store and the schema store, which the
 * payload carries beside it, so this puts the entity and the schema in them as the payload would.
 *
 * @param model - The loaded entity.
 */
const held = (model: { type: string, id: string, attributes: Record<string, unknown>, relationships: Record<string, unknown> }) => {
  useDruxtStore().addResource({ resource: { data: model as never } })
  const schemas = useDruxtSchemaStore().schemas
  schemas[''] = { ...schemas[''], 'node--page--default--view': SCHEMAS['node--page--default--view']! }
  return { entity: { type: model.type, id: model.id, included: [] }, display: { id: 'node--page--default--view', prefix: '' }, notice: null }
}

let calls: Call[]
const site = (routes: Record<string, Parameters<typeof drupal>[0][string]> = {}) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user', 'file--file']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode, [userResource]),
    [`GET /jsonapi/file/file/${FILE_UUID}`]: individual(fileResource),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

const absent = (id: string) => Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
let imported: string[]

beforeAll(() => {
  useNuxtApp().vueApp.component('DruxtField', DruxtField)
})

beforeEach(() => {
  received = {}
  imported = []
  useDruxtStore().clearCache()
  // As the schema service: a mode with no schema falls back to `default`, and a type with none is absent.
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    imported.push(id)
    const parts = id.split('--')
    parts[2] = 'default'
    const schema = SCHEMAS[id] || SCHEMAS[parts.join('--')]
    if (!schema) throw absent(id)
    return schema
  })
  site()
})

afterEach(() => vi.restoreAllMocks())

/** A wrapper that records the propsData its module hands it, and renders the default slot. */
const recording = (seen: Array<Record<string, unknown>>, props: ComponentObjectPropsOptions = {}, druxt?: Record<string, unknown>) => defineComponent({
  props,
  druxt,
  setup(_props, { slots }) {
    const module = useDruxtModuleContext()
    return () => {
      seen.push({ ...module!.propsData.value })
      return h('section', slots.default?.())
    }
  },
})

describe('DruxtEntity', () => {
  it('settles when a wrapper echoes the entity it was handed as its model, as a 1.x wrapper did from a watcher', async () => {
    // On 0.25.0 a wrapper that emitted input from a watcher on its entity prop locked the tab: the module handed the
    // echo back as entity and each one counted as a change. The handed entity must keep its identity through an echo.
    let emits = 0
    const Echo = defineComponent({
      props: { entity: { type: Object, default: undefined }, modelValue: { type: Object, default: undefined } },
      emits: ['update:modelValue'],
      watch: {
        entity(value: unknown) {
          emits += 1
          if (emits > 20) throw new Error('The wrapper and the module feed each other.')
          ;(this as unknown as { $emit: (event: string, value: unknown) => void }).$emit('update:modelValue', value)
        },
      },
      render() {
        return h('p', { class: 'echo' }, String((this as unknown as { entity?: { id?: string } }).entity?.id))
      },
    })
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: Echo }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('.echo').text()).toBe(PAGE_UUID))
    await settle()
    expect(emits).toBeLessThanOrEqual(2)
  })

  it('loads another entity after a wrapper echoed the one it was handed, when the request limits its fields', async () => {
    const OTHER = 'd8dfd355-7f2f-4fc3-a149-288e4e293bde'
    site({ [`GET /jsonapi/node/page/${OTHER}`]: individual({ ...umamiPageNode, id: OTHER }, [userResource]) })
    // Development hands the wrapper a guarded copy of the entity, and the wrapper writes that one to the model.
    const Echo = defineComponent({
      props: { entity: { type: Object, default: undefined } },
      druxt: { query: { schema: true } },
      setup(props) {
        const module = useDruxtModuleContext()!
        watch(() => props.entity, (value) => { module.model.value = value }, { immediate: true })
        return () => h('p', { class: 'echo' }, String(props.entity?.id))
      },
    })
    const uuid = ref(PAGE_UUID)
    const Entity = entity({ DruxtEntityNodePage: Echo })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Entity, { type: 'node--page', uuid: uuid.value }) }))
    await settle(() => expect(wrapper.find('.echo').text()).toBe(PAGE_UUID))
    await settle()
    uuid.value = OTHER
    await settle(() => expect(resourceCalls(calls)).toContain(`GET /jsonapi/node/page/${OTHER}`))
    await settle(() => expect(wrapper.find('.echo').text()).toBe(OTHER))
    // The echo is the module's own entity, so nothing was read twice.
    expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`, `GET /jsonapi/node/page/${OTHER}`])
  })

  it('loads the schema and the entity, resolves the wrapper, and hands it the entity, fields and schema', async () => {
    const seen: Array<Record<string, unknown>> = []
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: recording(seen) }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('section').exists()).toBe(true))
    expect(requested(calls).map((r) => r.split('?')[0])).toEqual(['GET /jsonapi', `GET /jsonapi/node/page/${PAGE_UUID}`])
    expect(imported).toEqual(['node--page--default--view'])

    const props = seen.at(-1)!
    expect(Object.keys(props)).toEqual(['langcode', 'entity', 'fields', 'schema', 'headings', 'mode', 'modelValue'])
    // The wrapper is registered but the build never scanned it, so its entity asks for every field.
    expect(Object.keys(props.entity as object)).toEqual(['type', 'id', 'attributes', 'relationships'])
    // links and content_moderation_control have no type, so only field_body is a field.
    expect(Object.keys(props.fields as object)).toEqual(['field_body'])
    expect(Object.keys(props.schema as object)).toEqual(['id', 'resourceType', 'fields', 'groups', 'config'])
    // The module's v-model is the entity it loaded.
    expect(props.modelValue).toEqual(props.entity)
    expect(wrapper.find('.field-stub').text()).toBe('field_body')
    expect(received.field_body!.props).toMatchObject({ relationship: false, errors: [], modelValue: umamiPageNode.attributes!.field_body })
  })

  it('names its wrappers from the resource type, the entity type and the mode', async () => {
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(candidates()).toEqual([
      'DruxtEntityNodePageDefaultView',
      'DruxtEntityNodeDefaultView',
      'DruxtEntityNodePageDefault',
      'DruxtEntityNodeDefault',
      'DruxtEntityNodePage',
      'DruxtEntityNode',
      'DruxtEntityDefault',
    ]))
  })

  it('names its wrappers from the schema\'s mode when the mode fell back to default', async () => {
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    await settle(() => expect(candidates()?.[0]).toBe('DruxtEntityNodePageDefaultView'))
  })

  it('tells a wrapper named for the default mode the mode it was asked for', async () => {
    const Wrapper = defineComponent({
      props: { mode: { type: String, default: undefined }, schema: { type: Object as PropType<Schema>, default: undefined } },
      setup: (props) => () => h('p', { class: 'modes' }, `${props.mode}/${props.schema?.config.mode}`),
    })
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePageDefault: Wrapper }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    // The wrapper was asked for the teaser, and the display found is the default.
    await settle(() => expect(wrapper.find('.modes').text()).toBe('teaser/default'))
  })

  it('leaves the mode out of the markup of a wrapper that does not declare it', async () => {
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePageDefault: recording([]) }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    await settle(() => expect(wrapper.find('section').exists()).toBe(true))
    expect(wrapper.html()).not.toMatch(/\smode=/)
  })

  it('carries an attribute down to DruxtField, without the module data reaching the markup', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID }, attrs: { 'data-source': 'site', id: 'entity-root' } })
    await settle(() => expect(received.field_body).toBeDefined())
    const html = wrapper.html()
    expect(html).not.toContain('[object Object]')
    // The anchors' `data-druxt-entity` is the development default, not module data.
    for (const key of ['entity=', 'fields=', 'schema=', 'modelvalue=']) expect(html).not.toMatch(new RegExp(`\\s${key}`))
    expect(received.field_body!.attrs['data-source']).toBe('site')
    expect(html.match(/id="entity-root"/g)).toHaveLength(1)
    expect(html.match(/data-source="site"/g)!.length).toBeGreaterThan(0)
  })

  it('filters by the wrapper\'s druxt query, with the schema\'s fields', async () => {
    const seen: Array<Record<string, unknown>> = []
    await mountSuspended(entity({ DruxtEntityNodePageDefault: recording(seen, druxtEntityProps, { query: { fields: ['title'], schema: true } }) }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const url = new URL(calls.find((c) => c.url.includes('/node/page/'))!.url)
    // The default mode's title links to the node, so its path is requested too.
    expect(url.searchParams.get('fields[node--page]')).toBe('field_body,body,title,path,drupal_internal__nid')
    expect(Object.keys(seen.at(-1)!.entity as object)).toEqual(['type', 'id', 'attributes'])
  })

  it('includes by the wrapper\'s druxt query', async () => {
    const seen: Array<Record<string, unknown>> = []
    const druxt = { query: { fields: [['title'], ['user--user', ['display_name']]], include: ['uid'], schema: true } }
    await mountSuspended(entity({ DruxtEntityNodePageDefault: recording(seen, druxtEntityProps, druxt) }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const url = new URL(calls.find((c) => c.url.includes('/node/page/'))!.url)
    expect(url.searchParams.get('include')).toBe('uid')
    const loaded = seen.at(-1)!.entity as { included: Array<Record<string, unknown>> }
    expect(Object.keys(loaded)).toEqual(['type', 'id', 'attributes', 'relationships', 'included'])
    expect(Object.keys(loaded.included[0]!)).toEqual(['type', 'id', 'attributes'])
  })

  it('sends the settings prop\'s query', async () => {
    const seen: Array<Record<string, unknown>> = []
    const settings = { query: { fields: [['user--user', ['display_name']]], include: ['uid'] } }
    await mountSuspended(entity({ DruxtEntityNodePage: recording(seen) }), { props: { type: 'node--page', uuid: PAGE_UUID, settings } })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const loaded = seen.at(-1)!.entity as { included: Array<{ attributes: object }> }
    expect(Object.keys(loaded.included[0]!.attributes)).toEqual(['display_name'])
  })

  it('lets the settings prop replace the wrapper\'s arrays', async () => {
    // The build scanned the wrapper, and it reads no field itself.
    ;(useNuxtApp() as unknown as { $druxtWrapperFields?: unknown }).$druxtWrapperFields = { DruxtEntityNodePageDefault: [] }
    onTestFinished(() => { (useNuxtApp() as unknown as { $druxtWrapperFields?: unknown }).$druxtWrapperFields = undefined })
    await mountSuspended(entity({ DruxtEntityNodePageDefault: recording([], {}, { query: { fields: ['title', 'field_wrapper_only'] } }) }), { props: { type: 'node--page', uuid: PAGE_UUID, settings: { query: { fields: ['title'] } } } })
    await settle(() => expect(calls.some((c) => c.url.includes('/node/page/'))).toBe(true))
    const url = new URL(calls.find((c) => c.url.includes('/node/page/'))!.url)
    // The prop's list replaces the wrapper's, and joins the display's fields.
    const fields = url.searchParams.get('fields[node--page]')!.split(',')
    expect(fields).toEqual(expect.arrayContaining(['field_body', 'body', 'title', 'path', 'drupal_internal__nid']))
    expect(fields).not.toContain('field_wrapper_only')
  })

  it('adds the settings\' own fields to the display\'s in auto, never filtering them', async () => {
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, settings: { query: { fields: ['field_extra'] } } } })
    await settle(() => expect(calls.some((c) => c.url.includes('/node/page/'))).toBe(true))
    const url = new URL(calls.find((c) => c.url.includes('/node/page/'))!.url)
    expect(url.searchParams.get('fields[node--page]')!.split(',')).toEqual(expect.arrayContaining(['field_body', 'body', 'field_extra']))
  })

  it('calls a bypassCache function with the Nuxt app', async () => {
    const bypassCache = vi.fn(() => true)
    await mountSuspended(entity({ DruxtEntityNodePage: recording([]) }), { props: { type: 'node--page', uuid: PAGE_UUID, settings: { query: { bypassCache } } } })
    await settle(() => expect(bypassCache).toHaveBeenCalled())
    expect((bypassCache.mock.calls[0] as unknown[])[0]).toBe(useNuxtApp())
  })

  it('renders a v-model entity without a request, and emits the entity when a field changes', async () => {
    const model = { type: 'node--page', attributes: { field_body: { value: 'Given' } }, relationships: {} }
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', modelValue: model } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect(received.field_body!.props.modelValue).toEqual({ value: 'Given' })
    expect(resourceCalls(calls)).toEqual([])

    const field = wrapper.findComponent({ name: 'DruxtField' })
    field.vm.$emit('update:modelValue', { value: 'Edited' })
    await settle(() => expect(wrapper.emitted('update:modelValue')).toBeTruthy())
    const emitted = wrapper.emitted('update:modelValue')!.at(-1)![0] as typeof model
    expect(emitted.attributes.field_body).toEqual({ value: 'Edited' })
    expect(model.attributes.field_body).toEqual({ value: 'Given' })
    await settle(() => expect(received.field_body!.props.modelValue).toEqual({ value: 'Edited' }))
  })

  it('renders a new v-model entity from the parent without a request', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', modelValue: { type: 'node--page', attributes: { field_body: 'First' }, relationships: {} } } })
    await settle(() => expect(received.field_body?.props.modelValue).toBe('First'))
    await wrapper.setProps({ modelValue: { type: 'node--page', attributes: { field_body: 'Second' }, relationships: {} } })
    await settle(() => expect(received.field_body?.props.modelValue).toBe('Second'))
    expect(resourceCalls(calls)).toEqual([])
  })

  // The parent's entity replaced one the module had loaded, so the two differ. That is no unsaved edit to keep.
  it('loads the uuid\'s entity again once the parent stops giving one, after it had loaded that entity first', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(received.field_body?.props.modelValue).toEqual(umamiPageNode.attributes!.field_body))
    await wrapper.setProps({ modelValue: { type: 'node--page', id: PAGE_UUID, attributes: { field_body: 'Given' }, relationships: {} } })
    await settle(() => expect(received.field_body!.props.modelValue).toBe('Given'))
    await wrapper.setProps({ modelValue: undefined })
    await settle(() => expect(received.field_body!.props.modelValue).toEqual(umamiPageNode.attributes!.field_body))
  })

  it('renders a field of a reactive v-model entity the parent changes in place', async () => {
    const model = reactive({ type: 'node--page', attributes: { field_body: 'First' } as Record<string, unknown>, relationships: {} })
    await mountSuspended(entity(), { props: { type: 'node--page', modelValue: model } })
    await settle(() => expect(received.field_body?.props.modelValue).toBe('First'))
    model.attributes.field_body = 'Second'
    await settle(() => expect(received.field_body?.props.modelValue).toBe('Second'))
    expect(resourceCalls(calls)).toEqual([])
  })

  // In a view a field with no value is left out. A value filled in place keeps its identity, and the field appears.
  it('renders a field of a reactive v-model entity once the parent fills its empty value in place', async () => {
    const model = reactive({ type: 'node--page', attributes: { field_body: [] as string[] } as Record<string, unknown>, relationships: {} })
    await mountSuspended(entity(), { props: { type: 'node--page', modelValue: model } })
    await settle()
    expect(received.field_body).toBeUndefined()
    ;(model.attributes.field_body as string[]).push('Filled')
    await settle(() => expect(received.field_body?.props.modelValue).toEqual(['Filled']))
  })

  // A run overtaken by a newer one, such as for another mode, can read its schema after the newer run has read its own.
  // The newer run builds its request from the schema once it has read the index, so its request shows which one it had.
  it('keeps the newer run\'s schema when an overtaken run\'s schema read ends after it', async () => {
    let answer: (schema: Schema) => void = () => {}
    vi.mocked(useNuxtApp().$druxtSchema.import).mockImplementation(async (id: string) => {
      if (id === 'node--page--slow--view') return new Promise<Schema>((resolve) => { answer = resolve })
      return SCHEMAS['node--page--default--view']!
    })
    let indexed: (() => void) | undefined
    const listing = index('', ['node--page', 'user--user', 'file--file'])
    site({ 'GET /jsonapi': () => new Promise<Response>((resolve) => { indexed = () => resolve(json(listing)) }) })
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'slow' } })
    await settle(() => expect(vi.mocked(useNuxtApp().$druxtSchema.import)).toHaveBeenCalledWith('node--page--slow--view', undefined))
    await wrapper.setProps({ mode: 'default' })
    await settle(() => expect(indexed).toBeDefined())
    // The overtaken run's display has another field.
    const slow = SCHEMAS['node--page--default--view']! as unknown as { fields: Array<{ id: string }> }
    answer({ ...slow, id: 'node--page--slow--view', fields: [{ ...slow.fields[0]!, id: 'field_slow_only' }] } as unknown as Schema)
    await settle()
    indexed!()
    const asked = () => calls.map((call) => new URL(call.url).searchParams.get('fields[node--page]')?.split(',')).filter((names) => !!names)
    await settle(() => expect(asked()).toHaveLength(1))
    expect(asked()[0]).toContain('field_body')
    expect(asked()[0]).not.toContain('field_slow_only')
    await settle(() => expect(received.field_body).toBeDefined())
    expect(Object.keys(received)).not.toContain('field_slow_only')
  })

  it('writes a loaded entity\'s field edit to its model', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(received.field_body).toBeDefined())
    wrapper.findComponent({ name: 'DruxtField' }).vm.$emit('update:modelValue', 'test')
    await settle(() => expect(received.field_body!.props.modelValue).toBe('test'))
    const emitted = wrapper.emitted('update:modelValue')!.at(-1)![0] as { attributes: { field_body: unknown } }
    expect(emitted.attributes.field_body).toBe('test')
    // The edit makes no request.
    expect(resourceCalls(calls)).toHaveLength(1)
  })

  // 0.x kept unsaved edits on their component when the store changed under it (#1019).
  it('keeps a loaded entity\'s unsaved field edit when the store gets another copy', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(received.field_body).toBeDefined())
    wrapper.findComponent({ name: 'DruxtField' }).vm.$emit('update:modelValue', 'test')
    await settle(() => expect(received.field_body!.props.modelValue).toBe('test'))
    // Another reader stores a newer copy of the page, as a save elsewhere does.
    const store = useDruxtStore()
    const stored = store.peekResource({ type: 'node--page', id: PAGE_UUID })!
    store.addResource({ resource: { data: { ...stored, attributes: { ...stored.attributes, title: 'Changed elsewhere' } } as never } })
    await settle()
    expect(received.field_body!.props.modelValue).toBe('test')
    const emitted = wrapper.emitted('update:modelValue')!.at(-1)![0] as { attributes: { field_body: unknown, title: unknown } }
    expect(emitted.attributes.field_body).toBe('test')
  })

  it('renders an error for a view with neither a uuid nor a v-model value', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page' } })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(wrapper.find('summary').text()).toContain('DruxtEntity needs a uuid or a modelValue')
    expect(resourceCalls(calls)).toEqual([])
  })

  it('runs the pipeline again when a watched prop changes', async () => {
    const second = { ...umamiPageNode, id: 'b0b0b0b0-0000-4000-8000-000000000013' }
    site({ [`GET /jsonapi/node/page/${second.id}`]: individual(second) })
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(resourceCalls(calls)).toHaveLength(1))

    await wrapper.setProps({ uuid: second.id })
    await settle(() => expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`, `GET /jsonapi/node/page/${second.id}`]))

    await wrapper.setProps({ mode: 'teaser' })
    await settle(() => expect(imported).toContain('node--page--teaser--view'))

    // The store already holds every field, so the run makes no request: the data key shows it ran.
    await wrapper.setProps({ settings: { query: { fields: ['title'] } } })
    await settle(() => expect(payloadKeys().some((k) => k.startsWith('druxt:DruxtEntity:') && k.includes('{"query":{"fields":["title"]}}'))).toBe(true))
  })

  it('renders a resource type with no schema through its wrapper, with schema undefined and nothing inline', async () => {
    const seen: Array<Record<string, unknown>> = []
    const wrapper = await mountSuspended(entity({ DruxtEntityFileFile: recording(seen) }), { props: { type: 'file--file', uuid: FILE_UUID } })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const props = seen.at(-1)!
    expect(props.schema).toBeUndefined()
    expect(props.fields).toBeUndefined()
    expect((props.entity as { attributes: { filename: string } }).attributes.filename).toBe('druxt.png')
    expect(wrapper.find('section').html()).toBe(`<section class="druxt-entity druxt-entity--default druxt-entity--file--file" data-druxt-entity="${FILE_UUID}" data-druxt-type="file--file"></section>`)

    // Without a wrapper, nothing renders inline either.
    const bare = await mountSuspended(entity(), { props: { type: 'file--file', uuid: FILE_UUID } })
    await settle()
    expect(bare.find('.druxt-debug').exists()).toBe(false)
    expect(bare.text()).toBe('')
  })

  it.each([
    ['a 500 as its status text', () => new Response('{}', { status: 500, headers: { 'Content-Type': 'application/vnd.api+json' } }), 'Internal Server Error'],
    ['a network failure as Request failed', () => { throw new TypeError('fetch failed') }, 'Request failed'],
  ])('renders %s, with no backend URL', async (_case, reply, text) => {
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: reply })
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(wrapper.find('summary').text()).toContain(text)
    expect(wrapper.text()).not.toContain('drupal.test')
  })

  it.each([[403, 'Forbidden'], [404, 'Not Found']])('renders DruxtDebug with the status for a %i', async (status, text) => {
    // An empty status text, as over HTTP/2.
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => new Response(JSON.stringify({ errors: [{ status: String(status), title: text }] }), { status, headers: { 'Content-Type': 'application/vnd.api+json' } }) })
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(wrapper.find('summary').text()).toContain(text)
    expect(received.field_body).toBeUndefined()
    // The payload carries the status only: not the backend URL, nor Drupal's detail.
    const errors = useNuxtApp().payload._errors as Record<string, unknown>
    const key = Object.keys(errors).find((k) => k.startsWith('druxt:DruxtEntity:') && errors[k])
    expect(key).toBeDefined()
    const sent = JSON.stringify(errors[key!])
    expect(sent).toContain(String(status))
    expect(sent).not.toContain('drupal.test')
    expect(sent).not.toContain('/jsonapi')
    expect(sent).not.toContain('Request failed with status code')
  })

  it('shares one fetch between two instances with the same inputs', async () => {
    const Entity = entity()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Entity, { type: 'node--page', uuid: PAGE_UUID }), h(Entity, { type: 'node--page', uuid: PAGE_UUID })]),
    }))
    await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(2))
    expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
  })

  // In 1.x each instance read for itself.
  it('renders the second of two instances sharing a fetch when the first unmounts before it ends', async () => {
    let answer: () => void = () => {}
    const held = new Promise<void>((resolve) => { answer = resolve })
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: async (call) => {
      await held
      // Every field the request names, so the store answers a second read.
      const page = { ...umamiPageNode, attributes: { ...umamiPageNode.attributes, body: null, path: null, drupal_internal__nid: 1, langcode: 'en' } }
      return (individual(page) as (call: Call) => Response)(call)
    } })
    const Entity = entity()
    const shown = ref(true)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [shown.value ? h(Entity, { type: 'node--page', uuid: PAGE_UUID, key: 'first' }) : null, h(Entity, { type: 'node--page', uuid: PAGE_UUID, key: 'second' })]),
    }))
    await settle(() => expect(resourceCalls(calls)).toHaveLength(1))
    shown.value = false
    await settle()
    answer()
    await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(1))
    expect(wrapper.find('.druxt-debug').exists()).toBe(false)
    expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
  })

  it('renders each given entity in two instances with the same inputs', async () => {
    const Entity = entity()
    const given = (body: string) => ({ type: 'node--page', attributes: { field_body: body }, relationships: {} })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [
        h(Entity, { type: 'node--page', modelValue: given('First') }),
        h(Entity, { type: 'node--page', modelValue: given('Second') }),
      ]),
    }))
    await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(2))
    const bodies = wrapper.findAllComponents({ name: 'DruxtField' }).map((field) => field.props('modelValue'))
    expect(bodies).toEqual(['First', 'Second'])
    expect(resourceCalls(calls)).toEqual([])
  })

  it('renders a given entity and a loaded one with the same uuid each as its own', async () => {
    const Entity = entity()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [
        h(Entity, { type: 'node--page', uuid: PAGE_UUID, modelValue: { type: 'node--page', id: PAGE_UUID, attributes: { field_body: 'Given' }, relationships: {} } }),
        h(Entity, { type: 'node--page', uuid: PAGE_UUID }),
      ]),
    }))
    await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(2))
    const bodies = wrapper.findAllComponents({ name: 'DruxtField' }).map((field) => field.props('modelValue'))
    expect(bodies).toEqual(['Given', umamiPageNode.attributes!.field_body])
    expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
  })

  it('renders a hydrated instance from the payload without a request', async () => {
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`
    // As the server left it.
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper',
      options: [],
      settings: { query: {} },
      wrapperProps: [],
      listens: false,
      state: held({ type: 'node--page', id: PAGE_UUID, attributes: { field_body: { value: 'Hydrated' } }, relationships: {} }),
    }
    nuxtApp.isHydrating = true
    try {
      await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
      await settle(() => expect(received.field_body).toBeDefined())
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(received.field_body!.props.modelValue).toEqual({ value: 'Hydrated' })
    expect(calls).toHaveLength(0)
    expect(imported).toEqual([])
  })

  // The server's half is test/standalone/shared.test.ts. In the browser a watcher sees the entry arrive, which is why
  // "shares one fetch between two instances" passed before every instance restored the entry itself.
  it.each([2, 3])('renders the hydrated entity in each of %i instances with the same inputs, without a request', async (count) => {
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper',
      options: [],
      settings: { query: {} },
      wrapperProps: [],
      listens: false,
      state: held({ type: 'node--page', id: PAGE_UUID, attributes: { field_body: { value: 'Hydrated' } }, relationships: {} }),
    }
    nuxtApp.isHydrating = true
    const Entity = entity()
    try {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', Array.from({ length: count }, () => h(Entity, { type: 'node--page', uuid: PAGE_UUID }))),
      }))
      await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(count))
      const bodies = wrapper.findAllComponents({ name: 'DruxtField' }).map((field) => field.props('modelValue'))
      expect(bodies).toEqual(Array.from({ length: count }, () => ({ value: 'Hydrated' })))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(calls).toHaveLength(0)
    expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtEntity:'))).toEqual([key])
  })

  it('hands a wrapper on defineModel() the restored entity on its first render, without a request', async () => {
    const firsts: unknown[] = []
    const ModelWrapper = defineComponent({
      props: { modelValue: { type: Object, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        firsts.push(model.value)
        return () => h('p', (model.value as { id?: string } | undefined)?.id ?? 'none')
      },
    })
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtEntityNodePage',
      options: ['DruxtEntityNodePage'],
      settings: { query: {} },
      wrapperProps: ['modelValue'],
      listens: true,
      state: held({ type: 'node--page', id: PAGE_UUID, attributes: {}, relationships: {} }),
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: ModelWrapper }), { props: { type: 'node--page', uuid: PAGE_UUID } })
      await settle()
      expect(wrapper.find('p').text()).toBe(PAGE_UUID)
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(firsts[0]).toMatchObject({ id: PAGE_UUID })
    expect(calls).toHaveLength(0)
  })

  it('passes a restored entity up to a bound parent as fetched, so it keeps its key and makes no request', async () => {
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: [], settings: { query: {} }, wrapperProps: [], listens: false,
      state: held({ type: 'node--page', id: PAGE_UUID, attributes: { field_body: { value: 'Hydrated' } }, relationships: {} }),
    }
    const Entity = entity()
    const value = ref<{ id?: string }>()
    nuxtApp.isHydrating = true
    try {
      await mountSuspended(defineComponent({
        setup: () => () => h(Entity, { 'type': 'node--page', 'uuid': PAGE_UUID, 'modelValue': value.value, 'onUpdate:modelValue': (next: { id?: string }) => { value.value = next } }),
      }))
      await settle()
    } finally {
      nuxtApp.isHydrating = false
    }
    await settle(() => expect(value.value?.id).toBe(PAGE_UUID))
    await settle()
    // Not taken as given: no instance id joined the key, and nothing was loaded.
    expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtEntity:'))).toEqual([key])
    expect(calls).toHaveLength(0)
    expect(received.field_body!.props.modelValue).toEqual({ value: 'Hydrated' })
  })

  it('keeps an edit of an entity a prerendered page holds a copy of when the entity is read again', async () => {
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`
    const nuxtApp = useNuxtApp()
    const copy = { type: 'node--page', id: PAGE_UUID, attributes: { field_body: { value: 'Prerendered' } }, relationships: {} }
    nuxtApp.static.data[key] = {
      is: 'DruxtWrapper', options: [], settings: { query: {} }, wrapperProps: [], listens: false,
      state: { entity: { type: 'node--page', id: PAGE_UUID, included: [], copy }, display: { id: 'node--page--default--view', prefix: '', copy: pageView }, notice: null },
    }
    onTestFinished(() => { delete nuxtApp.static.data[key]; clearNuxtData() })
    const Entity = defineComponent({ ...DruxtEntityComponent }) as Component
    const settings = ref<{ label?: boolean }>()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Entity, { type: 'node--page', uuid: PAGE_UUID, settings: settings.value }) }))
    await settle(() => expect(received.field_body?.props.modelValue).toEqual({ value: 'Prerendered' }))
    wrapper.findComponent({ name: 'DruxtField' }).vm.$emit('update:modelValue', { value: 'Edited' })
    await settle(() => expect(received.field_body!.props.modelValue).toEqual({ value: 'Edited' }))
    settings.value = { label: false }
    await settle()
    await settle()
    expect(received.field_body!.props.modelValue).toEqual({ value: 'Edited' })
  })

  // A wrapper's own control writes to the entity it was handed.
  it('keeps an edit set in place in the one instance of a prerendered entity it was made in', async () => {
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`
    const nuxtApp = useNuxtApp()
    const copy = { type: 'node--page', id: PAGE_UUID, attributes: { title: 'Prerendered' }, relationships: {} }
    nuxtApp.static.data[key] = {
      is: 'DruxtEntityNodePage', options: ['DruxtEntityNodePage'], settings: { query: {} }, wrapperProps: ['entity'], listens: false,
      state: { entity: { type: 'node--page', id: PAGE_UUID, included: [], copy }, display: { id: 'node--page--default--view', prefix: '', copy: pageView }, notice: null },
    }
    onTestFinished(() => { delete nuxtApp.static.data[key]; clearNuxtData() })
    const handed: Array<{ attributes: { title: string } }> = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const at = handed.length
        return () => {
          handed[at] = props.entity as never
          return h('p', (props.entity?.attributes as { title?: string } | undefined)?.title)
        }
      },
    })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Wrapper } }) as Component
    const page = { type: 'node--page', uuid: PAGE_UUID }
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Entity, page), h(Entity, page)]) }))
    const titles = () => wrapper.findAll('p').map((p) => p.text())
    await settle(() => expect(titles()).toEqual(['Prerendered', 'Prerendered']))
    handed[0]!.attributes.title = 'Edited'
    await settle(() => expect(titles()[0]).toBe('Edited'))
    expect(titles()).toEqual(['Edited', 'Prerendered'])
    expect(copy.attributes.title).toBe('Prerendered')
  })

  it('still loads a new uuid for a bound parent after rendering an entity another entry already held', async () => {
    const second = 'b0b0b0b0-0000-4000-8000-000000000013'
    const third = { ...umamiPageNode, id: 'b0b0b0b0-0000-4000-8000-000000000014' }
    site({ [`GET /jsonapi/node/page/${third.id}`]: individual(third) })
    const keyFor = (uuid: string) => `druxt:DruxtEntity:${JSON.stringify(['node--page', uuid, 'default', undefined, undefined, 0])}:wrapper`
    const nuxtApp = useNuxtApp()
    // As a generated site's client navigation finds it: prerendered data, copied in before the module asks.
    nuxtApp.static.data[keyFor(second)] = {
      is: 'DruxtWrapper', options: [], settings: { query: {} }, wrapperProps: [], listens: false,
      state: held({ type: 'node--page', id: second, attributes: { field_body: { value: 'Cached' } }, relationships: {} }),
    }
    // Rendered by a parent, not by mountSuspended(), so the parent's bindings are its own and the module keeps its name.
    const Entity = defineComponent({ ...DruxtEntityComponent }) as Component
    const value = ref<{ id?: string }>()
    const uuid = ref(PAGE_UUID)
    try {
      await mountSuspended(defineComponent({
        setup: () => () => h(Entity, { 'type': 'node--page', 'uuid': uuid.value, 'modelValue': value.value, 'onUpdate:modelValue': (next: { id?: string }) => { value.value = next } }),
      }))
      await settle(() => expect(value.value?.id).toBe(PAGE_UUID))
      uuid.value = second
      await settle(() => expect(value.value?.id).toBe(second))
      uuid.value = third.id
      await settle(() => expect(resourceCalls(calls)).toContain(`GET /jsonapi/node/page/${third.id}`))
      await settle(() => expect(value.value?.id).toBe(third.id))
    } finally {
      delete nuxtApp.static.data[keyFor(second)]
    }
  })

  it('hands both instances sharing a fetch the entity on their model', async () => {
    const ModelWrapper = defineComponent({
      props: { modelValue: { type: Object, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        return () => h('p', (model.value as { id?: string } | undefined)?.id ?? 'none')
      },
    })
    const Entity = entity({ DruxtEntityNodePage: ModelWrapper })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Entity, { type: 'node--page', uuid: PAGE_UUID }), h(Entity, { type: 'node--page', uuid: PAGE_UUID })]),
    }))
    await settle(() => expect(wrapper.findAll('p').map((p) => p.text())).toEqual([PAGE_UUID, PAGE_UUID]))
    expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
  })

  it('loads under the URL\'s language prefix, not the entity\'s langcode', async () => {
    site({ 'GET /es/jsonapi': index('/es', ['node--page']), [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode) })
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, langcode: 'es' } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect(resourceCalls(calls)).toEqual([`GET /es/jsonapi/node/page/${PAGE_UUID}`])
    expect(received.field_body!.props.langcode).toBe('es')
    // The schema is the language's own, with Drupal's translated labels and settings.
    expect(vi.mocked(useNuxtApp().$druxtSchema.import).mock.calls).toEqual([['node--page--default--view', 'es']])
  })

  // A page's language is the one served at its URL. On a site with Spanish the default under /spanish and English
  // served with no prefix, an entity on an unprefixed page with no langcode of its own is English: its read, its
  // schema and the language its fields are given.
  it('reads an entity on an unprefixed page in the language served there, when the default language has a prefix', async () => {
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'spanish', fr: 'fr' }, defaultLangcode: 'es' })
    onTestFinished(() => {
      Object.assign(options, before)
    })
    matchAnyPath()
    useDruxtSchemaStore().flushSchemas()
    const labelled = (text: string) => ({ ...pageView, fields: pageView.fields.map((field) => (field.id === 'field_body' ? { ...field, label: { ...field.label, text } } : field)) }) as unknown as Schema
    vi.mocked(useNuxtApp().$druxtSchema.import).mockImplementation(async (_id: string, prefix?: string) => labelled(prefix === '' ? 'Body' : 'Cuerpo'))
    site({ 'GET /spanish/jsonapi': index('/spanish', ['node--page']), [`GET /spanish/jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode) })
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID }, route: '/how-to/troubleshooting' })
    await settle(() => expect(received.field_body).toBeDefined())
    expect(resourceCalls(calls)).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
    expect((received.field_body!.props.schema as unknown as { label: { text: string } }).label.text).toBe('Body')
    expect(received.field_body!.props.langcode).toBe('en')
  })

  // druxt-entity 0.30.0 on a site whose default language, Spanish, is under /es and English is served with no prefix:
  // an English page had English labels, and a Spanish page Spanish ones.
  it('gives an unprefixed page that is not the default language its own labels, and a default-language page the built ones', async () => {
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    onTestFinished(() => {
      Object.assign(options, before)
    })
    useDruxtSchemaStore().flushSchemas()
    const labelled = (text: string) => ({ ...pageView, fields: pageView.fields.map((field) => (field.id === 'field_body' ? { ...field, label: { ...field.label, text } } : field)) }) as unknown as Schema
    vi.mocked(useNuxtApp().$druxtSchema.import).mockImplementation(async (_id: string, prefix?: string) => labelled(prefix === '' ? 'Body' : 'Cuerpo'))
    site({ 'GET /es/jsonapi': index('/es', ['node--page']), [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode) })
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, langcode: 'en' } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect((received.field_body!.props.schema as unknown as { label: { text: string } }).label.text).toBe('Body')
    received = {}
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, langcode: 'es' } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect((received.field_body!.props.schema as unknown as { label: { text: string } }).label.text).toBe('Cuerpo')
    expect(vi.mocked(useNuxtApp().$druxtSchema.import).mock.calls).toEqual([['node--page--default--view', ''], ['node--page--default--view', undefined]])
  })

  // On druxt-entity 0.30.0 the field labels were the entity's language's, on a site that serves it under a prefix
  // that is not its langcode too. Schemas are kept by that prefix, so the langcode is turned into it.
  it('gives the fields the labels of the entity\'s language, under the prefix the site serves it at', async () => {
    const options = useNuxtApp().$druxt.options
    const before = options.prefixes
    options.prefixes = { en: '', es: 'spanish' }
    onTestFinished(() => {
      options.prefixes = before
    })
    const spanish = { ...pageView, fields: pageView.fields.map((field) => (field.id === 'field_body' ? { ...field, label: { ...field.label, text: 'Cuerpo' } } : field)) } as unknown as Schema
    vi.mocked(useNuxtApp().$druxtSchema.import).mockImplementation(async (id: string, prefix?: string) => (prefix === 'spanish' ? spanish : SCHEMAS[id]!))
    site({ 'GET /spanish/jsonapi': index('/spanish', ['node--page']), [`GET /spanish/jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode) })
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, langcode: 'es' } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect(resourceCalls(calls)).toEqual([`GET /spanish/jsonapi/node/page/${PAGE_UUID}`])
    expect(vi.mocked(useNuxtApp().$druxtSchema.import).mock.calls).toEqual([['node--page--default--view', 'spanish']])
    expect((received.field_body!.props.schema as unknown as { label: { text: string } }).label.text).toBe('Cuerpo')
    expect(received.field_body!.props.langcode).toBe('es')
  })
})

// The static mode's promise in the browser: a static build that is not `hybrid` sends Drupal nothing at run time.
describe('DruxtEntity, on a static build', () => {
  const druxt = () => useRuntimeConfig().public.druxt as { staticBuild?: boolean, staticHybrid?: boolean }
  /** The index requests. */
  const indexCalls = () => requested(calls).filter((r) => r.endsWith('/jsonapi'))

  beforeEach(() => {
    druxt().staticBuild = true
    // As a prerendered page's payload leaves the stores: the entity, whole, and its display.
    held(umamiPageNode as never)
  })
  afterEach(() => {
    delete druxt().staticBuild
    delete druxt().staticHybrid
  })

  it('renders an entity the stores hold without reading the JSON:API index', async () => {
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect(indexCalls()).toEqual([])
  })

  it('still reads the index with static.hybrid, as on a site with a backend', async () => {
    druxt().staticHybrid = true
    await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(received.field_body).toBeDefined())
    expect(indexCalls()).toEqual(['GET /jsonapi'])
  })
})

describe('useDruxtEntity()', () => {
  it('reads the wrapper\'s props, and gives the classes from the schema', async () => {
    let classes: string | undefined
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props) {
        const result = useDruxtEntity(props)
        return () => {
          classes = result.classes.value
          return h('article', { class: result.classes.value }, (result.entity.value?.attributes as { field_body?: { value: string } }).field_body?.value)
        }
      },
    })
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: Wrapper }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    expect(classes).toBe('node--page--default--view node--page node page default view')
    expect(wrapper.find('article').text()).toBe('<p>Druxt renders Drupal.</p>')
  })

  it('reads the module when the wrapper declares no props, and gives a model', async () => {
    const model = ref<unknown>()
    let fields: string[] = []
    const Wrapper = defineComponent({
      setup() {
        const result = useDruxtEntity()
        model.value = result.model.value
        return () => {
          fields = Object.keys(result.fields.value || {})
          return h('p', result.langcode.value || 'none')
        }
      },
    })
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: Wrapper }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('p').exists()).toBe(true))
    expect(fields).toEqual(['field_body'])
    expect(wrapper.find('p').text()).toBe('none')
    expect((model.value as { id: string }).id).toBe(PAGE_UUID)
  })

  it('gives empty values outside a module', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { entity: value, classes, model } = useDruxtEntity()
        return () => h('p', `${value.value === undefined} ${classes.value === undefined} ${model.value === undefined}`)
      },
    }))
    expect(wrapper.text()).toBe('true true true')
  })
})

describe('DruxtEntity, its root classes', () => {
  const ROOT = ['druxt-entity', 'druxt-entity--teaser', 'druxt-entity--node--page']

  it('puts druxt-entity, the mode and the resource type on a div without a wrapper, with the site\'s class once', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' }, attrs: { class: 'site' } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    const root = wrapper.find('div.druxt-entity')
    expect(root.classes()).toEqual([...ROOT, 'site'])
    expect(root.attributes('style')).toBeUndefined()
    expect(wrapper.findAll('.druxt-entity')).toHaveLength(1)
  })

  it('renders no root element for an entity that renders nothing, unless the site set attributes on it', async () => {
    const empty = await mountSuspended(entity(), { props: { type: 'file--file', uuid: FILE_UUID, mode: 'teaser' } })
    await settle(() => expect(resourceCalls(calls)).toContain(`GET /jsonapi/file/file/${FILE_UUID}`))
    await settle()
    expect(empty.find('.druxt-entity').exists()).toBe(false)
    expect(empty.find('div').exists()).toBe(false)
    // The site's own class keeps the element, as it did.
    const classed = await mountSuspended(entity(), { props: { type: 'file--file', uuid: FILE_UUID, mode: 'teaser' }, attrs: { class: 'site' } })
    await settle(() => expect(classed.find('div.site').exists()).toBe(true))
  })

  it('gives them to a site\'s own wrapper, on its root element', async () => {
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: recording([]) }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    await settle(() => expect(wrapper.find('section').exists()).toBe(true))
    expect(wrapper.find('section').classes()).toEqual(ROOT)
    expect(wrapper.find('section').attributes('style')).toBeUndefined()
  })

  it('gives them to a site wrapper with several roots where it binds them, without a Vue warning', async () => {
    const warn = vi.spyOn(console, 'warn')
    const MultiRoot = defineComponent({
      inheritAttrs: false,
      props: druxtEntityProps,
      setup: (_props, { attrs, slots }) => () => [h('h2', { class: attrs.class }, 'Title'), h('section', slots.default?.())],
    })
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePage: MultiRoot }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    await settle(() => expect(wrapper.find('section .field-stub').exists()).toBe(true))
    expect(wrapper.find('h2').classes()).toEqual(ROOT)
    expect(wrapper.find('section').attributes('class')).toBeUndefined()
    expect(warn.mock.calls.map((call) => String(call[0])).filter((message) => message.includes('Extraneous'))).toEqual([])
  })

  it('writes the resource type and the mode in kebab case', async () => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => ({ ...pageView, id: 'taxonomy_term--tags--medium_8_7--view', resourceType: 'taxonomy_term--tags' }) as unknown as Schema)
    const wrapper = await mountSuspended(entity(), { props: { type: 'taxonomy_term--tags', mode: 'medium_8_7', modelValue: { type: 'taxonomy_term--tags', id: 'tag', attributes: { name: 'Pastry', field_body: umamiPageNode.attributes!.field_body } } } })
    await settle(() => expect(wrapper.find('.druxt-entity').exists()).toBe(true))
    expect(wrapper.find('.druxt-entity').classes()).toEqual(['druxt-entity', 'druxt-entity--medium-8-7', 'druxt-entity--taxonomy-term--tags'])
  })

  it('gives none to a template in the default slot, which renders in place of a wrapper', async () => {
    const wrapper = await mountSuspended(entity(), {
      props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' },
      slots: { default: (data: { entity?: { attributes?: { title?: string } } }) => h('p', data.entity?.attributes?.title) },
    })
    await settle(() => expect(wrapper.find('p').text()).toBe('About Druxt'))
    expect(wrapper.find('.druxt-entity').exists()).toBe(false)
  })
})

describe('DruxtEntity, the label of a full page', () => {
  // The settings Drupal publishes: useDruxtSettings() resolves them as it does nuxt.config, and they can change per test.
  const fromDrupal = () => useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
  // The page's route names the entity, as the router's catch-all page does: only the route's entity renders the title.
  beforeEach(() => {
    useDruxtRouterStore().route = { entity: { uuid: PAGE_UUID } } as never
  })
  afterEach(() => {
    fromDrupal().value = {}
    useDruxtRouterStore().route = {}
  })

  /** The rendered elements' tags and text, in order. */
  const outline = (wrapper: { findAll: (selector: string) => Array<{ element: Element, text: () => string }> }) =>
    wrapper.findAll('h1, .field-stub').map((node) => `${node.element.tagName.toLowerCase()}:${node.text()}`)

  it('renders the entity\'s title as an h1 above the fields in the full view mode', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    expect(outline(wrapper)).toEqual(['h1:About Druxt', 'div:field_body'])
    expect(wrapper.find('h1').classes()).toEqual(['druxt-entity__label'])
  })

  it('claims the page\'s title for its h1', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(wrapper.find('h1').exists()).toBe(true))
    expect(useDruxtPageTitle().owner.value).toMatch(new RegExp(`^druxt-entity:node--page:${PAGE_UUID}:.+`))
  })

  it('renders one h1 for a page that renders its entity twice in the full view mode', async () => {
    const Entity = entity()
    const first = ref(true)
    const page = await mountSuspended(defineComponent({
      setup: () => () => h('main', [first.value ? h(Entity, { type: 'node--page', uuid: PAGE_UUID, mode: 'full' }) : undefined, h(Entity, { key: 'second', type: 'node--page', uuid: PAGE_UUID, mode: 'full' })]),
    }))
    await settle(() => expect(page.findAll('.field-stub')).toHaveLength(2))
    expect(outline(page)).toEqual(['h1:About Druxt', 'div:field_body', 'div:field_body'])
    // The other one has the title once the first is gone.
    first.value = false
    await settle(() => expect(outline(page)).toEqual(['h1:About Druxt', 'div:field_body']))
  })

  it('renders no h1 while another component holds the page\'s title', async () => {
    try {
      expect(useDruxtPageTitle().claim('page_title_block')).toBe(true)
      const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
      await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
      expect(outline(wrapper)).toEqual(['div:field_body'])
    } finally {
      useState(DRUXT_PAGE_TITLE_STATE).value = {}
    }
  })

  it('claims the title as the route\'s entity, and renders no h1 when the route names another entity', async () => {
    const router = useDruxtRouterStore()
    try {
      router.route = { entity: { uuid: PAGE_UUID } } as never
      const page = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
      await settle(() => expect(page.find('h1').exists()).toBe(true))
      page.unmount()

      router.route = { entity: { uuid: 'b0b0b0b0-0000-4000-8000-000000000099' } } as never
      const block = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
      await settle(() => expect(block.find('.field-stub').exists()).toBe(true))
      expect(outline(block)).toEqual(['div:field_body'])
      expect(useDruxtPageTitle().owner.value).toBeUndefined()
      block.unmount()

      // pageTitle true claims it all the same, as an entity a page renders by path does.
      const forced = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full', pageTitle: true } })
      await settle(() => expect(outline(forced)).toEqual(['h1:About Druxt', 'div:field_body']))
    } finally {
      useState(DRUXT_PAGE_TITLE_STATE).value = {}
    }
  })

  it('claims the title on a route that names no entity, as a site\'s own page renders one, unless pageTitle is false', async () => {
    useDruxtRouterStore().route = { isHomePath: false, jsonapi: {} } as never
    try {
      const block = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full', pageTitle: false } })
      await settle(() => expect(block.find('.field-stub').exists()).toBe(true))
      expect(outline(block)).toEqual(['div:field_body'])
      expect(useDruxtPageTitle().owner.value).toBeUndefined()
      block.unmount()

      const page = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
      await settle(() => expect(outline(page)).toEqual(['h1:About Druxt', 'div:field_body']))
    } finally {
      useState(DRUXT_PAGE_TITLE_STATE).value = {}
    }
  })

  it('renders the title once, through its field, when the display shows it', async () => {
    const withTitle = { ...pageView, fields: [{ ...pageView.fields[0], id: 'title', type: 'string', weight: -5 }, ...pageView.fields] }
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => withTitle as unknown as Schema)
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(2))
    expect(outline(wrapper)).toEqual(['div:title', 'div:field_body'])
  })

  // A display can show the title through another field and formatter, as a site with a display title does.
  describe('a display showing the title through another field', () => {
    const titled = { ...umamiPageNode, attributes: { ...umamiPageNode.attributes, field_display_title: 'About Druxt', field_subtitle: 'About Druxt' } }
    const display = (id: string, type: string) => ({ ...pageView, fields: [{ ...pageView.fields[0], id, type, weight: -5 }, ...pageView.fields] }) as unknown as Schema
    const mount = async (schema: Schema) => {
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(titled) })
      vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => schema)
      const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
      await settle(() => expect(wrapper.findAll('.field-stub')).toHaveLength(2))
      return wrapper
    }

    it('renders the title once, through the field, for a formatter Druxt knows renders the label', async () => {
      expect(outline(await mount(display('field_display_title', 'title_value_field_formatter')))).toEqual(['div:field_display_title', 'div:field_body'])
    })

    it('renders the title once for a formatter the site lists, and still for the one Druxt knows', async () => {
      fromDrupal().value = { entity: { labelFormatters: ['site_title_formatter'] } }
      expect(outline(await mount(display('field_display_title', 'site_title_formatter')))).toEqual(['div:field_display_title', 'div:field_body'])
      expect(outline(await mount(display('field_display_title', 'title_value_field_formatter')))).toEqual(['div:field_display_title', 'div:field_body'])
    })

    // No value is compared: a subtitle that equals the title is still a subtitle.
    it('renders the title for a field of another formatter, whatever its value', async () => {
      expect(outline(await mount(display('field_subtitle', 'string')))).toEqual(['h1:About Druxt', 'div:field_subtitle', 'div:field_body'])
    })
  })

  it('renders no title when druxt.entity.label is false', async () => {
    fromDrupal().value = { entity: { label: false } }
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    expect(wrapper.find('h1').exists()).toBe(false)
  })

  it('renders no title when the settings prop turns it off', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full', settings: { label: false } } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    expect(wrapper.find('h1').exists()).toBe(false)
  })

  it('requests the title with the schema\'s fields', async () => {
    const seen: Array<Record<string, unknown>> = []
    await mountSuspended(entity({ DruxtEntityNodePageDefault: recording(seen, druxtEntityProps, { query: { schema: true } }) }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const url = new URL(calls.find((c) => c.url.includes('/node/page/'))!.url)
    expect(url.searchParams.get('fields[node--page]')).toBe('field_body,body,title')
  })

  it('renders a teaser\'s title as an h2 linking to the entity, in any mode but full', async () => {
    for (const mode of ['teaser', 'default']) {
      const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode } })
      await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
      expect(wrapper.find('h1').exists()).toBe(false)
      expect(wrapper.find('h2').classes()).toEqual(['druxt-entity__label'])
      expect(wrapper.find('h2').html()).toBe('<h2 class="druxt-entity__label"><a href="/about-druxt">About Druxt</a></h2>')
      expect(wrapper.findAll('h2, .field-stub').map((node) => node.element.tagName.toLowerCase())).toEqual(['h2', 'div'])
    }
  })

  it('renders no teaser title when druxt.entity.label or the settings prop is false, or for an entity type Drupal prints none for', async () => {
    fromDrupal().value = { entity: { label: false } }
    const off = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    await settle(() => expect(off.find('.field-stub').exists()).toBe(true))
    expect(off.find('h2').exists()).toBe(false)
    fromDrupal().value = {}
    const prop = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser', settings: { label: false } } })
    await settle(() => expect(prop.find('.field-stub').exists()).toBe(true))
    expect(prop.find('h2').exists()).toBe(false)
    // A user's template prints no name, so a user in a compact mode renders none.
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => ({ ...pageView, id: 'user--user--compact--view', resourceType: 'user--user' }) as unknown as Schema)
    site({ [`GET /jsonapi/user/user/${userResource.id}`]: individual(userResource) })
    const user = await mountSuspended(entity(), { props: { type: 'user--user', uuid: userResource.id, mode: 'compact' } })
    await settle(() => expect(resourceCalls(calls)).toEqual([`GET /jsonapi/user/user/${userResource.id}`]))
    await settle()
    expect(user.find('h2').exists()).toBe(false)
  })

  // A resource type and a language prefix are a site's own names. Either can be one every object inherits a member
  // for, such as `constructor`.
  describe.each(INHERITED_KEYS)('with the name %s', (name) => {
    let changed: () => string[]
    beforeEach(() => { changed = watchBuiltIns() })
    // What a failed test changed on a built-in is put back, so the next test starts clean.
    afterEach(() => { changed() })

    it('reads an entity of that type from Drupal, with every field', async () => {
      site({ [`GET /jsonapi/${name}/${PAGE_UUID}`]: individual({ type: name, id: PAGE_UUID, attributes: { title: 'Held' } }) })
      await mountSuspended(entity(), { props: { type: name, uuid: PAGE_UUID } })
      await settle(() => expect(requested(calls).filter((r) => !r.endsWith('/jsonapi'))).toEqual([`GET /jsonapi/${name}/${PAGE_UUID}`]))
      expect(changed()).toEqual([])
    })

    it('renders no teaser title for an entity type of that name, as for any type Drupal prints none for', async () => {
      const type = `${name}--thing`
      vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => ({ ...pageView, id: `${type}--compact--view`, resourceType: type, config: { ...pageView.config, entityType: name, bundle: 'thing' } }) as unknown as Schema)
      site({ [`GET /jsonapi/${name}/thing/${PAGE_UUID}`]: individual({ type, id: PAGE_UUID, attributes: { label: 'Titled', title: 'Titled', path: { alias: '/titled' }, field_body: { value: 'Body' } } }) })
      const wrapper = await mountSuspended(entity(), { props: { type, uuid: PAGE_UUID, mode: 'compact' } })
      await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
      expect(wrapper.find('h2').exists()).toBe(false)
      // The fields asked for are the display's and the scanned wrappers', with no label and no path to link it to.
      expect(new URL(calls.find((c) => c.url.includes(`/${name}/thing/`))!.url).searchParams.get(`fields[${type}]`)).toBe('field_body,body,langcode')
    })

    it('restores no schema for that prefix from a member every object inherits', async () => {
      const model = { type: 'node--page', id: PAGE_UUID, attributes: { field_body: { value: 'Hydrated' } }, relationships: {} }
      // What a plain read of the schema store's state reaches under that prefix: `Object` for `constructor`, the
      // prototype of every object for `__proto__`. It is given a schema under the display's id, hidden from loops.
      const reached = (useDruxtSchemaStore().schemas as unknown as Record<string, unknown>)[name]
      if (typeof reached === 'function' || (typeof reached === 'object' && reached !== null)) {
        Object.defineProperty(reached, 'node--page--default--view', { value: SCHEMAS['node--page--default--view'], configurable: true, writable: true })
      }
      const nuxtApp = useNuxtApp()
      nuxtApp.payload.data[`druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`] = {
        is: 'DruxtWrapper', options: [], settings: { query: {} }, wrapperProps: [], listens: false,
        state: { entity: { copy: model }, display: { id: 'node--page--default--view', prefix: name }, notice: null },
      }
      nuxtApp.isHydrating = true
      try {
        await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
        await settle()
      } finally {
        nuxtApp.isHydrating = false
        changed()
      }
      // The store holds no schema under the prefix, so the entity loads its display. One found on the inherited member
      // would render with no load.
      expect(vi.mocked(useNuxtApp().$druxtSchema.import).mock.calls).toEqual([['node--page--default--view', undefined]])
      await settle(() => expect(received.field_body).toBeDefined())
    })
  })
})

/** The notes the development tools hold for the page's DruxtEntity modules, as kind and title. */
const entityNotes = () => ((useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel.snapshot().modules)
  .filter((m) => m.component === 'DruxtEntity')
  .flatMap((m) => m.notes.map((note) => ({ kind: note.kind, title: note.title })))

describe('DruxtEntity, a display it has no schema for', () => {
  // The schema service itself, built as the plugin builds it: `teaser` is a display the build's filter excluded, and
  // `card` a mode Drupal has no display for, which the service falls back to `default` for.
  beforeEach(() => {
    // A teaser's title links to the node: a route for it keeps the router from warning.
    matchAnyPath()
    const service = createSchemaService({
      chunks: { 'node--page--default--view': async () => SCHEMAS['node--page--default--view']! },
      excluded: ['node--page--teaser--view'],
      refreshed: async () => undefined,
    })
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string, prefix?: string) => {
      imported.push(id)
      return service.import(id, prefix)
    })
  })

  it('renders nothing for a display the filter excluded, warns once naming the filter, and notes it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
    await settle(() => expect(imported).toEqual(['node--page--teaser--view']))
    await settle()
    expect(wrapper.find('.field-stub').exists()).toBe(false)
    expect(wrapper.find('h2').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
    // No entity is read for a display that renders nothing.
    expect(resourceCalls(calls)).toEqual([])
    const warnings = warn.mock.calls.map((args) => args.join(' '))
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('DRUXT_E02001')
    expect(warnings[0]).toContain('druxt.schema.filter')
    expect(warnings[0]).toContain('node--page--teaser--view')
    await settle(() => expect(entityNotes()).toContainEqual({ kind: 'schema-excluded', title: expect.stringContaining('node--page--teaser--view') }))

    // Once per id: a second instance of the excluded display renders nothing and warns no more.
    const again = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser', settings: { label: true } } })
    await settle()
    expect(again.text()).toBe('')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('notes an excluded display on a hydrated instance, from the payload, without a request or a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'teaser', undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper',
      options: [],
      settings: { query: {} },
      wrapperProps: [],
      listens: false,
      state: { entity: { copy: { type: 'node--page', attributes: {}, relationships: {} } }, display: null, notice: { kind: 'schema-excluded', id: 'node--page--teaser--view' } },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'teaser' } })
      await settle(() => expect(entityNotes()).toContainEqual({ kind: 'schema-excluded', title: expect.stringContaining('node--page--teaser--view') }))
      expect(wrapper.text()).toBe('')
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(calls).toHaveLength(0)
    expect(imported).toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  it('renders the default display for a mode Drupal has no display for, with no warning and no note', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'card' } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    expect(wrapper.findAll('.field-stub').map((field) => field.text())).toEqual(['field_body'])
    expect(warn).not.toHaveBeenCalled()
    await settle()
    expect(entityNotes()).toEqual([])
  })
})

// A schema that is there and fails to load, such as one Drupal refuses, is a failure. It is not a missing display.
describe('DruxtEntity, a display whose schema fails to load', () => {
  const refuse = () => vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    imported.push(id)
    throw new Error('Request failed with status code 403')
  })

  it('renders the failure in development, and neither the entity nor its fields', async () => {
    refuse()
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(wrapper.find('summary').text()).toContain('Request failed with status code 403')
    expect(wrapper.find('.field-stub').exists()).toBe(false)
    // The entity is not read for a display that failed.
    expect(resourceCalls(calls)).toEqual([])
  })

  it('renders the failure, and not the display it had, when a change of mode loads a schema that fails', async () => {
    const wrapper = await mountSuspended(entity(), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))

    refuse()
    await wrapper.setProps({ mode: 'teaser' })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(imported).toContain('node--page--teaser--view')
    expect(wrapper.find('summary').text()).toContain('Request failed with status code 403')
    expect(wrapper.find('.field-stub').exists()).toBe(false)
  })
})

describe('DruxtEntity, a display Layout Builder manages', () => {
  // A full display Layout Builder manages: Drupal leaves its fields in no useful order, with their labels hidden.
  const managed = {
    ...SCHEMAS['node--page--default--view']!,
    id: 'node--page--full--view',
    fields: [{ ...SCHEMAS['node--page--default--view']!.fields[0]!, type: 'text_trimmed', label: { text: 'Body', position: 'hidden' } }],
    config: { ...SCHEMAS['node--page--default--view']!.config, mode: 'full', thirdPartySettings: { layout_builder: { enabled: true, allow_custom: false } } },
  } as Schema
  beforeEach(() => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
      imported.push(id)
      return id === 'node--page--full--view' ? managed : SCHEMAS['node--page--default--view']!
    })
  })

  it('renders the default display\'s fields when no Layout Builder renderer is installed, and notes the fallback', async () => {
    const seen: Array<Record<string, unknown>> = []
    const wrapper = await mountSuspended(entity({ DruxtEntityNodePageFull: recording(seen) }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    expect(imported).toEqual(['node--page--full--view', 'node--page--default--view'])
    expect(wrapper.findAll('.field-stub').map((field) => field.text())).toEqual(['field_body'])
    expect((received.field_body!.props.schema as Schema['fields'][number]).type).toBe('text_default')
    // The display's own wrapper and Layout Builder's signal stay, so a wrapper can still switch on it.
    const schema = seen.at(-1)!.schema as Schema
    expect(schema.id).toBe('node--page--full--view')
    expect(schema.config.thirdPartySettings).toEqual({ layout_builder: { enabled: true, allow_custom: false } })
    await settle(() => expect(entityNotes()).toContainEqual({ kind: 'layout-builder-fallback', title: expect.stringContaining('Layout Builder') }))
  })

  it('renders the display as it is when a Layout Builder renderer is installed', async () => {
    const DruxtLayoutBuilder = defineComponent({ name: 'DruxtLayoutBuilder', render: () => null })
    const wrapper = await mountSuspended(entity({ DruxtLayoutBuilder }), { props: { type: 'node--page', uuid: PAGE_UUID, mode: 'full' } })
    await settle(() => expect(wrapper.find('.field-stub').exists()).toBe(true))
    expect(imported).toEqual(['node--page--full--view'])
    expect((received.field_body!.props.schema as Schema['fields'][number]).type).toBe('text_trimmed')
    await settle()
    expect(entityNotes()).toEqual([])
  })
})
