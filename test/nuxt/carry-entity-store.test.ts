import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtEntityFormComponent from '../../packages/entity/src/runtime/components/DruxtEntityForm'
import DruxtEntityFormButtonsComponent from '../../packages/entity/src/runtime/components/DruxtEntityFormButtons'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { druxtEntityProps } from '../../packages/entity/src/runtime/props'
import { drupal, index, individual, json, PAGE_UUID, pageNode, userResource } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { settle } from './helpers'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

// The rules 0.26.0 gave an entity that renders from the store, checked against the 2.x components.

enableAutoUnmount(afterEach)

const SECOND_UUID = 'b0b0b0b0-0000-4000-8000-000000000021'
// A page's form display with its title only.
const pageForm = {
  id: 'node--page--default--form',
  resourceType: 'node--page',
  fields: [{
    id: 'title',
    description: '',
    label: { text: 'Title', position: 'above' },
    cardinality: 1,
    required: true,
    type: 'string_textfield',
    weight: 0,
    settings: { config: {}, display: {}, storage: {} },
    thirdPartySettings: {},
  }],
  groups: [],
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'form', filter: [], href: '' },
} as unknown as Schema

const SCHEMAS = { 'node--page--default--form': pageForm, 'node--page--default--view': pageView } as unknown as Record<string, Schema>

/** A page with its own id and title. */
const pageOf = (id: string, title: string): FakeResource => ({
  ...pageNode,
  id,
  attributes: { ...pageNode.attributes, title, field_body: { value: `<p>${title} body.</p>`, format: 'basic_html', processed: `<p>${title} body.</p>` } },
})
const first = pageOf(PAGE_UUID, 'First page')
const second = pageOf(SECOND_UUID, 'Second page')
const spanish = pageOf(PAGE_UUID, 'Acerca de Druxt')

type Reply = Parameters<typeof drupal>[0][string]

let calls: Call[]
const reads = (uuid = PAGE_UUID) => calls.filter((call) => call.method === 'GET' && call.url.includes(`/node/page/${uuid}`)).length
const site = (routes: Record<string, Reply> = {}) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    'GET /es/jsonapi': index('/es', ['node--page', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(first) as Reply,
    [`GET /jsonapi/node/page/${SECOND_UUID}`]: individual(second) as Reply,
    [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual(spanish) as Reply,
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

/** Writes a page into the store with a title, as a save or another reader does. */
const stored = (page: FakeResource, title: string, prefix?: string) =>
  useDruxtStore().addResource({ resource: { data: { ...page, attributes: { ...page.attributes, title } } as never }, prefix })

interface Shown { id?: string, attributes?: Record<string, unknown>, relationships?: Record<string, { data?: unknown }>, included?: Array<{ id: string }> }
// The renders of the view wrapper, by the entity it showed, and the entity each wrapper was last handed.
let renders: Record<string, number>
let handed: Record<string, Shown | undefined>
/** A view wrapper that renders the entity's title and its fields, and counts its renders. */
const shown = (name: string) => defineComponent({
  props: druxtEntityProps,
  setup: (props, { slots }) => () => {
    const entity = props.entity as Shown | undefined
    handed[name] = entity
    if (entity?.id) renders[entity.id] = (renders[entity.id] || 0) + 1
    return h('article', { 'data-name': name }, [h('p', { class: 'shown' }, String(entity?.attributes?.title ?? '')), slots.default?.()])
  },
})

beforeAll(() => {
  useNuxtApp().vueApp.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  renders = {}
  handed = {}
  useDruxtStore().clearCache({ drafts: true })
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  site()
})

afterEach(() => vi.restoreAllMocks())

const titles = (wrapper: VueWrapper) => wrapper.findAll('p.shown').map((title) => title.text())
const titleOf = (wrapper: VueWrapper, name: string) => wrapper.find(`article[data-name="${name}"] p.shown`).text()

/**
 * Mounts entity A, whose props a test can change, and entity B beside it, as a teaser elsewhere on the page shows
 * the same entity.
 */
const mountPair = async (initial: Record<string, unknown> = {}) => {
  const A = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: shown('a') } }) as Component
  const B = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: shown('b') } }) as Component
  const props = ref<Record<string, unknown>>({ type: 'node--page', uuid: PAGE_UUID, ...initial })
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h('main', [h(A, props.value), h(B, { type: 'node--page', uuid: PAGE_UUID })]),
  }), { attachTo: document.body })
  await settle(() => expect(wrapper.findAll('article')).toHaveLength(2))
  return { wrapper, props }
}

