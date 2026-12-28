import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { clearNuxtData, useNuxtApp, useRoute } from '#imports'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { BASE_URL, drupal, index, individual } from '../unit/fake-drupal'
import type { FakeResource } from '../unit/fake-drupal'
import { useDruxtEntity } from '../../packages/entity/src/runtime/composables'
import { headingDisplays } from '../../packages/entity/src/runtime/utils/headings'
import { druxtEntityProps } from '../../packages/entity/src/runtime/props'
import { matchAnyPath, settle } from './helpers'

// Drupal's defaults with no site code: a bundle with no stored display, and heading ids for on-page navigation.

enableAutoUnmount(afterEach)

const TERM = 'd0d0d0d0-0000-4000-8000-000000000001'
const ARTICLE = 'd0d0d0d0-0000-4000-8000-000000000002'
const SECOND = 'e1e1e1e1-0000-4000-8000-000000000003'
// An article that is only ever rendered inside another entity. No render of it outside one leaves a heading plan
// behind for a later test to take.
const NESTED = 'a3a3a3a3-0000-4000-8000-000000000007'

const textField = (id: string, type = 'text_default') => ({ id, description: null, label: { text: id, position: 'hidden' }, required: false, type, weight: 0, settings: { config: {}, display: {} }, thirdPartySettings: {} })
const articleView = {
  id: 'node--article--default--view',
  resourceType: 'node--article',
  fields: [textField('body'), textField('field_tips')],
  groups: [],
  config: { entityType: 'node', bundle: 'article', mode: 'default', schemaType: 'view', filter: [], href: '' },
} as unknown as Schema
const html = (processed: string) => ({ value: processed, format: 'basic_html', processed })
// A page rendering two paragraphs in a view mode: their headings belong to the page's subtree.
const PAGE = 'f2f2f2f2-0000-4000-8000-000000000004'
const SECTION = 'f2f2f2f2-0000-4000-8000-000000000005'
const SECOND_SECTION = 'f2f2f2f2-0000-4000-8000-000000000006'
const pageView = {
  id: 'node--page--default--view',
  resourceType: 'node--page',
  fields: [textField('body'), { id: 'field_sections', description: null, label: { text: 'Sections', position: 'hidden' }, required: false, type: 'entity_reference_entity_view', weight: 1, cardinality: -1, settings: { config: { handler_settings: { target_bundles: { text: 'text' } } }, display: { view_mode: 'default' }, storage: { target_type: 'paragraph' } }, thirdPartySettings: {} }],
  groups: [],
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view', filter: [], href: '' },
} as unknown as Schema
const sectionView = {
  id: 'paragraph--text--default--view',
  resourceType: 'paragraph--text',
  fields: [textField('field_text')],
  groups: [],
  config: { entityType: 'paragraph', bundle: 'text', mode: 'default', schemaType: 'view', filter: [], href: '' },
} as unknown as Schema
const section = (id: string, processed: string): FakeResource => ({ type: 'paragraph--text', id, links: { self: { href: `${BASE_URL}/jsonapi/paragraph/text/${id}` } }, attributes: { field_text: html(processed) } })
const sections = [section(SECTION, '<h2>Method</h2><h3 id="tips">Tips</h3>'), section(SECOND_SECTION, '<h2>Method</h2><h2>Intro</h2>')]
const page: FakeResource = {
  type: 'node--page',
  id: PAGE,
  links: { self: { href: `${BASE_URL}/jsonapi/node/page/${PAGE}` } },
  attributes: { title: 'Docs', body: html('<h2>Intro</h2>') },
  relationships: { field_sections: { data: [{ type: 'paragraph--text', id: SECTION }, { type: 'paragraph--text', id: SECOND_SECTION }] } },
}
const article: FakeResource = {
  type: 'node--article',
  id: ARTICLE,
  links: { self: { href: `${BASE_URL}/jsonapi/node/article/${ARTICLE}` } },
  attributes: { title: 'Bread', body: html('<h2>Method</h2><p>Knead.</p><h3>Method</h3>'), field_tips: html('<h2 id="tips">Tips</h2><h2>Method</h2>') },
}

