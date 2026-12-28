import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { useNuxtApp } from '#imports'
import type { Component } from 'vue'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import DruxtViewComponent from '../../packages/views/src/runtime/components/DruxtView'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, json, requested, viewConfig, viewConfigFields, viewResults, viewResultsFields } from '../unit/fake-drupal'
import { nest, settle } from './helpers'

enableAutoUnmount(afterEach)

// The default row output: what a view renders when the site has written no
// wrapper for it. Mounted with the row components registered locally on
// DruxtView, which is the registry the module reads first, so each test picks
// its own branch without installing @druxt/entity.

const view = (components: Record<string, Component> = {}) =>
  nest(defineComponent({ ...DruxtViewComponent, components }) as Component)

/**
 * A stub row component that records every attribute it is handed.
 *
 * It declares no props, so everything the row output passes arrives in
 * `attrs` and a test can assert the prop *names*, not only their values. That
 * is what proves a fields row is handed no `mode`.
 *
 * @param name - The component's registered name.
 * @param seen - Collects one record per render.
 * @returns The stub component.
 */
const recorder = (name: string, seen: Record<string, unknown>[]): Component => defineComponent({
  name,
  inheritAttrs: false,
  setup(_props, { attrs }) {
    seen.push({ ...attrs })
    return () => h('span', { class: name }, String(attrs.uuid ?? ''))
  },
})

/** A Drupal serving a view's configuration and its results. */
const site = (config: unknown, results: unknown, prefix = '') => {
  const fake = drupal({
    [`GET ${prefix}/jsonapi`]: index(prefix, ['view--view', 'node--article']),
    [`GET ${prefix}/jsonapi/view/view`]: () => json({ data: [(config as { data: unknown }).data] }),
    [`GET ${prefix}/jsonapi/views/frontpage/page_1`]: () => json(results),
  })
  vi.stubGlobal('fetch', fake.fetch)
  return fake
}

// The uuid of the view's configuration entity.
const VIEW_UUID = 'c3b2c1a0-0000-4000-8000-000000000001'

let warnings: string[]