/** Mounts one entity, with the props and listeners a test gives it. */
const mountOne = async (given: Record<string, unknown> = {}) => {
  const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: shown('a') } }) as Component
  const props = ref<Record<string, unknown>>({ type: 'node--page', uuid: PAGE_UUID, ...given })
  const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, props.value)]) }), { attachTo: document.body })
  return { wrapper, props }
}

describe('an entity that renders from the store, as in 1.x', () => {
  it('follows the store again after its field is set to the value it already has', async () => {
    const { wrapper } = await mountPair()
    stored(first, 'Stored')
    await settle(() => expect(titles(wrapper)).toEqual(['Stored', 'Stored']))

    // A field hands back the value the entity holds, as a widget does when it is touched and left as it was.
    const field = wrapper.find('article[data-name="a"]').findComponent({ name: 'DruxtField' })
    field.vm.$emit('update:modelValue', JSON.parse(JSON.stringify(field.props('modelValue'))))
    await settle()

    stored(first, 'Again')
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('Again'))
  })

  it('keeps the entity it handed its wrapper, and renders nothing again, when the store gets the same copy', async () => {
    const { wrapper } = await mountPair()
    const entities = [handed.a, handed.b]
    const before = { ...renders }
    const text = wrapper.text()

    // As another component's read of the same entity stores it again.
    stored(first, 'First page')
    await settle()

    expect(handed.a).toBe(entities[0])
    expect(handed.b).toBe(entities[1])
    expect(renders).toEqual(before)
    expect(wrapper.text()).toBe(text)
  })

  it('renders each entity that shows a stored copy once, with what was stored', async () => {
    const { wrapper } = await mountPair()
    const before = renders[PAGE_UUID]!

    stored(first, 'Stored')
    await settle(() => expect(titles(wrapper)).toEqual(['Stored', 'Stored']))
    await settle()

    // Both entities show the page.
    expect(renders[PAGE_UUID]! - before).toBe(2)
  })

  it('renders nothing again when the store gets another entity of its type', async () => {
    await mountPair()
    const before = { ...renders }
    expect(before[PAGE_UUID]).toBeGreaterThan(0)

    stored(second, 'Another page')
    await settle()
    expect(renders).toEqual(before)
  })

  it('leaves an entity in another language alone when the store gets a copy under another prefix', async () => {
    const { wrapper } = await mountPair({ langcode: 'es' })
    expect(titleOf(wrapper, 'a')).toBe('Acerca de Druxt')

    stored(first, 'Stored in English')
    await settle(() => expect(titleOf(wrapper, 'b')).toBe('Stored in English'))
    expect(titleOf(wrapper, 'a')).toBe('Acerca de Druxt')
  })

  it('reads the entity once when its language changes', async () => {
    const { wrapper, props } = await mountPair()
    props.value = { ...props.value, langcode: 'es' }
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('Acerca de Druxt'))
    await settle()
    expect(calls.filter((call) => call.method === 'GET' && call.url.includes(`/es/jsonapi/node/page/${PAGE_UUID}`))).toHaveLength(1)
  })

  it('tells its parent of the entity it loaded once, and not again when the store gets the same copy', async () => {
    const updates: unknown[] = []
    const { wrapper } = await mountOne({ 'onUpdate:modelValue': (value: unknown) => updates.push(value) })
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    await settle()
    expect(updates).toHaveLength(1)

    // Stored again unchanged, the parent hears nothing.
    stored(first, 'First page')
    await settle()
    expect(updates).toHaveLength(1)
  })

  it('follows the store when it was rendered from the payload, with no read of its own', async () => {
    const nuxtApp = useNuxtApp()
    // As the server left it: the entity and its schema in the stores, and the payload naming both.
    useDruxtStore().addResource({ resource: { data: first as never } })
    const schemas = useDruxtSchemaStore().schemas
    schemas[''] = { ...schemas[''], 'node--page--default--view': SCHEMAS['node--page--default--view']! }
    nuxtApp.payload.data[`druxt:DruxtEntity:${JSON.stringify(['node--page', PAGE_UUID, 'default', undefined, undefined, 0])}:wrapper`] = {
      is: 'DruxtEntityNodePage',
      options: ['DruxtEntityNodePage'],
      settings: { query: {} },
      wrapperProps: ['entity'],
      listens: false,
      state: { entity: { type: 'node--page', id: PAGE_UUID, included: [] }, display: { id: 'node--page--default--view', prefix: '' }, notice: null },
    }
    nuxtApp.isHydrating = true
    let wrapper: VueWrapper
    try {
      ;({ wrapper } = await mountOne())
      await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(reads()).toBe(0)

    stored(first, 'Stored')
    await settle(() => expect(titles(wrapper)).toEqual(['Stored']))
  })

  it('leaves the store\'s copy as it was when its entity is edited, through a field or in place', async () => {
    const { wrapper } = await mountOne()
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    // As a wrapper's own control writes to the entity it was handed.
    handed.a!.attributes!.title = 'In place'
    await settle(() => expect(titles(wrapper)).toEqual(['In place']))
    wrapper.findComponent({ name: 'DruxtField' }).vm.$emit('update:modelValue', { value: 'Edited', format: 'basic_html', processed: 'Edited' })
    await settle(() => expect(wrapper.text()).toContain('Edited'))

    const kept = useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID })!
    expect(kept.attributes!.title).toBe('First page')
    expect((kept.attributes!.field_body as { value: string }).value).toBe('<p>First page body.</p>')
  })

  it('reads the entity from Drupal again with query.bypassCache: true, though the store holds it', async () => {
    const { wrapper } = await mountPair()
    expect(reads()).toBe(1)
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: shown('c') } }) as Component
    const fresh = await mountSuspended(defineComponent({ setup: () => () => h('aside', [h(Entity, { type: 'node--page', uuid: PAGE_UUID, settings: { query: { bypassCache: true } } })]) }), { attachTo: document.body })
    await settle(() => expect(fresh.find('article').exists()).toBe(true))
    expect(reads()).toBe(2)
    expect(titles(wrapper)).toEqual(['First page', 'First page'])
  })
})