// What the schema generator builds for a vocabulary made in the UI.
const synthesized = {
  id: 'taxonomy_term--topics--default--view',
  resourceType: 'taxonomy_term--topics',
  fields: [{ id: 'description', description: null, label: { text: 'Description', position: 'hidden' }, required: false, type: 'text_default', weight: 0, settings: { config: {}, display: {} }, thirdPartySettings: {} }],
  groups: [],
  config: { entityType: 'taxonomy_term', bundle: 'topics', mode: 'default', schemaType: 'view', filter: [], href: '', synthesized: true },
  synthesized: true,
} as unknown as Schema

const term: FakeResource = {
  type: 'taxonomy_term--topics',
  id: TERM,
  links: { self: { href: `${BASE_URL}/jsonapi/taxonomy_term/topics/${TERM}` } },
  attributes: { name: 'Baking', drupal_internal__tid: 9, description: { value: '<p>Bread and cakes.</p>', format: 'basic_html', processed: '<p>Bread and cakes.</p>' } },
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
    if (id.startsWith('taxonomy_term--topics--')) return synthesized
    if (id.startsWith('node--article--')) return articleView
    if (id.startsWith('node--page--')) return pageView
    if (id.startsWith('paragraph--text--')) return sectionView
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  const fake = drupal({
    'GET /jsonapi': index('', ['taxonomy_term--topics', 'node--article', 'node--page', 'paragraph--text']),
    [`GET /jsonapi/taxonomy_term/topics/${TERM}`]: individual(term),
    [`GET /jsonapi/node/article/${ARTICLE}`]: individual(article),
    [`GET /jsonapi/node/article/${SECOND}`]: individual({ ...article, id: SECOND, links: { self: { href: `${BASE_URL}/jsonapi/node/article/${SECOND}` } } }),
    [`GET /jsonapi/node/article/${NESTED}`]: individual({ ...article, id: NESTED, links: { self: { href: `${BASE_URL}/jsonapi/node/article/${NESTED}` } } }),
    [`GET /jsonapi/node/page/${PAGE}`]: individual(page, sections),
  })
  vi.stubGlobal('fetch', fake.fetch)
})

afterEach(() => {
  vi.restoreAllMocks()
})

const notes = () => ((useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel.snapshot().modules)
  .filter((m) => m.component === 'DruxtEntity').flatMap((m) => m.notes)

describe('a bundle with no stored display', () => {
  it('renders its name and description through the synthesized display, and notes it in development', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'taxonomy_term--topics', uuid: TERM, mode: 'full' })]),
    }))
    await settle(() => expect(wrapper.find('.druxt-field__item--text').exists()).toBe(true))
    expect(wrapper.find('h1').text()).toBe('Baking')
    expect(wrapper.find('.druxt-field__item--text').text()).toBe('Bread and cakes.')
    await settle(() => expect(notes().map((note) => note.kind)).toContain('display-synthesized'))
  })
})