beforeEach(() => {
  warnings = []
  // Vue's own resolution warning is the thing the registry check exists to
  // avoid, so it is captured rather than silenced.
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => { warnings.push(args.map(String).join(' ')) })

  // @nuxt/test-utils keeps one app, and so one of each store, for the whole
  // file. Without emptying them a later test reads an earlier test's results:
  // a fields row served the entity row's rows renders only the fields they
  // happen to share, which reads as a row output bug rather than the test
  // fouling itself.
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Whether Vue warned that it could not resolve a component. */
const resolutionWarnings = () => warnings.filter((line) => /Failed to resolve component/i.test(line))

describe('an entity row', () => {
  it('renders each row through a registered DruxtEntity, with the four props named', async () => {
    site(viewConfig(), viewResults())
    const seen: Record<string, unknown>[] = []

    const wrapper = await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), {
      props: { viewId: 'frontpage', displayId: 'page_1' },
    })
    await settle(() => expect(seen.length).toBe(2))

    expect(wrapper.findAll('span.DruxtEntity').map((one) => one.text())).toEqual([
      'a0a0a0a0-0000-4000-8000-000000000001',
      'a0a0a0a0-0000-4000-8000-000000000002',
    ])
    // `mode` is the display's row view mode, inherited by page_1 from default.
    expect(Object.keys(seen[0]!).sort()).toEqual(['langcode', 'mode', 'type', 'uuid'])
    expect(seen[0]).toMatchObject({ type: 'node--article', uuid: 'a0a0a0a0-0000-4000-8000-000000000001', mode: 'teaser' })
  })

  // A signed-in visitor's token can allow fewer reads than the anonymous role, as a scope with fewer roles does.
  // Drupal then answers the view's configuration with no entity, though an anonymous reader gets it.
  it('reads the view\'s configuration as the anonymous visitor when the signed-in visitor\'s read finds none', async () => {
    const config = viewConfig()
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /jsonapi/view/view': (call) => json({ data: call.headers.Authorization ? [] : [config.data] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const auth = useNuxtApp().$druxt.auth!
    auth.setTokens({ access_token: 'scoped-token', expires_in: 300 })
    try {
      const seen: Record<string, unknown>[] = []
      await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(seen.length).toBe(2))
      expect(seen[0]).toMatchObject({ mode: 'teaser' })
      const configReads = fake.calls.filter((call) => call.url.includes('/jsonapi/view/view'))
      expect(configReads.map((call) => !!call.headers.Authorization)).toEqual([true, false])
    } finally {
      auth.clearTokens()
    }
  })

  it('warns in development when the view\'s configuration can be read by nobody, and still renders its rows', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /jsonapi/view/view': () => json({ data: [] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const seen: Record<string, unknown>[] = []
    await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(seen.length).toBe(2))
    expect(warnings.filter((line) => line.includes('frontpage') && line.includes('configuration'))).toHaveLength(1)
  })

  // Drupal answers a view read by its uuid with a 403 when the reader may not see it. 1.x read the results all the same.
  it.each([
    ['its uuid', 403, { uuid: VIEW_UUID }],
    ['its uuid', 404, { uuid: VIEW_UUID }],
    ['its name', 401, {}],
  ])('renders its rows when Drupal refuses the configuration, read by %s, with a %s', async (_by, status, more) => {
    const refuse = () => json({ errors: [{ status: String(status) }] }, status)
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /jsonapi/view/view': refuse,
      [`GET /jsonapi/view/view/${VIEW_UUID}`]: refuse,
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const seen: Record<string, unknown>[] = []
    await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), { props: { viewId: 'frontpage', displayId: 'page_1', ...more } })
    await settle(() => expect(seen.length).toBe(2))
    expect(seen[0]).toMatchObject({ mode: 'default' })
    expect(warnings.filter((line) => line.includes('frontpage') && line.includes('configuration'))).toHaveLength(1)
  })

  it('reads the configuration as the anonymous visitor when Drupal refuses the signed-in visitor\'s read', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      [`GET /jsonapi/view/view/${VIEW_UUID}`]: (call) => (call.headers.Authorization ? json({ errors: [{ status: '403' }] }, 403) : json(viewConfig())),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const auth = useNuxtApp().$druxt.auth!
    auth.setTokens({ access_token: 'scoped-token', expires_in: 300 })
    try {
      const seen: Record<string, unknown>[] = []
      await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), { props: { viewId: 'frontpage', displayId: 'page_1', uuid: VIEW_UUID } })
      await settle(() => expect(seen.length).toBe(2))
      expect(seen[0]).toMatchObject({ mode: 'teaser' })
    } finally {
      auth.clearTokens()
    }
  })

  it('keeps the configuration of the view it shows when a later read of it is refused', async () => {
    let refused = false
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /jsonapi/view/view': () => (refused ? json({ errors: [{ status: '403' }] }, 403) : json({ data: [viewConfig().data] })),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const seen: Record<string, unknown>[] = []
    const wrapper = await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(seen.length).toBe(2))
    refused = true
    useNuxtApp().$druxt.clearCache()
    await wrapper.setProps({ page: 1 })
    await settle(() => expect(fake.calls.filter((call) => call.url.includes('/jsonapi/views/'))).toHaveLength(2))
    await settle()
    // The display's exposed filter, which only its configuration has.
    expect(wrapper.find('form').exists()).toBe(true)
  })

  // Another view's fields, filters and view mode are not this one's.
  describe('a view-id that changes to a view whose configuration', () => {
    const change = async (second: () => Response) => {
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article']),
        'GET /jsonapi/view/view': (call) => (call.url.includes('recent') ? second() : json({ data: [viewConfig().data] })),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
        // Rows of its own, so each renders a component of its own.
        'GET /jsonapi/views/recent/page_1': () => json({ data: viewResults().data.map((row, at) => ({ ...row, id: `b0b0b0b0-0000-4000-8000-00000000000${at}` })) }),
      })
      vi.stubGlobal('fetch', fake.fetch)
      const seen: Record<string, unknown>[] = []
      const wrapper = await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(seen.length).toBe(2))
      seen.length = 0
      await wrapper.setProps({ viewId: 'recent' })
      await settle()
      return { fake, seen, wrapper }
    }

    it('is refused renders its rows in the default view mode, with no control of the view before it', async () => {
      const { seen, wrapper } = await change(() => json({ errors: [{ status: '403' }] }, 403))
      expect(seen.map((one) => one.mode)).toEqual(['default', 'default'])
      expect(wrapper.find('form').exists()).toBe(false)
    })

    it('cannot be read renders as on its first read, with nothing of the view before it', async () => {
      const { fake, seen, wrapper } = await change(() => json({ errors: [{ status: '500' }] }, 500))
      expect(seen).toEqual([])
      expect(wrapper.find('form').exists()).toBe(false)
      expect(wrapper.find('span.DruxtEntity').exists()).toBe(false)
      expect(fake.calls.filter((call) => call.url.includes('/jsonapi/views/recent'))).toHaveLength(0)
    })
  })

  it('renders in the default view mode when the row plugin names none', async () => {
    const config = viewConfig()
    // The fake's row names a view mode; this one names none.
    const options: { row?: unknown } = config.data.attributes.display.default.display_options
    options.row = { type: 'entity:node' }
    site(config, viewResults())
    const seen: Record<string, unknown>[] = []

    await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), {
      props: { viewId: 'frontpage', displayId: 'page_1' },
    })
    await settle(() => expect(seen.length).toBe(2))

    expect(seen[0]).toMatchObject({ mode: 'default' })
  })

  it('hands rows the URL\'s language, not the row resource\'s own langcode', async () => {
    // The row says `en`; the URL says `es`. A row's own langcode is the
    // default language, so passing it would load the wrong translation.
    const results = viewResults()
    results.data = results.data.map((row) => ({ ...row, attributes: { ...row.attributes, langcode: 'en' } })) as never
    site(viewConfig(), results, '/es')
    const seen: Record<string, unknown>[] = []

    await mountSuspended(view({ DruxtEntity: recorder('DruxtEntity', seen) }), {
      props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'es' },
    })
    await settle(() => expect(seen.length).toBe(2))

    expect(seen[0]).toMatchObject({ langcode: 'es' })
  })

  it('renders nothing, and warns nothing, when DruxtEntity is not registered', async () => {
    site(viewConfig(), viewResults())

    const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle()

    // The rows still reach a wrapper as `resources`, so a consumer renders
    // them itself. What must not happen is Vue's resolution warning, which is
    // the signal that an unregistered name was resolved and the string path
    // taken: that renders an unknown <druxtentity> element.
    // The display exposes a filter, so its form renders, with a label. No row does.
    expect(wrapper.findAll('span').filter((span) => !span.element.closest('form'))).toEqual([])
    expect(resolutionWarnings()).toEqual([])
  })
})