/** A reply a test can hold, and let go later. While it is not held, it answers at once. */
const holdable = (reply: Reply) => {
  let holding = false
  const waiting: Array<() => void> = []
  return {
    reply: (async (call: Call) => {
      if (holding) await new Promise<void>((resolve) => waiting.push(resolve))
      return (reply as (call: Call) => Response)(call)
    }) as unknown as Reply,
    hold: () => {
      holding = true
    },
    /** Waits for a request to be held. */
    hit: () => settle(() => expect(waiting.length).toBeGreaterThan(0)),
    release: () => {
      holding = false
      waiting.splice(0).forEach((resolve) => resolve())
    },
  }
}

// The store keeps none of a read that a cache clear overtook, as the answer may be from before the clear.
describe('an entity whose read a cache clear overtook, as in 1.x', () => {
  it('reads the entity again when the store was cleared as its answer arrived, and follows the store from then on', async () => {
    let cleared = false
    site({
      [`GET /jsonapi/node/page/${PAGE_UUID}`]: ((call: Call) => {
        const response = (individual(first) as (call: Call) => Response)(call)
        if (!cleared) {
          cleared = true
          useDruxtStore().flushResource({})
        }
        return response
      }) as Reply,
    })
    const { wrapper } = await mountOne()
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    await settle()
    expect(cleared).toBe(true)
    expect(reads()).toBe(2)
    expect(useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID })).toBeTruthy()

    stored(first, 'Stored')
    await settle(() => expect(titles(wrapper)).toEqual(['Stored']))
  })

  it('reads the entity again for each clear, when a second one arrives as the second answer does', async () => {
    let answers = 0
    site({
      [`GET /jsonapi/node/page/${PAGE_UUID}`]: ((call: Call) => {
        answers++
        const title = `Answer ${answers}`
        const response = (individual({ ...first, attributes: { ...first.attributes, title } }) as (call: Call) => Response)(call)
        if (answers < 3) useDruxtStore().flushResource({})
        return response
      }) as Reply,
    })
    const { wrapper } = await mountOne()
    await settle(() => expect(titles(wrapper)).toEqual(['Answer 3']))
    await settle()
    expect(reads()).toBe(3)

    stored(first, 'Stored')
    await settle(() => expect(titles(wrapper)).toEqual(['Stored']))
  })

  it('reads the entity again when the store was cleared while Drupal refused it, as a sign-in does', async () => {
    const refusal = { errors: [{ status: '403', title: 'Forbidden' }] }
    let signedIn = false
    let answers = 0
    site({
      [`GET /jsonapi/node/page/${PAGE_UUID}`]: ((call: Call) => {
        answers++
        const response = signedIn ? (individual(first) as (call: Call) => Response)(call) : json(refusal, 403)
        if (!signedIn) {
          signedIn = true
          useDruxtStore().clearCache()
        }
        return response
      }) as Reply,
    })
    const { wrapper } = await mountOne()
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    await settle()
    expect(answers).toBe(2)
  })

  it('asks once for an entity Drupal refuses, when nothing cleared the store meanwhile', async () => {
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const { wrapper } = await mountOne()
    await settle(() => expect(reads()).toBe(1))
    await settle()
    expect(reads()).toBe(1)
    expect(wrapper.find('article').exists()).toBe(false)
  })

  it('shows a newer copy stored while its read was out, in place of the answer from before the clear', async () => {
    const page = holdable(individual(first) as Reply)
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: page.reply })
    page.hold()
    const { wrapper } = await mountOne()
    await page.hit()
    // The clear overtakes the read, and another reader stores a newer copy.
    useDruxtStore().flushResource({})
    stored(first, 'Newer')
    page.release()
    await settle(() => expect(titles(wrapper)).toEqual(['Newer']))
  })

  it('includes what a newer copy links to, and not what the answer from before the clear included', async () => {
    const editor: FakeResource = { ...userResource, id: 'b0b0b0b0-0000-4000-8000-000000000031', attributes: { ...userResource.attributes, display_name: 'Editor' } }
    const page = holdable(individual(first, [userResource, editor]) as Reply)
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: page.reply, [`GET /jsonapi/user/user/${editor.id}`]: individual(editor) as Reply })
    page.hold()
    const { wrapper } = await mountOne({ settings: { query: { include: ['uid'] } } })
    await page.hit()
    // The clear overtakes the read, and another reader stores a newer copy with another author.
    useDruxtStore().flushResource({})
    useDruxtStore().addResource({ resource: { data: { ...first, relationships: { uid: { data: { type: 'user--user', id: editor.id } } } } as never } })
    page.release()
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    await settle(() => expect(handed.a?.relationships?.uid?.data).toEqual({ type: 'user--user', id: editor.id }))
    expect(handed.a!.included!.map((item) => item.id)).toEqual([editor.id])
  })
})