describe('heading ids', () => {
  // The route's entity: its headings get plain ids.
  beforeEach(() => {
    useDruxtRouterStore().route = { props: { type: 'node--article', uuid: ARTICLE } }
  })
  afterEach(() => {
    useDruxtRouterStore().route = {}
  })
  const ids = (wrapper: { findAll: (selector: string) => Array<{ attributes: (name: string) => string | undefined }> }) => wrapper.findAll('h2, h3').map((heading) => heading.attributes('id'))
  const Article = defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--article', uuid: ARTICLE })]) })
  const entity = { type: 'node--article', id: ARTICLE }
  const EXPECTED = [
    { id: 'method', text: 'Method', level: 2, field: 'body', entity },
    { id: 'method-1', text: 'Method', level: 3, field: 'body', entity },
    { id: 'tips', text: 'Tips', level: 2, field: 'field_tips', entity },
    { id: 'method-2', text: 'Method', level: 2, field: 'field_tips', entity },
  ]

  it('gives each heading in the rendered text an id, unique across the fields, and keeps an existing one', async () => {
    const wrapper = await mountSuspended(Article)
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(wrapper.findAll('h2, h3').map((heading) => [heading.element.tagName, heading.attributes('id'), heading.text()])).toEqual([
      ['H2', 'method', 'Method'], ['H3', 'method-1', 'Method'], ['H2', 'tips', 'Tips'], ['H2', 'method-2', 'Method'],
    ])
  })

  it('lists the headings for the wrapper and useDruxtEntity(), in document order', async () => {
    const seen: unknown[] = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props, { slots }) {
        const { headings } = useDruxtEntity(props)
        return () => {
          seen.push([props.headings, headings.value])
          return h('article', slots.default?.())
        }
      },
    })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodeArticleDefaultView: Wrapper } }) as Component
    await mountSuspended(defineComponent({ setup: () => () => h(Entity, { type: 'node--article', uuid: ARTICLE }) }))
    await settle(() => expect(seen.at(-1)).toEqual([EXPECTED, EXPECTED]))
  })

  it('renders the same ids on the server and in the browser', async () => {
    const first = await mountSuspended(Article)
    await settle(() => expect(first.findAll('.druxt-field__item--text')).toHaveLength(2))
    const data = { ...useNuxtApp().payload.data }
    first.unmount()
    const render = async () => {
      const nuxtApp = useNuxtApp()
      Object.assign(nuxtApp.payload.data, data)
      const app = createSSRApp(Article)
      Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
      Object.assign(app._context.components, nuxtApp.vueApp._context.components)
      app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
      ;(app as unknown as { $nuxt: unknown }).$nuxt = nuxtApp
      nuxtApp.isHydrating = true
      try {
        return await renderToString(app)
      } finally {
        nuxtApp.isHydrating = false
      }
    }
    const browser = await render()
    // The stores refilled from a copy, as the payload carries them, and no request allowed.
    const stored = JSON.parse(JSON.stringify({ druxt: useDruxtStore().$state, druxtSchema: useDruxtSchemaStore().$state }))
    useDruxtStore().clearCache()
    useDruxtStore().$patch(stored.druxt)
    useDruxtSchemaStore().$patch(stored.druxtSchema)
    const refused = vi.fn(async () => { throw new Error('A hydrating render made a request.') })
    vi.stubGlobal('fetch', refused)
    const server = await render()
    expect(refused).not.toHaveBeenCalled()
    expect(browser).toBe(server)
    expect(server).toContain('<h2 id="method">Method</h2><p>Knead.</p><h3 id="method-1">Method</h3>')
    expect(server).toContain('<h2 id="tips">Tips</h2><h2 id="method-2">Method</h2>')
  })

  it('adds no ids with druxt.entity.headingIds off', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--article', uuid: ARTICLE, settings: { headingIds: false } })]) }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(wrapper.findAll('h2, h3').map((heading) => heading.attributes('id'))).toEqual([undefined, undefined, 'tips', undefined])
  })

  it('gives another entity\'s headings ids only when asked, each with a stable prefix, so none repeats', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h(DruxtEntityComponent as Component, { type: 'node--article', uuid: ARTICLE }),
        h(DruxtEntityComponent as Component, { type: 'node--article', uuid: SECOND, headingIds: true }),
      ]),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(4))
    const all = ids(wrapper)
    expect(all).toEqual(['method', 'method-1', 'tips', 'method-2', 'e1e1e1e1-method', 'e1e1e1e1-method-1', 'tips', 'e1e1e1e1-method-2'].map((id) => id))
    // An id of the entity's own, such as Drupal wrote it, stays as it is.
    expect(all.filter((id) => id !== 'tips')).toEqual([...new Set(all.filter((id) => id !== 'tips'))])
  })

  it('knows the route\'s entity given through v-model with no uuid prop, by the model\'s id', async () => {
    const model = { type: 'node--article', id: ARTICLE, attributes: article.attributes, relationships: {} }
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--article', modelValue: model })]) }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(ids(wrapper)).toEqual(['method', 'method-1', 'tips', 'method-2'])
  })

  it('roots a subtree of its own for an entity asked for heading ids inside an entity that adds none', async () => {
    useDruxtRouterStore().route = {}
    // An entity off the route, with no headingIds, that renders another entity which asks for them in its slot.
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--article', uuid: ARTICLE }, {
        default: () => h(DruxtEntityComponent as Component, { type: 'node--article', uuid: SECOND, headingIds: true }),
      })]),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(ids(wrapper)).toEqual(['e1e1e1e1-method', 'e1e1e1e1-method-1', 'tips', 'e1e1e1e1-method-2'])
  })

  it('roots a subtree of its own for the route\'s entity inside an entity that adds none', async () => {
    // The route's entity is one this file renders nowhere else, so its heading plan can only come from this render.
    useDruxtRouterStore().route = { props: { type: 'node--article', uuid: NESTED } }
    // An entity off the route, with no headingIds, that renders the route's entity in its slot.
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--article', uuid: SECOND }, {
        default: () => h(DruxtEntityComponent as Component, { type: 'node--article', uuid: NESTED }),
      })]),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(ids(wrapper)).toEqual(['method', 'method-1', 'tips', 'method-2'])
  })

  it('adds no ids to a list of entities off the route by default', async () => {
    useDruxtRouterStore().route = {}
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [ARTICLE, SECOND].map((uuid) => h(DruxtEntityComponent as Component, { type: 'node--article', uuid, key: uuid }))),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(4))
    expect(ids(wrapper)).toEqual([undefined, undefined, 'tips', undefined, undefined, undefined, 'tips', undefined])
  })

  it('knows the route\'s entity by its type and uuid, rendered by a site\'s own router wrapper from the route\'s props', async () => {
    // A DruxtRouter given a path other than the Vue route's leaves the active route unset, and caches the route by path.
    const route = { component: 'druxt-entity', props: { type: 'node--article', uuid: ARTICLE } }
    useDruxtRouterStore().route = {}
    useDruxtRouterStore().routes = { [useRoute().fullPath]: route }
    // The site's DruxtRouterEntity: DruxtEntity bound to the route's props, as druxtjs.org renders it.
    const SiteRouterEntity = defineComponent({ setup: () => () => h(DruxtEntityComponent as Component, { ...route.props, mode: 'full' }) })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(SiteRouterEntity)]) }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(ids(wrapper)).toEqual(['method', 'method-1', 'tips', 'method-2'])
    useDruxtRouterStore().routes = {}
  })

  // The router store keys a route by its path without a trailing slash, so `/about/` is cached as `/about`.
  it('knows the route\'s entity cached for a Vue route with a trailing slash', async () => {
    matchAnyPath()
    const route = { component: 'druxt-entity', props: { type: 'node--article', uuid: ARTICLE } }
    useDruxtRouterStore().route = {}
    useDruxtRouterStore().routes = { '/about': route }
    const SiteRouterEntity = defineComponent({ setup: () => () => h(DruxtEntityComponent as Component, { ...route.props, mode: 'full' }) })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(SiteRouterEntity)]) }), { route: '/about/' })
    expect(useRoute().fullPath).toBe('/about/')
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(2))
    expect(ids(wrapper)).toEqual(['method', 'method-1', 'tips', 'method-2'])
    useDruxtRouterStore().routes = {}
  })
})

