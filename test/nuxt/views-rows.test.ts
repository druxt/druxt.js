import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { useNuxtApp } from '#imports'
import type { Component } from 'vue'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import DruxtViewComponent from '../../packages/views/src/runtime/components/DruxtView'
import { drupal, index, json, viewConfig, viewConfigFields, viewResults, viewResultsFields } from '../unit/fake-drupal'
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

  it('renders the raw field values, in the same order, when DruxtField is absent', async () => {
    site(viewConfigFields(), viewResultsFields())

    const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.text()).toContain('First'))

    // The excluded `nid` contributes nothing, so neither 1 nor 2 appears.
    expect(wrapper.text()).toBe('First2026-01-01T00:00:00+00:00Second2026-02-02T00:00:00+00:00')
    expect(resolutionWarnings()).toEqual([])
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