describe('an entity whose parent stops giving it a value, as in 1.x', () => {
  it('loads the entity by its uuid, and follows the store from then on', async () => {
    const given = { ...JSON.parse(JSON.stringify(first)), attributes: { ...first.attributes, title: 'From the parent' } }
    const { wrapper, props } = await mountOne({ modelValue: given })
    await settle(() => expect(titles(wrapper)).toEqual(['From the parent']))
    expect(reads()).toBe(0)

    // The parent's value goes, and the uuid stays.
    props.value = { type: 'node--page', uuid: PAGE_UUID }
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    expect(reads()).toBe(1)

    stored(first, 'Stored')
    await settle(() => expect(titles(wrapper)).toEqual(['Stored']))
  })
})

// Unsaved edits stay on their entity until its uuid changes. A read of the same entity never replaces them.
describe('an entity with unsaved edits, as in 1.x', () => {
  const control = (wrapper: VueWrapper) => wrapper.find('article[data-name="a"] input')

  it('keeps an edit made in its form display as a preview when its schema type flips to view and back, with no request', async () => {
    const { wrapper, props } = await mountPair()
    props.value = { ...props.value, schemaType: 'form' }
    await settle(() => expect(control(wrapper).exists()).toBe(true))
    await control(wrapper).setValue('Draft')
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('Draft'))
    const before = reads()

    props.value = { ...props.value, schemaType: 'view' }
    await settle(() => expect(control(wrapper).exists()).toBe(false))
    await settle()
    expect(titleOf(wrapper, 'a')).toBe('Draft')
    // The entity beside it shows the stored one.
    expect(titleOf(wrapper, 'b')).toBe('First page')
    expect(reads()).toBe(before)

    props.value = { ...props.value, schemaType: 'form' }
    await settle(() => expect(control(wrapper).exists()).toBe(true))
    expect((control(wrapper).element as HTMLInputElement).value).toBe('Draft')
  })

  it('keeps an unsaved edit when the store is cleared under it, while the entity beside it is read again', async () => {
    const { wrapper } = await mountPair()
    handed.a!.attributes!.title = 'Edited in A'
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('Edited in A'))
    const before = reads()

    useDruxtStore().clearCache()
    await settle(() => expect(reads()).toBeGreaterThan(before))
    await settle()
    expect(titleOf(wrapper, 'a')).toBe('Edited in A')
    expect(titleOf(wrapper, 'b')).toBe('First page')
  })

  it('keeps an edit made while the entity is read again, and not in another that shows it', async () => {
    const page = holdable(individual(first) as Reply)
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: page.reply })
    const { wrapper } = await mountPair()
    page.hold()
    useDruxtStore().clearCache()
    await page.hit()
    const [a, b] = ['a', 'b'].map((name) => wrapper.find(`article[data-name="${name}"]`))
    a!.findComponent({ name: 'DruxtField' }).vm.$emit('update:modelValue', { value: 'Typed', format: 'basic_html', processed: 'Typed' })
    await settle(() => expect(a!.text()).toContain('Typed'))
    page.release()
    await settle(() => expect(useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID })).toBeTruthy())
    await settle()
    expect(a!.text()).toContain('Typed')
    expect(b!.text()).toContain('First page body.')
    // One that appears later takes the data the page holds.
    const { wrapper: later } = await mountOne()
    await settle(() => expect(later.text()).toContain('First page body.'))
  })

  it('drops the edit when its uuid changes, and shows the entity as stored when the uuid changes back', async () => {
    const { wrapper, props } = await mountPair()
    handed.a!.attributes!.title = 'Edited in A'
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('Edited in A'))

    props.value = { ...props.value, uuid: SECOND_UUID }
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('Second page'))
    props.value = { ...props.value, uuid: PAGE_UUID }
    await settle(() => expect(titleOf(wrapper, 'a')).toBe('First page'))
  })
})