describe('heading ids across the route entity\'s subtree', () => {
  afterEach(() => {
    useDruxtRouterStore().route = {}
  })
  const ids = (wrapper: { findAll: (selector: string) => Array<{ attributes: (name: string) => string | undefined }> }) => wrapper.findAll('h2, h3').map((heading) => heading.attributes('id'))
  const Page = defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE })]) })
  const TREE = [
    { id: 'intro', text: 'Intro', level: 2, field: 'body', entity: { type: 'node--page', id: PAGE } },
    { id: 'method', text: 'Method', level: 2, field: 'field_text', entity: { type: 'paragraph--text', id: SECTION } },
    { id: 'tips', text: 'Tips', level: 3, field: 'field_text', entity: { type: 'paragraph--text', id: SECTION } },
    { id: 'method-1', text: 'Method', level: 2, field: 'field_text', entity: { type: 'paragraph--text', id: SECOND_SECTION } },
    { id: 'intro-1', text: 'Intro', level: 2, field: 'field_text', entity: { type: 'paragraph--text', id: SECOND_SECTION } },
  ]

  it('gives the paragraphs rendered inside the route\'s page plain ids from one counter, and lists them all on the page', async () => {
    useDruxtRouterStore().route = { props: { type: 'node--page', uuid: PAGE } }
    const seen: unknown[] = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props, { slots }) {
        const { headings } = useDruxtEntity(props)
        return () => {
          seen.push(headings.value)
          return h('article', slots.default?.())
        }
      },
    })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePageDefaultView: Wrapper } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { type: 'node--page', uuid: PAGE })]) }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(3))
    expect(ids(wrapper)).toEqual(['intro', 'method', 'tips', 'method-1', 'intro-1'])
    await settle(() => expect(seen.at(-1)).toEqual(TREE))
  })

  /** The route's page with a wrapper that records its headings, and the ids it renders. */
  const mountRoutePage = async () => {
    useDruxtRouterStore().route = { props: { type: 'node--page', uuid: PAGE } }
    const seen: Array<Array<{ id: string, text: string }>> = []
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props, { slots }) {
        const { headings } = useDruxtEntity(props)
        return () => {
          seen.push(headings.value as never)
          return h('article', slots.default?.())
        }
      },
    })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePageDefaultView: Wrapper } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { type: 'node--page', uuid: PAGE })]) }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(3))
    return { wrapper, listed: () => seen.at(-1)!.map((heading) => heading.id) }
  }

  // An editor puts another paragraph in place of one. It may be in the store already, or be read as it renders.
  it.each([['is in the store', true], ['is read afterwards', false]])('lists the headings of a paragraph that takes another\'s place, when it %s', async (_when, stored) => {
    const THIRD = 'f2f2f2f2-0000-4000-8000-000000000008'
    const third = section(THIRD, '<h2>Storage</h2><h2>Method</h2>')
    const base = globalThis.fetch
    const answer = drupal({ 'GET /jsonapi': index('', ['node--page', 'paragraph--text']), [`GET /jsonapi/paragraph/text/${THIRD}`]: individual(third) }).fetch
    vi.stubGlobal('fetch', ((input: string, init?: RequestInit) => (String(input).includes(THIRD) ? answer : base)(input as never, init as never)) as typeof fetch)
    const { wrapper, listed } = await mountRoutePage()
    expect(listed()).toEqual(['intro', 'method', 'tips', 'method-1', 'intro-1'])
    const store = useDruxtStore()
    const bare = ({ links: _links, ...resource }: FakeResource) => resource
    if (stored) store.addResource({ resource: { data: bare(third) as never } })
    store.addResource({ resource: { data: { ...bare(page), relationships: { field_sections: { data: [{ type: 'paragraph--text', id: THIRD }, { type: 'paragraph--text', id: SECOND_SECTION }] } } } as never } })
    await settle(() => expect(listed()).toEqual(['intro', 'storage', 'method', 'method-1', 'intro-1']))
    await settle(() => expect(ids(wrapper)).toEqual(['intro', 'storage', 'method', 'method-1', 'intro-1']))
  })

  // The page arrives with its paragraphs, and with the paragraphs inside those.
  it('lists the headings of a paragraph that a nested paragraph now refers to', async () => {
    const INNER = 'f2f2f2f2-0000-4000-8000-000000000009'
    const OTHER = 'f2f2f2f2-0000-4000-8000-00000000000a'
    const bare = ({ links: _links, ...resource }: FakeResource) => resource
    const inner = section(INNER, '<h2>Inner</h2>')
    const other = section(OTHER, '<h2>Other</h2>')
    const refers = (id: string): FakeResource => ({ ...sections[0]!, relationships: { field_sections: { data: [{ type: 'paragraph--text', id }] } } })
    vi.mocked(useNuxtApp().$druxtSchema.import).mockImplementation(async (id: string) => (id.startsWith('node--page--') ? pageView : { ...sectionView, fields: [...sectionView.fields, pageView.fields[1]] } as Schema))
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--page', 'paragraph--text']),
      [`GET /jsonapi/node/page/${PAGE}`]: individual({ ...page, relationships: { field_sections: { data: [{ type: 'paragraph--text', id: SECTION }] } } }, [refers(INNER), inner]),
    }).fetch)
    const { listed } = await mountRoutePage()
    expect(listed()).toEqual(['intro', 'method', 'tips', 'inner'])
    const store = useDruxtStore()
    store.addResource({ resource: { data: bare(other) as never } })
    store.addResource({ resource: { data: bare(refers(OTHER)) as never } })
    await settle(() => expect(listed()).toEqual(['intro', 'method', 'tips', 'other']))
  })

  // The server's list and ids come from the plan it made as the page loaded, so the browser keeps to the same one.
  it('leaves a paragraph the page\'s request did not bring out of the list, and gives it ids the subtree has not used', async () => {
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--page', 'paragraph--text']),
      [`GET /jsonapi/node/page/${PAGE}`]: individual(page, [sections[0]!]),
      [`GET /jsonapi/paragraph/text/${SECOND_SECTION}`]: individual(sections[1]!),
    }).fetch)
    const { wrapper, listed } = await mountRoutePage()
    await settle()
    expect(listed()).toEqual(['intro', 'method', 'tips'])
    expect(ids(wrapper)).toEqual(['intro', 'method', 'tips', 'method-1', 'intro-1'])
  })

  // The page's own answer names one paragraph inside its section, and the store's newer section another.
  it('lists the headings a given page renders when the store has a newer copy of its paragraph', async () => {
    const INNER = 'f2f2f2f2-0000-4000-8000-00000000000b'
    const OTHER = 'f2f2f2f2-0000-4000-8000-00000000000c'
    const bare = ({ links: _links, ...resource }: FakeResource) => resource
    const refers = (id: string) => bare({ ...sections[0]!, relationships: { field_sections: { data: [{ type: 'paragraph--text', id }] } } })
    vi.mocked(useNuxtApp().$druxtSchema.import).mockImplementation(async (id: string) => (id.startsWith('node--page--') ? pageView : { ...sectionView, fields: [...sectionView.fields, pageView.fields[1]] } as Schema))
    const inner = bare(section(INNER, '<h2>Inner</h2>'))
    const other = bare(section(OTHER, '<h2>Other</h2>'))
    const store = useDruxtStore()
    for (const resource of [refers(OTHER), inner, other]) store.addResource({ resource: { data: resource as never } })
    useDruxtRouterStore().route = { props: { type: 'node--page', uuid: PAGE } }
    let listed: string[] = []
    let related: unknown
    const Wrapper = defineComponent({
      props: druxtEntityProps,
      setup(props, { slots }) {
        const context = useDruxtEntity(props)
        return () => {
          listed = context.headings.value.map((heading) => heading.id)
          related = context.related('field_sections')[0]?.relationships
          return h('article', slots.default?.())
        }
      },
    })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePageDefaultView: Wrapper } }) as Component
    const modelValue = { ...bare(page), relationships: { field_sections: { data: [{ type: 'paragraph--text', id: SECTION }] } }, included: [refers(INNER), inner] }
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { type: 'node--page', uuid: PAGE, modelValue })]) }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(3))
    expect(related).toEqual(refers(INNER).relationships)
    expect(ids(wrapper)).toEqual(['intro', 'method', 'tips', 'other'])
    expect(listed).toEqual(['intro', 'method', 'tips', 'other'])
  })

  // A prerendered page's payload has no store. Each state has its own copy of what it renders instead.
  it('lists the paragraphs\' headings on a prerendered page, whose payload has no store', async () => {
    const first = await mountRoutePage()
    first.wrapper.unmount()
    const schemas = { ...useDruxtSchemaStore().schemas[''] } as Record<string, Schema>
    type State = { entity: { type: string, id: string }, display: { id: string }, headings: { entries: Array<{ schema: string }> } | null }
    const data = Object.fromEntries(Object.entries(useNuxtApp().payload.data).flatMap(([key, value]) => {
      const state = (value as { state?: State } | undefined)?.state
      if (!state?.entity?.id) return []
      const included = state.entity.id === PAGE ? sections.map(({ links: _links, ...item }) => item) : []
      const resource = useDruxtStore().peekResource({ type: state.entity.type, id: state.entity.id })!
      return [[key, { ...value as object, state: {
        ...state,
        entity: { ...state.entity, copy: { ...resource, included } },
        display: { ...state.display, copy: schemas[state.display.id] },
        headings: state.headings && { ...state.headings, displays: headingDisplays(state.headings.entries as never, (id) => schemas[id]) },
      } }]]
    }))
    expect(Object.keys(data)).toHaveLength(3)
    clearNuxtData()
    useDruxtStore().clearCache()
    useDruxtSchemaStore().flushSchemas()
    Object.assign(useNuxtApp().static.data, data)
    onTestFinished(() => {
      for (const key of Object.keys(data)) delete useNuxtApp().static.data[key]
    })
    const { wrapper, listed } = await mountRoutePage()
    expect(listed()).toEqual(['intro', 'method', 'tips', 'method-1', 'intro-1'])
    expect(ids(wrapper)).toEqual(['intro', 'method', 'tips', 'method-1', 'intro-1'])
  })

  it('renders the same ids on the server and in the browser, from the order the payload keeps', async () => {
    useDruxtRouterStore().route = { props: { type: 'node--page', uuid: PAGE } }
    const first = await mountSuspended(Page)
    await settle(() => expect(first.findAll('.druxt-field__item--text')).toHaveLength(3))
    const data = { ...useNuxtApp().payload.data }
    const entry = Object.values(data).find((value) => !!(value as { state?: { headings?: unknown } })?.state?.headings) as { state: { headings: { entries: unknown[] } } } | undefined
    expect(entry?.state.headings.entries).toHaveLength(3)
    first.unmount()
    const render = async () => {
      const nuxtApp = useNuxtApp()
      Object.assign(nuxtApp.payload.data, data)
      const app = createSSRApp(Page)
      Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
      Object.assign(app._context.components, nuxtApp.vueApp._context.components)
      app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
      ;(app as unknown as { $nuxt: unknown }).$nuxt = nuxtApp
      nuxtApp.isHydrating = true
      try {
        return await renderToString(app)
      } finally {
        nuxtApp.isHydrating = false
      }
    }
    const browser = await render()
    const stored = JSON.parse(JSON.stringify({ druxt: useDruxtStore().$state, druxtSchema: useDruxtSchemaStore().$state }))
    useDruxtStore().clearCache()
    useDruxtStore().$patch(stored.druxt)
    useDruxtSchemaStore().$patch(stored.druxtSchema)
    const refused = vi.fn(async () => { throw new Error('A hydrating render made a request.') })
    vi.stubGlobal('fetch', refused)
    const server = await render()
    expect(refused).not.toHaveBeenCalled()
    expect(browser).toBe(server)
    expect(server).toContain('<h2 id="intro">Intro</h2>')
    expect(server).toContain('<h2 id="method-1">Method</h2><h2 id="intro-1">Intro</h2>')
  })

  it('gives the paragraphs of a page off the route its prefix with headingIds, and none without', async () => {
    const asked = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE, headingIds: true })]) }))
    await settle(() => expect(asked.findAll('.druxt-field__item--text')).toHaveLength(3))
    expect(ids(asked)).toEqual(['f2f2f2f2-intro', 'f2f2f2f2-method', 'tips', 'f2f2f2f2-method-1', 'f2f2f2f2-intro-1'])
    asked.unmount()
    clearNuxtData()
    const plain = await mountSuspended(Page)
    await settle(() => expect(plain.findAll('.druxt-field__item--text')).toHaveLength(3))
    expect(ids(plain)).toEqual([undefined, undefined, 'tips', undefined, undefined])
  })
})