// 1.x passed what a wrapper wrote on a slot to what the slot rendered: `<slot name="results" class="card" />`.
describe('the attributes on a wrapper\'s slot', () => {
  const Wrapper = (name: string) => defineComponent({ setup: (_, { slots }) => () => h('section', slots[name]?.({ 'class': 'card', 'data-place': 'side' })) })
  const mount = async (name: string, config: { data: { attributes: { display: { default: { display_options: object } } } } } = viewConfig(), components: Record<string, Component> = {}, results: unknown = viewResults()) => {
    Object.assign(config.data.attributes.display.default.display_options, { sorts: { created: { id: 'created', exposed: true, expose: { label: 'Date' } } } })
    site(config, { ...(results as object), links: { next: { href: 'https://drupal.test/next' } } })
    const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1: Wrapper(name), ...components }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.find('section').element.children.length).toBeGreaterThan(0))
    return wrapper
  }

  it.each([['filters', 'form'], ['sorts', 'ul'], ['pager', 'nav']])('are on the default control of the %s slot', async (name, element) => {
    const control = (await mount(name)).find(element)
    expect(control.classes()).toContain('card')
    expect(control.attributes('data-place')).toBe('side')
  })

  it('are on each row of the results slot, beside the row\'s own props', async () => {
    const seen: Record<string, unknown>[] = []
    await mount('results', viewConfig(), { DruxtEntity: recorder('DruxtEntity', seen) })
    expect(seen).toHaveLength(2)
    expect(seen[0]).toMatchObject({ 'class': 'card', 'data-place': 'side', 'mode': 'teaser', 'uuid': 'a0a0a0a0-0000-4000-8000-000000000001' })
  })

  it('are on each field of a fields row', async () => {
    const seen: Record<string, unknown>[] = []
    await mount('results', viewConfigFields(), { DruxtField: recorder('DruxtField', seen) }, viewResultsFields())
    expect(seen).toHaveLength(4)
    expect(seen.every((one) => one.class === 'card')).toBe(true)
    expect(seen[0]).toMatchObject({ field: 'title' })
  })

  it('are on every part of the default slot', async () => {
    const wrapper = await mount('default', viewConfig(), { DruxtEntity: recorder('DruxtEntity', []) })
    for (const element of ['form', 'ul', 'nav']) expect(wrapper.find(element).classes()).toContain('card')
  })
})