// 0.26.0's `dirty`, read through a template ref, for a page's unsaved changes notice.
describe('dirty on an entity, as in 1.x', () => {
  /** Mounts one entity with a template ref a test reads `dirty` from. */
  const mountRef = async (given: Record<string, unknown> = {}) => {
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: shown('a') } }) as Component
    const entity = ref<{ dirty?: boolean }>()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { type: 'node--page', uuid: PAGE_UUID, ...given, ref: entity })]) }), { attachTo: document.body })
    return { wrapper, entity }
  }

  it('is false for a loaded entity, and true once it is edited in place, whatever the store gets after', async () => {
    const { wrapper, entity } = await mountRef()
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    expect(entity.value!.dirty).toBe(false)

    // As a widget that writes to the entity it was handed.
    handed.a!.attributes!.title = 'Edited'
    await settle(() => expect(titles(wrapper)).toEqual(['Edited']))
    expect(entity.value!.dirty).toBe(true)

    // A stored copy leaves the edit, and the entity stays dirty.
    stored(first, 'Stored')
    await settle()
    expect(titles(wrapper)).toEqual(['Edited'])
    expect(entity.value!.dirty).toBe(true)
  })

  it('is false while the entity loads, and still sees an edit made after it loaded', async () => {
    const page = holdable(individual(first) as Reply)
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: page.reply })
    page.hold()
    const { wrapper, entity } = await mountRef()
    await page.hit()
    // As a page's notice reads it while the entity loads.
    expect(entity.value!.dirty).toBe(false)
    page.release()
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    expect(entity.value!.dirty).toBe(false)

    handed.a!.attributes!.title = 'Edited'
    await settle(() => expect(entity.value!.dirty).toBe(true))
  })

  it('stays false for an entity the parent gives, whose edits are the parent\'s', async () => {
    const given = ref(JSON.parse(JSON.stringify(first)) as Record<string, unknown>)
    const { wrapper, entity } = await mountRef({ modelValue: given.value })
    await settle(() => expect(titles(wrapper)).toEqual(['First page']))
    handed.a!.attributes!.title = 'Edited by the parent'
    await settle(() => expect(titles(wrapper)).toEqual(['Edited by the parent']))
    expect(entity.value!.dirty).toBe(false)
  })
})


// 1.x's DruxtEntityForm extended DruxtEntity, so a form followed the store and was read again after a cache clear.
describe('a form that renders from the store, as in 1.x', () => {
  beforeAll(() => {
    useNuxtApp().vueApp.component('DruxtEntityFormButtons', DruxtEntityFormButtonsComponent)
  })

  const control = (wrapper: VueWrapper) => wrapper.find('input')
  const mountForm = async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityFormComponent as Component, { type: 'node--page', uuid: PAGE_UUID })]) }), { attachTo: document.body })
    await settle(() => expect((control(wrapper).element as HTMLInputElement | undefined)?.value).toBe('First page'))
    return wrapper
  }

  it('shows a newer copy the store gets while it has no unsaved edits, and keeps an edit over the next one', async () => {
    const wrapper = await mountForm()
    stored(first, 'Stored')
    await settle(() => expect((control(wrapper).element as HTMLInputElement).value).toBe('Stored'))
    expect(wrapper.find('.druxt-form__status').text()).toBe('')

    await control(wrapper).setValue('Mine')
    stored(first, 'Newer')
    await settle()
    expect((control(wrapper).element as HTMLInputElement).value).toBe('Mine')
    expect(wrapper.find('.druxt-form__status').text()).toBe('Unsaved changes')
  })

  it('reads the entity again after a cache clear, and keeps an unsaved edit', async () => {
    const wrapper = await mountForm()
    await control(wrapper).setValue('Mine')
    expect(reads()).toBe(1)
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(pageOf(PAGE_UUID, 'First page, for a visitor')) as Reply })
    useDruxtStore().clearCache()
    await settle(() => expect(reads()).toBe(1))
    await settle()
    expect((control(wrapper).element as HTMLInputElement).value).toBe('Mine')
    // Reset goes back to the entity as the read after the clear gave it.
    await wrapper.find('form').trigger('reset')
    await settle(() => expect((control(wrapper).element as HTMLInputElement).value).toBe('First page, for a visitor'))
  })

  it('saves through a new draft after a cache clear closed the one it had', async () => {
    const wrapper = await mountForm()
    site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: (call: Call) => json({ data: { ...first, attributes: { ...first.attributes, ...(JSON.parse(String(call.body)) as { data: { attributes: object } }).data.attributes } } }) })
    useDruxtStore().clearCache({ drafts: true })
    await settle(() => expect(reads()).toBe(1))
    await settle()
    await control(wrapper).setValue('Saved after the clear')
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(wrapper.find('.druxt-form__status').text()).toBe('Saved'))
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)
  })

  it('stops showing an entity Drupal refuses after a cache clear', async () => {
    const wrapper = await mountForm()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    useDruxtStore().clearCache()
    await settle(() => expect(control(wrapper).exists()).toBe(false))
  })
})