describe('a fields row', () => {
  it('renders one DruxtField per listed field, in the display\'s order, with no mode', async () => {
    site(viewConfigFields(), viewResultsFields())
    const seen: Record<string, unknown>[] = []

    await mountSuspended(view({ DruxtField: recorder('DruxtField', seen) }), {
      props: { viewId: 'frontpage', displayId: 'page_1' },
    })
    await settle(() => expect(seen.length).toBe(4))

    // Two rows times two rendered fields: `nid` is excluded, and page_1
    // inherits the field list from the default display.
    expect(seen.map((one) => one.field)).toEqual(['title', 'created', 'title', 'created'])
    // No `mode`: a fields row has no view mode, and the formatter is in the view. The language travels, as the
    // entity row's does, so a field reads the store under the prefix the view seeded the rows under.
    expect(Object.keys(seen[0]!).sort()).toEqual(['display', 'field', 'langcode', 'type', 'uuid'])
    expect(seen[0]).toMatchObject({
      type: 'node--article',
      uuid: 'a0a0a0a0-0000-4000-8000-000000000001',
      field: 'title',
      display: { type: 'string', settings: { link_to_entity: true }, label: 'Title' },
    })
    // An empty label in Views means hidden.
    expect(seen[1]).toMatchObject({ field: 'created', display: { label: false } })
  })

  it('hands each field the URL\'s language, as the entity row does', async () => {
    site(viewConfigFields(), viewResultsFields(), '/es')
    const seen: Record<string, unknown>[] = []
    await mountSuspended(view({ DruxtField: recorder('DruxtField', seen) }), {
      props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'es' },
    })
    await settle(() => expect(seen.length).toBe(4))
    expect(seen.every((one) => one.langcode === 'es')).toBe(true)
  })

  // The view's handler has Drupal's `nid`, and JSON:API has a node's ID under a name of its own.
  it('hands an ID handler\'s DruxtField the name JSON:API gives the ID, and renders it with no request', async () => {
    const config = viewConfigFields()
    // A title that links to its entity would read the entity's path.
    const { fields } = config.data.attributes.display.default.display_options
    Object.assign(fields.nid, { exclude: false })
    fields.title.settings.link_to_entity = false
    // A row has its langcode, which a field on its own reads too.
    const results = viewResultsFields()
    for (const { attributes } of results.data) Object.assign(attributes, { langcode: 'en' })
    const fake = site(config, results)
    const { default: DruxtField } = await import('../../packages/entity/src/runtime/components/DruxtField')

    const wrapper = await mountSuspended(view({ DruxtField: DruxtField as Component }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.text()).toContain('Second'))
    const ids = wrapper.findAllComponents({ name: 'DruxtField' }).filter((one) => one.props('field') === 'drupal_internal__nid')
    expect(ids.map((one) => one.text())).toEqual(['1', '2'])
    expect(fake.calls.filter((call) => call.url.includes('/node/article'))).toEqual([])
  })

  // A view has the bundle handler as `type`. JSON:API has a node's bundle as a reference under a name of its own, as
  // `type` is the resource's.
  it('hands a bundle handler\'s DruxtField the name JSON:API gives the bundle, and renders the bundle\'s label', async () => {
    const TYPE_UUID = 'd4d4d4d4-0000-4000-8000-000000000001'
    const config = viewConfigFields()
    Object.assign(config.data.attributes.display.default.display_options, { fields: { type: { id: 'type', field: 'type', type: 'entity_reference_label', settings: { link: false }, label: '' } } })
    const results = viewResultsFields()
    for (const row of results.data) Object.assign(row, { attributes: { ...row.attributes, langcode: 'en' }, relationships: { node_type: { data: { type: 'node_type--node_type', id: TYPE_UUID, meta: { drupal_internal__target_id: 'article' } } } } })
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'node_type--node_type']),
      'GET /jsonapi/view/view': () => json({ data: [config.data] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(results),
      [`GET /jsonapi/node_type/node_type/${TYPE_UUID}`]: () => json({ data: { type: 'node_type--node_type', id: TYPE_UUID, attributes: { langcode: 'en', name: 'Article', drupal_internal__type: 'article' } } }),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const { default: DruxtField } = await import('../../packages/entity/src/runtime/components/DruxtField')
    const { default: DruxtEntity } = await import('../../packages/entity/src/runtime/components/DruxtEntity')
    // The label's formatter renders the bundle through the registered DruxtEntity. The file's other tests have none.
    const { components } = useNuxtApp().vueApp._context
    components.DruxtEntity = DruxtEntity as Component
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockRejectedValue(Object.assign(new Error('No Druxt schema'), { absent: true }))
    try {
      const wrapper = await mountSuspended(view({ DruxtField: DruxtField as Component }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      const fields = () => wrapper.findAllComponents({ name: 'DruxtField' })
      await settle(() => expect(fields().map((one) => one.text())).toEqual(['Article', 'Article']))
      expect(fields().map((one) => one.props('field'))).toEqual(['node_type', 'node_type'])
      wrapper.unmount()
    } finally {
      delete components.DruxtEntity
    }
  })

  it('renders the raw field values, in the same order, when DruxtField is absent', async () => {
    site(viewConfigFields(), viewResultsFields())

    const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.text()).toContain('First'))

    // The excluded `nid` contributes nothing, so neither 1 nor 2 appears.
    expect(wrapper.text()).toBe('First2026-01-01T00:00:00+00:00Second2026-02-02T00:00:00+00:00')
    expect(resolutionWarnings()).toEqual([])
  })

  // Each field reads its value from the Druxt store, where the view puts its rows.
  it.each([
    ['its results are flushed', () => useDruxtViewsStore().flushResults({ viewId: 'frontpage' })],
    ['the Druxt cache is cleared', () => useDruxtStore().clearCache()],
  ])('renders the new value of each field when the view reads again after %s', async (_when, flush) => {
    const config = viewConfigFields()
    config.data.attributes.display.default.display_options.fields.title.settings.link_to_entity = false
    const results = viewResultsFields()
    const row = { ...results.data[0]!, attributes: { ...results.data[0]!.attributes, langcode: 'en', title: 'Old' } }
    const fake = site(config, { ...results, data: [row] })
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockRejectedValue(Object.assign(new Error('No Druxt schema'), { absent: true }))
    const wrapper = await mountSuspended(view({ DruxtField: DruxtFieldComponent as Component }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.text()).toContain('Old'))
    row.attributes.title = 'New'
    flush()
    await settle(() => expect(wrapper.text()).toContain('New'))
    expect(wrapper.text()).not.toContain('Old')
    expect(requested(fake.calls).filter((call) => !call.endsWith('/jsonapi') && !call.includes('/jsonapi/view'))).toEqual([])
  })
})

describe('a view with a wrapper of its own', () => {
  it('renders the wrapper, not the rows: a wrapper that ignores the slot replaces the default', async () => {
    site(viewConfig(), viewResults())
    const seen: Record<string, unknown>[] = []
    const Wrapper = defineComponent({
      props: { resources: { type: Array, default: () => [] } },
      setup: (props) => () => h('ul', props.resources.map((row) => h('li', (row as { id: string }).id))),
    })

    const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1: Wrapper, DruxtEntity: recorder('DruxtEntity', seen) }), {
      props: { viewId: 'frontpage', displayId: 'page_1' },
    })
    await settle(() => expect(wrapper.findAll('li').length).toBe(2))

    // The site's own listing, and the default row output never rendered.
    expect(seen).toEqual([])
  })
})
