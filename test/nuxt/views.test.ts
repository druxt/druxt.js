import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { clearNuxtData, useNuxtApp, useRouter, useRuntimeConfig, useState } from '#imports'
import type { Pinia } from 'pinia'
import type { Component } from 'vue'
import { missingWrappers } from '@druxt/core/devel'
import { useDruxtStore } from '@druxt/core/store'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import { renderTemplate, validateTemplateRequest } from '../../packages/core/src/runtime/utils/template'
import { druxtViewProps } from '../../packages/views/src/runtime/props'
import DruxtViewComponent from '../../packages/views/src/runtime/components/DruxtView'
import { drupal, index, json, requested, viewConfig, viewResults } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { nest, settle } from './helpers'

enableAutoUnmount(afterEach)

// DruxtView one level deeper, so it keeps its own name and a stable useId():
// mountSuspended renames the component it is handed directly.
const view = (components: Record<string, Component> = {}) =>
  nest(defineComponent({ ...DruxtViewComponent, components }) as Component)

let calls: Call[]

/**
 * A Drupal answering the view config collection and the jsonapi_views
 * results. Both are function routes keyed without a query, so they answer
 * whatever query the module builds and the assertions can read the query back
 * off the calls.
 */
const site = () => {
  // The display exposes the sorts the tests pass. A sort it does not expose is never sent.
  const config = viewConfig()
  Object.assign(config.data.attributes.display.default.display_options, {
    sorts: { created: { id: 'created', exposed: true }, changed: { id: 'changed', exposed: true } },
  })
  const fake = drupal({
    'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
    'GET /jsonapi/view/view': () => json({ data: [config.data] }),
    'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    // One article read alone, for a field the view's rows do not carry.
    'GET /jsonapi/node/article/a0a0a0a0-0000-4000-8000-000000000001': () => json({
      data: { type: 'node--article', id: 'a0a0a0a0-0000-4000-8000-000000000001', attributes: { body: 'The body' } },
    }),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

/** The results requests, decoded, so a bracketed query reads as it was written. */
const resultRequests = () =>
  requested(calls)
    .map((r) => decodeURIComponent(r))
    .filter((r) => r.includes('/jsonapi/views/'))

/** The rows' titles, in a list, for a test that reads them on the page. */
const Rows = defineComponent({
  props: druxtViewProps,
  setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as unknown as Array<{ attributes: { title: string } }>).map((row) => h('li', row.attributes.title))),
})
const titles = (wrapper: { findAll: (selector: string) => Array<{ text: () => string }> }) => wrapper.findAll('.rows li').map((row) => row.text())

/**
 * Replays what a server render sent, as the browser hydrates it.
 *
 * @param View - The view's component.
 * @param first - The mounted view that stands for the server's render. It is unmounted.
 * @param options - The options the view mounts with in the browser.
 * @param between - What happens between the server's render and the view's own setup.
 * @returns The hydrated view.
 */
const hydrate = async (View: Component, first: Awaited<ReturnType<typeof mountSuspended>>, options: Record<string, unknown>, between = async () => {}) => {
  const nuxtApp = useNuxtApp()
  const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
  const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
  first.unmount()
  await settle()
  clearNuxtData()
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
  Object.assign(nuxtApp.payload.data, data)
  useDruxtViewsStore().$patch(pinia.druxtViews as never)
  useDruxtStore().$patch(pinia.druxt as never)
  await between()
  nuxtApp.isHydrating = true
  try {
    const wrapper = await mountSuspended(View, options)
    await settle()
    return wrapper
  } finally {
    nuxtApp.isHydrating = false
  }
}

beforeEach(() => {
  site()
  // @nuxt/test-utils keeps one app, and so one of each store, for the whole
  // file. Without emptying them a later test reads an earlier test's results
  // and sees no request at all, which looks like the caching it is meant to
  // be proving rather than the test fouling itself.
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
})

describe('DruxtView', () => {
  it('reads the view config and its results', async () => {
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle()

    const paths = requested(calls)
    expect(paths.filter((p) => p.includes('/jsonapi/view/view'))).toHaveLength(1)
    expect(resultRequests()).toHaveLength(1)
  })

  // The three named models are the part of the contract that cannot be read
  // off the source: useModel() behaves differently when a parent binds the
  // matching update listener, and only one of those two paths is the common
  // one for a view dropped on a page with no state of its own.
  describe('the named models unbound', () => {
    it.each([
      ['filters', { title: 'first' }, { title: 'second' }, 'views-filter[title]=second'],
      ['sort', 'created', 'changed', 'views-sort[sort_by]=changed'],
      ['page', 1, 3, 'page=3'],
    ] as const)('reads again when %s changes with no listener bound', async (name, before, after, expected) => {
      const wrapper = await mountSuspended(view(), {
        props: { viewId: 'frontpage', displayId: 'page_1', [name]: before },
      })
      await settle()
      expect(resultRequests()).toHaveLength(1)

      await wrapper.setProps({ [name]: after })
      await settle(() => expect(resultRequests()).toHaveLength(2))

      expect(resultRequests()[1]).toContain(expected)
    })

    it('warns about none of them', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        await mountSuspended(view(), {
          props: { viewId: 'frontpage', displayId: 'page_1', filters: { title: 'a' }, sort: 'created', page: 1 },
        })
        await settle()
        const said = warn.mock.calls.map((c) => c.map(String).join(' ')).join('\n')
        expect(said).not.toMatch(/update:(filters|sort|page)/)
        expect(said).not.toMatch(/extraneous/i)
      }
      finally {
        warn.mockRestore()
      }
    })
  })

  // Bound means a parent has supplied the matching update listener, which is
  // what useModel() keys its behaviour off. Passed directly rather than
  // through a parent component: a module nested under a plain parent is never
  // awaited here, so it would not fetch at all and the test would prove
  // nothing about the model.
  describe('the named models bound', () => {
    it.each([
      ['filters', { title: 'first' }, { title: 'second' }, 'views-filter[title]=second'],
      ['sort', 'created', 'changed', 'views-sort[sort_by]=changed'],
      ['page', 1, 3, 'page=3'],
    ] as const)('reads again when %s changes with a listener bound', async (name, before, after, expected) => {
      const seen: unknown[] = []
      const wrapper = await mountSuspended(view(), {
        props: {
          viewId: 'frontpage',
          displayId: 'page_1',
          [name]: before,
          [`onUpdate:${name}`]: (value: unknown) => seen.push(value),
        },
      })
      await settle()
      expect(resultRequests()).toHaveLength(1)

      await wrapper.setProps({ [name]: after })
      await settle(() => expect(resultRequests()).toHaveLength(2))

      expect(resultRequests()[1]).toContain(expected)
    })
  })

  // 0.25.0: a view the server rendered hydrates from what the page carries, with no request and no change on screen.
  it('renders from a replayed server render after hydration, with nothing held and every request refused', async () => {
    // A site wrapper that renders the rows itself, so the page shows what the view holds.
    const Rows = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as unknown as Array<{ attributes: { title: string } }>).map((row) => h('li', row.attributes.title))),
    })
    const View = view({ DruxtViewFrontpagePage1: Rows })
    const props = { viewId: 'frontpage', displayId: 'page_1' }
    const first = await mountSuspended(View, { props })
    await settle(() => expect(first.findAll('.rows li').length).toBeGreaterThan(0))
    const titles = first.findAll('.rows li').map((row) => row.text())
    const html = first.html()
    const nuxtApp = useNuxtApp()
    // Copies, as the browser parses them from the page: none is an object this app produced.
    const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
    const state = JSON.parse(JSON.stringify(nuxtApp.payload.state)) as Record<string, unknown>
    const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
    first.unmount()
    // Nuxt drops an unmounted component's async data a tick later, and would take the entry seeded below with it.
    await settle()

    // The browser: empty stores and no async data, then what the payload carries, and no backend.
    clearNuxtData()
    useDruxtViewsStore().flushResults()
    useDruxtStore().clearCache()
    Object.assign(nuxtApp.payload.data, data)
    Object.assign(nuxtApp.payload.state, state)
    useDruxtViewsStore().$patch(pinia.druxtViews as never)
    useDruxtStore().$patch(pinia.druxt as never)
    const refused: string[] = []
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      refused.push(String(input instanceof Request ? input.url : input))
      return Promise.reject(new TypeError('fetch failed'))
    })
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(View, { props })
      await settle(() => expect(wrapper.findAll('.rows li').map((row) => row.text())).toEqual(titles))
      expect(wrapper.html()).toBe(html)
    } finally {
      nuxtApp.isHydrating = false
    }
    // Nor any read after it: a restore that missed would read again once the render is done.
    await settle()
    expect(refused).toEqual([])
  })

  // 1.x's docs pass `:arguments="[entity.attributes.drupal_internal__nid]"`, which is undefined while the entity loads.
  it('sends no argument for one that is undefined, where an empty argument would be a value', async () => {
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', arguments: [undefined] } })
    await settle()
    expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1'])
  })

  // A caller that knows the view's uuid, as a Views page route does, has the view read by it.
  it('reads the view\'s configuration by its uuid when it is given one', async () => {
    const uuid = viewConfig().data.id
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      [`GET /jsonapi/view/view/${uuid}`]: () => json({ data: viewConfig().data }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', uuid } })
    await settle(() => expect(resultRequests()).toHaveLength(1))
    expect(requested(calls).filter((request) => request.includes('/jsonapi/view/view'))).toEqual([`GET /jsonapi/view/view/${uuid}`])
  })

  it('reads again when the arguments change, with the new contextual filter', async () => {
    const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', arguments: ['pasta'] } })
    await settle()
    expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1?views-argument[0]=pasta'])

    await wrapper.setProps({ arguments: ['soup', 2026] })
    await settle(() => expect(resultRequests()).toHaveLength(2))
    expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-argument[0]=soup&views-argument[1]=2026')
  })

  it('reads once for two instances of the same view', async () => {
    // Two separate mounts rather than two in one parent: @nuxt/test-utils
    // keeps one app registry, and so one views store, for the whole file, so
    // the second mount is a second instance as far as the store is concerned.
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle()
    expect(resultRequests()).toHaveLength(1)

    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle()

    // The second instance finds the first one's results in the views store.
    expect(resultRequests()).toHaveLength(1)
  })

  // 0.26.0: a view that reads past the store replaces the results of every view that asks Drupal the same thing.
  it('shows the newer results another view of the same query stores when it reads past the store', async () => {
    let version = 1
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
      'GET /jsonapi/views/frontpage/page_1': () => json({ ...viewResults(1), data: [{ type: 'node--article', id: 'a0a0a0a0-0000-4000-8000-000000000009', attributes: { title: `Version ${version}` } }], included: [] }),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const Rows = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as unknown as Array<{ attributes: { title: string } }>).map((row) => h('li', row.attributes.title))),
    })
    const titles = (wrapper: { findAll: (selector: string) => Array<{ text: () => string }> }) => wrapper.findAll('.rows li').map((row) => row.text())
    const props = { viewId: 'frontpage', displayId: 'page_1' }
    const first = await mountSuspended(view({ DruxtViewFrontpagePage1: Rows }), { props })
    await settle(() => expect(titles(first)).toEqual(['Version 1']))

    // Drupal's content changes, and a second view of the same display reads past the store.
    version = 2
    const second = await mountSuspended(view({ DruxtViewFrontpagePage1: Rows }), { props: { ...props, settings: { query: { bypassCache: true } } } })
    await settle(() => expect(titles(second)).toEqual(['Version 2']))

    // The first view shows them too, with no request of its own.
    await settle(() => expect(titles(first)).toEqual(['Version 2']))
    expect(resultRequests()).toHaveLength(2)
  })

  // 1.x found a hydrated view's results in the store, so that view followed newer ones too.
  describe('a view that did not read its results itself', () => {
    const DruxtViewFrontpagePage1 = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as unknown as Array<{ attributes: { title: string } }>).map((row) => h('li', row.attributes.title))),
    })
    const titles = (wrapper: { findAll: (selector: string) => Array<{ text: () => string }> }) => wrapper.findAll('.rows li').map((row) => row.text())
    const props = { viewId: 'frontpage', displayId: 'page_1' }
    let version: number
    /** Drupal's content changes, and something reads the view past the store. */
    const newer = async () => {
      version = 2
      await useDruxtViewsStore().getResults({ ...props, query: {}, bypassCache: true })
    }
    beforeEach(() => {
      version = 1
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json({ data: [{ type: 'node--article', id: 'a0a0a0a0-0000-4000-8000-000000000009', attributes: { title: `Version ${version}` } }] }),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
    })

    it('shows newer results stored for its query after it hydrates', async () => {
      const View = view({ DruxtViewFrontpagePage1 })
      const first = await mountSuspended(View, { props })
      await settle(() => expect(titles(first)).toEqual(['Version 1']))
      const nuxtApp = useNuxtApp()
      const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
      const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
      first.unmount()
      await settle()

      clearNuxtData()
      useDruxtViewsStore().flushResults()
      useDruxtStore().clearCache()
      Object.assign(nuxtApp.payload.data, data)
      useDruxtViewsStore().$patch(pinia.druxtViews as never)
      useDruxtStore().$patch(pinia.druxt as never)
      nuxtApp.isHydrating = true
      let wrapper: Awaited<ReturnType<typeof mountSuspended>>
      try {
        wrapper = await mountSuspended(View, { props })
        await settle(() => expect(titles(wrapper)).toEqual(['Version 1']))
      } finally {
        nuxtApp.isHydrating = false
      }
      await settle()
      expect(resultRequests()).toHaveLength(1)

      await newer()
      await settle(() => expect(titles(wrapper)).toEqual(['Version 2']))
      expect(resultRequests()).toHaveLength(2)
    })

    it('shows them in both of two views that share one read', async () => {
      const View = view({ DruxtViewFrontpagePage1 })
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => [h('div', h(View, props)), h('div', h(View, props))] }))
      await settle(() => expect(titles(wrapper)).toEqual(['Version 1', 'Version 1']))
      await newer()
      await settle(() => expect(titles(wrapper)).toEqual(['Version 2', 'Version 2']))
    })
  })

  // DruxtEntity and DruxtField read a row from the core store, so it has the rows the view shows.
  describe('the core store, when a view takes newer results than its own', () => {
    const props = { viewId: 'frontpage', displayId: 'page_1' }
    const id = 'a0a0a0a0-0000-4000-8000-000000000009'
    let version: number
    const seeded = () => useDruxtStore().peekResource({ type: 'node--article', id })?.attributes?.title
    /** Drupal's content changes, and something reads the view past the store. */
    const newer = async () => {
      version = 2
      await useDruxtViewsStore().getResults({ ...props, query: {}, bypassCache: true })
    }
    beforeEach(() => {
      version = 1
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json({ data: [{ type: 'node--article', id, attributes: { title: `Version ${version}` }, links: { self: { href: `https://drupal.test/jsonapi/node/article/${id}` } } }] }),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
    })

    it('has the newer row once the view on the page follows them', async () => {
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1: Rows }), { props })
      await settle(() => expect(titles(wrapper)).toEqual(['Version 1']))
      expect(seeded()).toBe('Version 1')
      await newer()
      await settle(() => expect(titles(wrapper)).toEqual(['Version 2']))
      expect(seeded()).toBe('Version 2')
    })

    it('has the newer row once a hydrating view takes them', async () => {
      const View = view({ DruxtViewFrontpagePage1: Rows })
      const first = await mountSuspended(View, { props })
      await settle(() => expect(titles(first)).toEqual(['Version 1']))
      const wrapper = await hydrate(View, first, { props }, newer)
      expect(titles(wrapper)).toEqual(['Version 2'])
      expect(seeded()).toBe('Version 2')
    })
  })

  // 1.x sent the `route` setting with the server's render, and the browser read it from there.
  it('leaves the URL alone after it hydrates, when its wrapper sets route off', async () => {
    const router = useRouter()
    if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
    const Wrapper = defineComponent({
      props: druxtViewProps,
      druxt: { route: false },
      setup: (props, { slots }) => () => h('section', [slots.filters?.(), slots.pager?.(), h('ol', { class: 'rows' }, props.resources.map((row) => h('li', String(row.attributes?.title))))]),
    })
    const View = view({ DruxtViewFrontpagePage1: Wrapper })
    const options = { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing' }
    const first = await mountSuspended(View, options)
    await settle(() => expect(titles(first)).toEqual(['First', 'Second']))

    const wrapper = await hydrate(View, first, options)
    expect(titles(wrapper)).toEqual(['First', 'Second'])
    expect(resultRequests()).toHaveLength(1)
    await wrapper.find('form.druxt-view-filters input[name="title"]').setValue('soup')
    await wrapper.find('form.druxt-view-filters').trigger('submit')
    await settle(() => expect(resultRequests()).toHaveLength(2))
    await settle()
    expect(router.currentRoute.value.query).toEqual({})
  })

  // 1.x read such a view again as a static page mounted, "allowing for cache-bypass". Any other view had its results in
  // the page.
  describe('on a page a static build generated', () => {
    const id = 'a0a0a0a0-0000-4000-8000-000000000009'
    let version: number
    let down: boolean
    const druxt = () => useRuntimeConfig().public.druxt as { staticBuild?: boolean, staticHybrid?: boolean }
    beforeEach(() => {
      version = 1
      down = false
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => (down ? json({}, 500) : json({ data: [{ type: 'node--article', id, attributes: { title: `Version ${version}` } }] })),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
    })
    afterEach(() => { Object.assign(druxt(), { staticBuild: false, staticHybrid: false }) })

    /** Generates a page with the view, changes Drupal's content, and opens the page in a browser. */
    const visit = async (hybrid: boolean, settings: Record<string, unknown>, before = () => {}) => {
      Object.assign(druxt(), { staticBuild: true, staticHybrid: hybrid })
      const View = view({ DruxtViewFrontpagePage1: Rows })
      const options = { props: { viewId: 'frontpage', displayId: 'page_1', settings } }
      const first = await mountSuspended(View, options)
      await settle(() => expect(titles(first)).toEqual(['Version 1']))
      version = 2
      const built = resultRequests().length
      const wrapper = await hydrate(View, first, options)
      expect(titles(wrapper)).toEqual(['Version 1'])
      before()
      // Nuxt is ready once the page has hydrated.
      await useNuxtApp().callHook('app:suspense:resolve')
      await settle()
      return { titles: titles(wrapper), reads: resultRequests().length - built }
    }

    it.each([
      ['is set', { query: { bypassCache: true } }],
      ['is a function that answers true', { query: { bypassCache: () => true } }],
    ])('reads its results again on a hybrid site when query.bypassCache %s', async (_name, settings) => {
      expect(await visit(true, settings)).toEqual({ titles: ['Version 2'], reads: 1 })
    })

    it('keeps the rows of the page when that read fails', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await visit(true, { query: { bypassCache: true } }, () => { down = true })).toEqual({ titles: ['Version 1'], reads: 1 })
    })

    it.each([
      ['with no query.bypassCache', true, {}],
      ['on a site that is not hybrid, which has no Drupal at run time', false, { query: { bypassCache: true } }],
    ])('asks for no results %s', async (_name, hybrid, settings) => {
      expect(await visit(hybrid, settings)).toEqual({ titles: ['Version 1'], reads: 0 })
    })

    it('reads once for a view that opens in the browser', async () => {
      Object.assign(druxt(), { staticBuild: true, staticHybrid: true })
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1: Rows }), { props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { bypassCache: true } } } })
      await settle()
      expect(titles(wrapper)).toEqual(['Version 1'])
      expect(resultRequests()).toHaveLength(1)
    })
  })

  it('asks for a page in the place of its pager\'s ID', async () => {
    // The display's pager has the ID 1, as a second view on a Drupal page is given.
    const config = viewConfig()
    const options = config.data.attributes.display.default.display_options as { pager: { options: Record<string, unknown> } }
    options.pager.options.id = 1
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [config.data] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)

    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', page: 2 } })
    await settle(() => expect(resultRequests().length).toBeGreaterThan(0))
    expect(resultRequests().at(-1)).toContain('page=0,2')
  })

  // 0.26.0 (#1187): of two quick changes, the later one's rows stay, whichever answer arrives last.
  it('keeps the newer rows when the read before them answers later', async () => {
    let releaseSlow: () => void = () => {}
    const rows = (title: string) => ({ ...viewResults(), data: [{ type: 'node--article', id: `a0a0a0a0-0000-4000-8000-00000000000${title === 'Slow' ? 3 : 4}`, attributes: { title } }], meta: { count: 1 } })
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
      'GET /jsonapi/views/frontpage/page_1': (call) => {
        const url = decodeURIComponent(call.url)
        if (url.includes('views-filter[title]=slow')) return new Promise<Response>((resolve) => { releaseSlow = () => resolve(json(rows('Slow'))) })
        return json(url.includes('views-filter[title]=fast') ? rows('Fast') : viewResults())
      },
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const DruxtViewFrontpagePage1 = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as unknown as Array<{ attributes: { title: string } }>).map((row) => h('li', row.attributes.title))),
    })
    const titles = () => wrapper.findAll('.rows li').map((row) => row.text())
    const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1', filters: {} } })
    await settle(() => expect(titles()).toEqual(['First', 'Second']))

    await wrapper.setProps({ filters: { title: 'slow' } })
    await settle(() => expect(resultRequests().some((request) => request.includes('views-filter[title]=slow'))).toBe(true))
    await wrapper.setProps({ filters: { title: 'fast' } })
    await settle(() => expect(titles()).toEqual(['Fast']))

    // The first change's answer arrives after the second's.
    releaseSlow()
    await settle()
    expect(titles()).toEqual(['Fast'])
    const emitted = wrapper.findComponent({ name: 'DruxtView' }).emitted('update:modelValue') || []
    expect((emitted.at(-1)![0] as { resources: Array<{ attributes: { title: string } }> }).resources[0]!.attributes.title).toBe('Fast')
    // The older rows never reached the parent's model.
    expect(emitted.some(([value]) => (value as { resources?: Array<{ attributes: { title: string } }> })?.resources?.[0]?.attributes.title === 'Slow')).toBe(false)
  })

  // 1.x read the configuration of the view it had now, and dropped an answer for another language.
  it('keeps the newer view\'s configuration when the read before it answers later', async () => {
    let releaseFirst: () => void = () => {}
    let releaseRows: () => void = () => {}
    const config = (id: string) => {
      const { data } = viewConfig(id)
      return { ...data, attributes: { ...data.attributes, label: id } }
    }
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': (call) => call.url.includes('first')
        ? new Promise<Response>((resolve) => { releaseFirst = () => resolve(json({ data: [config('first')] })) })
        : json({ data: [config('second')] }),
      'GET /jsonapi/views/first/page_1': () => json(viewResults()),
      'GET /jsonapi/views/second/page_1': () => new Promise<Response>((resolve) => { releaseRows = () => resolve(json(viewResults())) }),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const DruxtViewPage1 = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('p', { class: 'label' }, `${(props.view as { label?: string } | undefined)?.label} ${props.resources.length}`),
    })
    const wrapper = await mountSuspended(view({ DruxtViewPage1 }), { props: { viewId: 'first', displayId: 'page_1' } })
    await settle(() => expect(requested(calls).some((request) => request.includes('view/view') && request.includes('first'))).toBe(true))
    await wrapper.setProps({ viewId: 'second' })
    await settle(() => expect(resultRequests()).toEqual(['GET /jsonapi/views/second/page_1']))

    // The first view's configuration arrives while the second one waits for its rows.
    releaseFirst()
    await settle()
    releaseRows()
    await settle(() => expect(wrapper.find('.label').text()).toBe('second 2'))
    await settle()
    expect(wrapper.find('.label').text()).toBe('second 2')
    expect(resultRequests()).toHaveLength(1)
  })

  describe('after a flush of its results', () => {
    it('reads again after the Druxt store\'s clearCache(), as a sign-out does, and keeps its rows meanwhile', async () => {
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle()
      expect(resultRequests()).toHaveLength(1)
      const before = wrapper.html()

      useDruxtStore().clearCache()
      // The rows stay on the page while the view reads.
      expect(wrapper.html()).toBe(before)
      await settle(() => expect(resultRequests()).toHaveLength(2))
      expect(wrapper.html()).toBe(before)
    })

    it('reads again after a flush of its own view, and not after a flush of another', async () => {
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle()

      useDruxtViewsStore().flushResults({ viewId: 'recipes' })
      await settle()
      expect(resultRequests()).toHaveLength(1)

      useDruxtViewsStore().flushResults({ viewId: 'frontpage' })
      await settle(() => expect(resultRequests()).toHaveLength(2))
    })

    // 1.x watched whether each view's own results were still stored, so no flush hid another.
    it.each([
      ['two views, one after the other', () => {
        useDruxtViewsStore().flushResults({ viewId: 'frontpage' })
        useDruxtViewsStore().flushResults({ viewId: 'other' })
      }],
      ['everything, then one view', () => {
        useDruxtStore().clearCache()
        useDruxtViewsStore().flushResults({ viewId: 'other' })
      }],
    ])('reads each view again, once, after a flush of %s in one tick', async (_, flush) => {
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
        'GET /jsonapi/views/other/page_1': () => json(viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await mountSuspended(view(), { props: { viewId: 'other', displayId: 'page_1' } })
      await settle(() => expect(resultRequests()).toHaveLength(2))

      flush()
      await settle()
      expect(resultRequests().slice(2).sort()).toEqual(['GET /jsonapi/views/frontpage/page_1', 'GET /jsonapi/views/other/page_1'])
    })

    // druxt-views 0.24.0 read a view once in each language it was switched to, with the URL's own query, and again for
    // the language a flush named.
    it('reads once for each language switched to, and again after a flush of the language it is in', async () => {
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /es/jsonapi': index('/es', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /es/jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
        'GET /es/jsonapi/views/frontpage/page_1': () => json(viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      const prefixed = () => resultRequests().map((r) => (r.includes(' /es/') ? 'es' : 'en'))
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'es', page: 1 } })
      await settle(() => expect(prefixed()).toEqual(['es']))
      expect(resultRequests()[0]).toContain('page=1')

      await wrapper.setProps({ langcode: 'en' })
      await settle(() => expect(prefixed()).toEqual(['es', 'en']))
      await wrapper.setProps({ langcode: 'es' })
      await settle()
      expect(prefixed()).toEqual(['es', 'en'])

      useDruxtViewsStore().flushResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'es' })
      await settle(() => expect(prefixed()).toEqual(['es', 'en', 'es']))
    })

    // 0.26.0 dropped the rows of a view Drupal refused its next reader (#1115). Rows that stayed would show what a
    // signed-in visitor could read to the visitor after them.
    it('drops its rows when Drupal refuses the read after a clear, and reads again at the next clear', async () => {
      let refused = false
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => (refused ? json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) : json(viewResults())),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      // A wrapper that shows the ids of the rows it is handed.
      const DruxtViewFrontpagePage1 = defineComponent({
        props: druxtViewProps,
        setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as Array<{ id: string }>).map((row) => h('li', row.id))),
      })
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(wrapper.findAll('.rows li')).toHaveLength(2))

      // The visitor signs out, and Drupal refuses the view to the next reader.
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      refused = true
      useDruxtStore().clearCache()
      await settle(() => expect(resultRequests()).toHaveLength(2))
      await settle(() => expect(wrapper.findAll('.rows li')).toHaveLength(0))

      // A visitor Drupal allows signs in.
      refused = false
      useDruxtStore().clearCache()
      await settle(() => expect(wrapper.findAll('.rows li')).toHaveLength(2))
    })

    // 1.x emptied its store on a clear, and a view whose next request failed had no results. Rows read before the clear
    // may be another reader's.
    it('drops its rows when the read after a clear of everything fails, and keeps them after a flush of its view', async () => {
      let down = false
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => (down ? json({ errors: [{ status: '500', title: 'Failed' }] }, 500) : json(viewResults())),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const DruxtViewFrontpagePage1 = defineComponent({
        props: druxtViewProps,
        setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as Array<{ id: string }>).map((row) => h('li', row.id))),
      })
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      const rows = () => wrapper.findAll('.rows li').length
      await settle(() => expect(rows()).toBe(2))

      down = true
      useDruxtViewsStore().flushResults({ viewId: 'frontpage' })
      await settle(() => expect(resultRequests()).toHaveLength(2))
      await settle()
      expect(rows()).toBe(2)

      // Another view's flush in the same tick does not hide the clear.
      useDruxtStore().clearCache()
      useDruxtViewsStore().flushResults({ viewId: 'other' })
      await settle(() => expect(rows()).toBe(0))

      // Rows read since the clear stay when a later read fails.
      down = false
      useDruxtStore().clearCache()
      await settle(() => expect(rows()).toBe(2))
      down = true
      useDruxtViewsStore().flushResults({ viewId: 'frontpage' })
      const before = resultRequests().length
      await settle(() => expect(resultRequests().length).toBeGreaterThan(before))
      await settle()
      expect(rows()).toBe(2)
    })

    // 1.x took any answer of Drupal's as the results, and one with no rows of its own rendered none.
    it('drops its rows when the read after a clear answers with no data', async () => {
      let empty = false
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(empty ? { meta: {} } : viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1: Rows }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(titles(wrapper)).toEqual(['First', 'Second']))

      empty = true
      useDruxtStore().clearCache()
      await settle(() => expect(resultRequests()).toHaveLength(2))
      await settle(() => expect(titles(wrapper)).toEqual([]))

      empty = false
      useDruxtStore().clearCache()
      await settle(() => expect(titles(wrapper)).toEqual(['First', 'Second']))
    })

    // A view the server rendered reads nothing as it hydrates. It still reads again when its results are flushed.
    it('reads again after a flush when it hydrated from a server render', async () => {
      const View = view()
      const props = { viewId: 'frontpage', displayId: 'page_1' }
      const first = await mountSuspended(View, { props })
      await settle(() => expect(resultRequests()).toHaveLength(1))
      const nuxtApp = useNuxtApp()
      const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
      const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
      first.unmount()
      await settle()

      clearNuxtData()
      useDruxtViewsStore().flushResults()
      useDruxtStore().clearCache()
      Object.assign(nuxtApp.payload.data, data)
      useDruxtViewsStore().$patch(pinia.druxtViews as never)
      useDruxtStore().$patch(pinia.druxt as never)
      nuxtApp.isHydrating = true
      try {
        await mountSuspended(View, { props })
        await settle()
      } finally {
        nuxtApp.isHydrating = false
      }
      await settle()
      expect(resultRequests()).toHaveLength(1)

      useDruxtViewsStore().flushResults({ viewId: 'frontpage' })
      await settle(() => expect(resultRequests()).toHaveLength(2))
    })

    describe('of one language', () => {
      /** A Drupal that serves the view under the `en` and `es` prefixes. */
      const twoLanguages = () => {
        const fake = drupal({
          ...Object.fromEntries(['en', 'es'].flatMap((prefix) => [
            [`GET /${prefix}/jsonapi`, index(`/${prefix}`, ['view--view', 'node--article', 'user--user'])],
            [`GET /${prefix}/jsonapi/view/view`, () => json({ data: [viewConfig().data] })],
            [`GET /${prefix}/jsonapi/views/frontpage/page_1`, () => json(viewResults())],
          ])),
        })
        calls = fake.calls
        vi.stubGlobal('fetch', fake.fetch)
      }

      it('reads again after a flush of its own language, and not after a flush of another', async () => {
        twoLanguages()
        await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'en' } })
        await settle(() => expect(resultRequests()).toHaveLength(1))

        useDruxtViewsStore().flushResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'es' })
        await settle()
        expect(resultRequests()).toHaveLength(1)

        useDruxtViewsStore().flushResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'en' })
        await settle(() => expect(resultRequests()).toHaveLength(2))
        expect(resultRequests().at(-1)).toBe('GET /en/jsonapi/views/frontpage/page_1')
      })

      it('reads again after a flush of its language for the whole view, with no display given', async () => {
        twoLanguages()
        await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'en' } })
        await settle(() => expect(resultRequests()).toHaveLength(1))

        useDruxtViewsStore().flushResults({ viewId: 'frontpage', prefix: 'es' })
        await settle()
        expect(resultRequests()).toHaveLength(1)

        useDruxtViewsStore().flushResults({ viewId: 'frontpage', prefix: 'en' })
        await settle(() => expect(resultRequests()).toHaveLength(2))
      })

      it('reads again under the language it is back in, after a switch to another and back', async () => {
        twoLanguages()
        const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'en' } })
        await settle(() => expect(resultRequests()).toHaveLength(1))
        await wrapper.setProps({ langcode: 'es' })
        await settle(() => expect(resultRequests().at(-1)).toBe('GET /es/jsonapi/views/frontpage/page_1'))
        await wrapper.setProps({ langcode: 'en' })
        await settle()
        const before = resultRequests().length

        useDruxtViewsStore().flushResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'en' })
        await settle(() => expect(resultRequests()).toHaveLength(before + 1))
        expect(resultRequests().at(-1)).toBe('GET /en/jsonapi/views/frontpage/page_1')
      })
    })

    // A flush while a read is out: its answer may be from before the flush, such as a signed-in copy.
    it('reads again for a flush while its results load, and once more for a second flush', async () => {
      const held: Array<() => void> = []
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => new Promise<Response>((resolve) => { held.push(() => resolve(json(viewResults()))) }),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      const DruxtViewFrontpagePage1 = defineComponent({
        props: druxtViewProps,
        setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as Array<{ id: string }>).map((row) => h('li', row.id))),
      })
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(held).toHaveLength(1))

      useDruxtStore().clearCache()
      await settle(() => expect(held).toHaveLength(2))
      // A second clear, while the read after the first is out.
      useDruxtStore().clearCache()
      await settle(() => expect(held).toHaveLength(3))

      for (const answer of held.splice(0)) answer()
      await settle(() => expect(wrapper.findAll('.rows li')).toHaveLength(2))
      await settle()
      expect(resultRequests()).toHaveLength(3)
    })

    it('reads nothing for results its parent gave it', async () => {
      const given = { resources: viewResults().data, count: 1 }
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', modelValue: given } })
      await settle()

      useDruxtStore().clearCache()
      await settle()
      expect(resultRequests()).toEqual([])
    })
  })

  // The README: a view given its results by `v-model` doesn't read anything. 1.x had no such model.
  describe('given its results by its parent', () => {
    const given = (title: string) => ({ resources: [{ type: 'node--article', id: 'a0a0a0a0-0000-4000-8000-000000000009', attributes: { title } }], count: 1 })
    const DruxtViewFrontpagePage1 = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as unknown as Array<{ attributes: { title: string } }>).map((row) => h('li', row.attributes.title))),
    })
    const mount = (props: Record<string, unknown>) => mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1', ...props } })
    const titles = (wrapper: { findAll: (selector: string) => Array<{ text: () => string }> }) => wrapper.findAll('.rows li').map((row) => row.text())

    it('renders them, and later ones, with no request and no write to the parent\'s model', async () => {
      const wrapper = await mount({ modelValue: given('Given') })
      await settle(() => expect(titles(wrapper)).toEqual(['Given']))
      await wrapper.setProps({ modelValue: given('Given later') })
      await settle(() => expect(titles(wrapper)).toEqual(['Given later']))
      await settle()
      expect(resultRequests()).toEqual([])
      expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:modelValue')).toBeUndefined()
    })

    it.each([
      ['a filter', { filters: { title: 'soup' } }, 'views-filter[title]=soup'],
      ['the sort', { sort: 'created' }, 'views-sort[sort_by]=created'],
      ['the page', { page: 1 }, 'page=1'],
      ['the arguments', { arguments: ['pasta'] }, 'views-argument[0]=pasta'],
    ])('reads its own results when %s changes, and reads again after a flush', async (_, change, query) => {
      const wrapper = await mount({ modelValue: given('Given') })
      await settle(() => expect(titles(wrapper)).toEqual(['Given']))
      await wrapper.setProps(change)
      await settle(() => expect(titles(wrapper)).toEqual(['First', 'Second']))
      expect(resultRequests()).toEqual([`GET /jsonapi/views/frontpage/page_1?${query}`])
      expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:modelValue')).toHaveLength(1)

      useDruxtViewsStore().flushResults({ viewId: 'frontpage' })
      await settle(() => expect(resultRequests()).toHaveLength(2))
    })

    it('reads its own results when the parent stops giving them', async () => {
      const wrapper = await mount({ modelValue: given('Given') })
      await settle(() => expect(titles(wrapper)).toEqual(['Given']))
      await wrapper.setProps({ modelValue: undefined })
      await settle(() => expect(titles(wrapper)).toEqual(['First', 'Second']))
      expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1'])
    })

    // A parent that binds `v-model` and renders the view again hands back the results the first one read.
    it('renders the results a parent kept from the view before it, and reads the next page from there', async () => {
      const kept = ref<unknown>()
      const shown = ref(true)
      const page = ref(0)
      const View = view({ DruxtViewFrontpagePage1 })
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => shown.value ? h(View, { 'viewId': 'frontpage', 'displayId': 'page_1', 'page': page.value, 'modelValue': kept.value, 'onUpdate:modelValue': (value: unknown) => { kept.value = value } }) : h('p'),
      }))
      await settle(() => expect(titles(wrapper)).toEqual(['First', 'Second']))
      shown.value = false
      await settle()
      useDruxtViewsStore().flushResults()
      shown.value = true
      await settle(() => expect(titles(wrapper)).toEqual(['First', 'Second']))
      expect(resultRequests()).toHaveLength(1)

      page.value = 1
      await settle(() => expect(resultRequests()).toHaveLength(2))
      expect(resultRequests().at(-1)).toContain('page=1')
    })
  })

  // 1.x rendered a view whose results request failed as a view with no results: its wrapper, with no rows.
  // 1.x rendered no rows for a view it could not read. Rows on screen are the listing's they were read for.
  describe('a change to another listing that cannot be read', () => {
    const next = 'GET /jsonapi/views/frontpage/page_1'
    /** Drupal with one listing of rows. Every other listing answers as the test says. */
    const other = (answer: () => Response, config: () => Response = () => json({ data: [viewConfig().data] })) => {
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /es/jsonapi': index('/es', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': (call) => call.url.includes('other') ? config() : json({ data: [viewConfig().data] }),
        'GET /es/jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        [next]: (call) => call.url.includes('views-argument') ? answer() : json(viewResults()),
        'GET /jsonapi/views/frontpage/page_2': answer,
        'GET /jsonapi/views/other/page_1': answer,
        'GET /es/jsonapi/views/frontpage/page_1': answer,
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
    }
    const failures = {
      'a 500': () => json({ errors: [{ status: '500' }] }, 500),
      'no answer': (): Response => { throw new TypeError('fetch failed') },
    }
    const cases = Object.entries({
      'view-id': { viewId: 'other' },
      'display-id': { displayId: 'page_2' },
      'arguments': { arguments: ['12'] },
      'language': { langcode: 'es' },
    }).flatMap(([name, props]) => Object.entries(failures).map(([failure, answer]) => [name, failure, props, answer] as const))

    it.each(cases)('drops the rows of the listing before it, for its %s and %s', async (_name, _failure, props, answer) => {
      other(answer)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = await mountSuspended(view({ DruxtViewDefault: Rows, DruxtViewFrontpage: Rows, DruxtViewOther: Rows }), { props: { viewId: 'frontpage', displayId: 'page_1', page: 2 } })
      await settle(() => expect(titles(wrapper).length).toBeGreaterThan(0))
      const before = resultRequests().length

      await wrapper.setProps(props)
      await settle(() => expect(resultRequests().length).toBeGreaterThan(before))
      await settle()
      expect(titles(wrapper)).toEqual([])
      // The wrapper still renders, with no rows, and the page the parent set stays.
      expect(wrapper.find('.rows').exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')).toBeUndefined()

      // The listing before it is itself again on the way back.
      await wrapper.setProps({ viewId: 'frontpage', displayId: 'page_1', arguments: undefined, langcode: undefined })
      await settle(() => expect(titles(wrapper).length).toBeGreaterThan(0))
    })

    it('shows none of them when the other view\'s configuration cannot be read either', async () => {
      other(failures['a 500'], failures['a 500'])
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = await mountSuspended(view({ DruxtViewFrontpage: Rows, DruxtViewOther: Rows }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(titles(wrapper).length).toBeGreaterThan(0))
      const before = calls.length
      await wrapper.setProps({ viewId: 'other' })
      await settle(() => expect(calls.length).toBeGreaterThan(before))
      await settle()
      expect(titles(wrapper)).toEqual([])
    })
  })

  describe('a view whose first read fails', () => {
    /** A Drupal that answers the view's results with a status, until `allowed` is set. */
    const failing = (status: number) => {
      const state = { allowed: false }
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /jsonapi/views/frontpage/page_1': () => (state.allowed ? json(viewResults()) : json({ errors: [{ status: String(status), title: 'Failed' }] }, status)),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      return state
    }
    // A wrapper that shows the ids of the rows it is handed. The fixture's display exposes a filter, so the view
    // renders with no rows.
    const DruxtViewFrontpagePage1 = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => h('ol', { class: 'rows' }, (props.resources as Array<{ id: string }>).map((row) => h('li', row.id))),
    })

    it.each([[404], [403], [500]])('renders its wrapper with no rows for a %s, and says so in development', async (status) => {
      failing(status)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
        await settle(() => expect(wrapper.find('ol.rows').exists()).toBe(true))
        expect(wrapper.findAll('ol.rows li')).toHaveLength(0)
        expect(wrapper.findComponent({ name: 'DruxtDebug' }).exists()).toBe(false)
        expect(warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes('DruxtView could not read'))).toEqual([`[druxt] DruxtView could not read frontpage/page_1 (${status}), so it renders no rows.`])
      } finally {
        warn.mockRestore()
      }
    })

    it('reads again at the next clear, and renders the rows', async () => {
      const drupalState = failing(403)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(wrapper.find('ol.rows').exists()).toBe(true))

      // A visitor Drupal allows signs in.
      drupalState.allowed = true
      useDruxtStore().clearCache()
      await settle(() => expect(wrapper.findAll('ol.rows li')).toHaveLength(2))
    })

    // The server's read was refused. The page hydrates with the view it rendered, and a sign-in then clears the cache.
    it('reads again at the next clear after hydrating a view the server was refused', async () => {
      const drupalState = failing(403)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const View = view({ DruxtViewFrontpagePage1 })
      const props = { viewId: 'frontpage', displayId: 'page_1' }
      const first = await mountSuspended(View, { props })
      await settle(() => expect(first.find('ol.rows').exists()).toBe(true))
      const nuxtApp = useNuxtApp()
      const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
      const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
      first.unmount()
      await settle()

      clearNuxtData()
      useDruxtViewsStore().flushResults()
      useDruxtStore().clearCache()
      Object.assign(nuxtApp.payload.data, data)
      useDruxtViewsStore().$patch(pinia.druxtViews as never)
      useDruxtStore().$patch(pinia.druxt as never)
      const before = resultRequests().length
      // As in a browser, where Nuxt asks nothing for data the server's page already answers.
      const rendered = nuxtApp.payload.serverRendered
      nuxtApp.payload.serverRendered = true
      nuxtApp.isHydrating = true
      let wrapper: Awaited<ReturnType<typeof mountSuspended>>
      try {
        wrapper = await mountSuspended(View, { props })
        await settle(() => expect(wrapper.find('ol.rows').exists()).toBe(true))
      } finally {
        nuxtApp.isHydrating = false
        nuxtApp.payload.serverRendered = rendered
      }
      await settle()
      // Hydration asked Drupal nothing.
      expect(resultRequests()).toHaveLength(before)

      drupalState.allowed = true
      useDruxtStore().clearCache()
      await settle(() => expect(wrapper.findAll('ol.rows li')).toHaveLength(2))
    })
  })

  it('sends the include the settings ask for, which the view parameters cannot express', async () => {
    await mountSuspended(view(), {
      props: {
        viewId: 'frontpage',
        displayId: 'page_1',
        settings: { query: { include: ['field_article_category', 'field_content'] } },
      },
    })
    await settle()

    // jsonapi_views honours a JSON:API include, and a listing needs one: a
    // row's terms and its body are only in the document as includes.
    expect(resultRequests()[0]).toContain('include=field_article_category,field_content')
  })

  // 1.x's field settings: Drupal is asked for the named fields alone of each row's resource type, with its id.
  describe('the query settings that limit a row\'s fields', () => {
    /** A Drupal whose view has a bundle filter for articles and pages, beside its exposed title filter. */
    const withBundleFilter = () => {
      const config = viewConfig()
      Object.assign(config.data.attributes.display.default.display_options.filters, {
        type: { id: 'type', plugin_id: 'bundle', entity_type: 'node', value: { article: 'article', page: 'page' } },
      })
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [config.data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
    }

    it('asks for query.fields of each of query.resourceTypes', async () => {
      await mountSuspended(view(), {
        props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { resourceTypes: ['node--article', 'node--recipe'], fields: ['title', 'created'] } } },
      })
      await settle()
      expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1?fields[node--article]=uuid,title,created&fields[node--recipe]=uuid,title,created'])
    })

    it('reads the resource types from the display\'s bundle filter with query.bundleFilter', async () => {
      withBundleFilter()
      await mountSuspended(view(), {
        props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { bundleFilter: true, fields: ['title'] } } },
      })
      await settle()
      expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1?fields[node--article]=uuid,title&fields[node--page]=uuid,title'])
    })

    it('limits nothing for query.fields alone, or for a bundle filter with query.bundleFilter off', async () => {
      withBundleFilter()
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { fields: ['title'] } } } })
      await settle()
      expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1'])
    })
  })

  describe('the druxt.views settings', () => {
    const fromDrupal = () => useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    afterEach(() => {
      fromDrupal().value = {}
    })

    it('reads the query settings of druxt.views, with no settings prop', async () => {
      fromDrupal().value = { views: { query: { include: ['field_tags'] } } }
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle()

      expect(resultRequests()[0]).toContain('include=field_tags')
    })

    it('puts the settings prop over druxt.views', async () => {
      fromDrupal().value = { views: { query: { include: ['field_tags'] } } }
      await mountSuspended(view(), {
        props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { include: ['field_content'] } } },
      })
      await settle()

      expect(resultRequests()[0]).toContain('include=field_content')
      expect(resultRequests()[0]).not.toContain('field_tags')
    })

    // 1.x merged the three sources deeply: a key of `query` one source sets stays when another sets a different key.
    it('joins the query settings of druxt.views, a wrapper and the settings prop, key by key', async () => {
      fromDrupal().value = { views: { query: { include: ['field_tags'], resourceTypes: ['node--page'] } } }
      const DruxtViewFrontpagePage1 = defineComponent({ props: druxtViewProps, druxt: { query: { resourceTypes: ['node--article'] } }, setup: () => () => h('div') })
      await mountSuspended(view({ DruxtViewFrontpagePage1 }), {
        props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { fields: ['title'] } } },
      })
      await settle()

      // The include is the config's, the resource types the wrapper's, which replace the config's list, and the
      // fields the prop's.
      expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1?include=field_tags&fields[node--article]=uuid,title'])
    })

    // 1.x took `query.bypassCache` as a function too, such as one that reads whether the visitor is signed in.
    it('calls a bypassCache function with the Nuxt app, and reads past the store when it says so', async () => {
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle()
      expect(resultRequests()).toHaveLength(1)

      // The store has the results now. A second view reads them again only when its function says to.
      const given: unknown[] = []
      const bypassCache = vi.fn((app: unknown) => { given.push(app); return true })
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { bypassCache } } } })
      await settle(() => expect(resultRequests()).toHaveLength(2))
      expect(given[0]).toBe(useNuxtApp())

      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', settings: { query: { bypassCache: () => false, include: ['uid'] } } } })
      await settle()
      // Another query, so one read of its own, and no second read past the store.
      expect(resultRequests()).toHaveLength(3)
    })

    // A view that reads past the store asks Drupal once for each read. Two such views do not read in turns.
    it('asks Drupal once for each read of a view that reads past the store, and once for two such views', async () => {
      const props = { viewId: 'frontpage', displayId: 'page_1', settings: { query: { bypassCache: true } } }
      const wrapper = await mountSuspended(view(), { props })
      await settle()
      expect(resultRequests()).toHaveLength(1)

      // Another query and back: the first is in the store by then, and is read again past it.
      await wrapper.setProps({ arguments: ['pasta'] })
      await settle(() => expect(resultRequests()).toHaveLength(2))
      await wrapper.setProps({ arguments: undefined })
      await settle(() => expect(resultRequests()).toHaveLength(3))
      await settle()
      expect(resultRequests()).toHaveLength(3)

      // A second view with the same inputs shares the first one's read, and neither reads after the other.
      await mountSuspended(view(), { props })
      await settle()
      await settle()
      expect(resultRequests()).toHaveLength(3)
    })

    it('reads again when the settings prop changes', async () => {
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle()
      const before = resultRequests().length

      await wrapper.setProps({ settings: { query: { include: ['field_content'] } } })
      await settle()

      expect(resultRequests().length).toBeGreaterThan(before)
      expect(resultRequests().at(-1)).toContain('include=field_content')
    })
  })

  describe('a view with no rows', () => {
    /** A Drupal whose view has no rows, and a config with the default display's options replaced. */
    const empty = (options: Record<string, unknown>) => {
      const config = viewConfig()
      config.data.attributes.display.default.display_options = { row: config.data.attributes.display.default.display_options.row, ...options } as never
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [config.data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json({ ...viewResults(0), data: [], included: [] }),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
    }
    const DruxtViewFrontpagePage1 = defineComponent({ props: druxtViewProps, setup: () => () => h('div', { class: 'view-wrapper' }) })

    it('renders nothing, not even for a class the site set', async () => {
      empty({})
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' }, attrs: { class: 'hero' } })
      await settle(() => expect(resultRequests()).toHaveLength(1))
      await settle()
      expect(wrapper.html()).not.toContain('hero')
      expect(wrapper.find('.view-wrapper').exists()).toBe(false)
    })

    // 1.x rendered the display's custom text for no results, as Drupal does, where the rows would be.
    describe('with an empty area', () => {
      const areas = { empty: {
        area_text_custom: { id: 'area_text_custom', plugin_id: 'text_custom', content: '<p>No content</p>' },
        // A text area with a text format is Drupal's to process, and is not rendered.
        area: { id: 'area', plugin_id: 'text', content: { value: '<p>Formatted</p>', format: 'basic_html' } },
      } }

      it('renders the area\'s custom text in place of the rows, in a div of its own', async () => {
        empty(areas)
        const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
        await settle(() => expect(wrapper.findAll('div').map((div) => div.element.innerHTML)).toContain('<p>No content</p>'))
        expect(wrapper.html()).not.toContain('Formatted')
      })

      it('gives a wrapper the custom text in the rows\' slot, under its 1.x name', async () => {
        empty(areas)
        const Results = defineComponent({ props: druxtViewProps, setup: (_props, { slots }) => () => h('section', { class: 'results' }, slots.results?.()) })
        const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1: Results }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
        await settle(() => expect(wrapper.findAll('section.results > div').map((div) => div.element.innerHTML)).toEqual(['<p>No content</p>']))
      })
    })

    it.each([
      ['an exposed filter', { filters: { title: { id: 'title', exposed: true } } }],
      ['an exposed sort', { sorts: { created: { id: 'created', exposed: true } } }],
      ['an empty area', { empty: { area_text_custom: { id: 'area_text_custom', content: 'No results.' } } }],
    ])('renders its wrapper when the display has %s', async (_, options) => {
      empty(options)
      const wrapper = await mountSuspended(view({ DruxtViewFrontpagePage1 }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(wrapper.find('.view-wrapper').exists()).toBe(true))
    })
  })

  // 1.x looked for a wrapper named for the view and the display, for the view's uuid, and for the display alone.
  describe('the wrapper names', () => {
    /** The wrapper candidates of the view on the page, as its data holds them. */
    const candidates = (): string[] => {
      const data = useNuxtApp().payload.data as Record<string, { options?: string[] } | undefined>
      return Object.entries(data).find(([key, entry]) => key.startsWith('druxt:DruxtView:') && entry)?.[1]?.options || []
    }
    const rows = (name: string) => defineComponent({ props: druxtViewProps, setup: () => () => h('div', { class: name }) })

    it('are the view\'s, its uuid\'s and the display\'s, most specific first, as on 1.x', async () => {
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(candidates().length).toBeGreaterThan(0))
      expect(candidates()).toEqual([
        'DruxtViewFrontpagePage1',
        'DruxtViewC3b2c1a0000040008000000000000001Page1',
        'DruxtViewFrontpage',
        'DruxtViewC3b2c1a0000040008000000000000001',
        'DruxtViewPage1',
      ])
    })

    it('have a form for the page\'s language each, before the form without', async () => {
      const fake = drupal({
        'GET /en/jsonapi': index('/en', ['view--view', 'node--article', 'user--user']),
        'GET /en/jsonapi/view/view': () => json({ data: [viewConfig().data] }),
        'GET /en/jsonapi/views/frontpage/page_1': () => json(viewResults()),
      })
      vi.stubGlobal('fetch', fake.fetch)
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'en' } })
      await settle(() => expect(candidates().length).toBeGreaterThan(0))
      expect(candidates()).toEqual([
        'DruxtViewFrontpagePage1En',
        'DruxtViewC3b2c1a0000040008000000000000001Page1En',
        'DruxtViewFrontpageEn',
        'DruxtViewFrontpagePage1',
        'DruxtViewC3b2c1a0000040008000000000000001En',
        'DruxtViewC3b2c1a0000040008000000000000001Page1',
        'DruxtViewPage1En',
        'DruxtViewFrontpage',
        'DruxtViewC3b2c1a0000040008000000000000001',
        'DruxtViewPage1',
      ])
    })

    it.each([
      ['the display alone', 'DruxtViewPage1'],
      ['the view\'s uuid', 'DruxtViewC3b2c1a0000040008000000000000001'],
    ])('render a wrapper named for %s', async (_, name) => {
      const wrapper = await mountSuspended(view({ [name]: rows('by-name') }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(wrapper.find('.by-name').exists()).toBe(true))
    })

    it('render the view\'s own wrapper before one named for its uuid or for the display', async () => {
      const wrapper = await mountSuspended(view({ DruxtViewFrontpage: rows('by-view'), DruxtViewC3b2c1a0000040008000000000000001: rows('by-uuid'), DruxtViewPage1: rows('by-display') }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
      await settle(() => expect(wrapper.find('.by-view').exists()).toBe(true))
      expect(wrapper.find('.by-uuid').exists()).toBe(false)
      expect(wrapper.find('.by-display').exists()).toBe(false)
    })
  })

  // 1.x documented `<DruxtView><template #default="{ results }">`: a page's own template for the rows.
  it('gives a template in its default slot the rows as results too, their 1.x name', async () => {
    const wrapper = await mountSuspended(view(), {
      props: { viewId: 'frontpage', displayId: 'page_1' },
      slots: { default: (scope: { results?: Array<{ attributes: { title: string } }> }) => h('ul', { class: 'template' }, (scope.results || []).map((row) => h('li', row.attributes.title))) },
    })
    await settle(() => expect(wrapper.findAll('ul.template li').map((row) => row.text())).toEqual(['First', 'Second']))
  })

  // 1.x's development template tool wrote a view wrapper on the view mixin, with `{ view, results }` to start from.
  it('gives the development template tool the props a view wrapper declares', async () => {
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    const listed = () => [...missingWrappers.values()].find((entry) => entry.component === 'DruxtView')
    await settle(() => expect(listed()).toBeDefined())
    const missing = listed()
    expect(missing!.template).toEqual({ debug: '{ view, resources }', from: '@druxt/views/runtime', props: 'druxtViewProps' })
    // The wrapper the tool writes declares those props, and so is handed the rows.
    const source = renderTemplate(validateTemplateRequest({ component: 'DruxtView', name: 'DruxtViewFrontpagePage1', props: missing!.props, slots: ['default', 'results'], template: missing!.template }))
    expect(source).toContain('import { druxtViewProps } from \'@druxt/views/runtime\'')
    expect(source).toContain('defineProps(druxtViewProps)')
  })

  it('passes the display\'s pager to its wrapper, so a wrapper can read count', async () => {
    // A wrapper that records what it was handed. The fixture's `default`
    // display configures a full pager of 10 that exposes its page size.
    let handed: Record<string, unknown> | undefined
    const DruxtViewFrontpagePage1 = defineComponent({
      props: druxtViewProps,
      setup: (props) => () => {
        handed = { ...props }
        return h('div', { class: 'view-wrapper' })
      },
    })

    await mountSuspended(view({ DruxtViewFrontpagePage1 }), {
      props: { viewId: 'frontpage', displayId: 'page_1' },
    })
    await settle(() => expect(handed).toBeDefined())

    // Without this a wrapper cannot tell a real total from a mini pager's
    // lower bound, and nothing else in the results says which it has.
    expect(handed!.pager).toEqual({ type: 'full', itemsPerPage: 10, exposed: true, id: 0 })
    expect(handed!.count).toBe(2)

    // The rows' references too: the request paid for them and the results hold
    // them, so a wrapper computing across the document does not read them back
    // one at a time. The fixture includes one user.
    expect((handed!.included as { type: string }[]).map((r) => r.type)).toEqual(['user--user'])
  })

  it('seeds the rows into the Druxt store as partial, by the fields they carry', async () => {
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle()

    const store = useDruxtStore()
    const seeded = await store.getResource({
      type: 'node--article',
      id: 'a0a0a0a0-0000-4000-8000-000000000001',
      query: { fields: { 'node--article': 'title' } },
    })

    // Read from the seeded row: no request for the article beyond the view's own.
    expect(seeded.data?.attributes?.title).toBe('First')
    // Marked partial, so a read that asks for more than the row carried goes to Drupal.
    const stored = Object.values(store.resources['node--article']!['a0a0a0a0-0000-4000-8000-000000000001']!)[0]
    expect(stored?._druxt_partial).toBeTruthy()
    expect(requested(calls).filter((p) => p.includes('/jsonapi/node/article/'))).toHaveLength(0)

    // The rows' references are seeded too, not just the rows, so a field
    // rendering one reads it free rather than fetching it.
    const author = await store.getResource({
      type: 'user--user',
      id: 'u0u0u0u0-0000-4000-8000-000000000001',
      query: { fields: { 'user--user': 'display_name' } },
    })
    expect(author.data?.attributes?.display_name).toBe('Author')
    expect(requested(calls).filter((p) => p.includes('/jsonapi/user/user/'))).toHaveLength(0)

    // A field the row does not carry is not answered by the seed. It is read from Drupal, alone, which a row
    // seeded as full would never do.
    const body = await store.getResource({
      type: 'node--article',
      id: 'a0a0a0a0-0000-4000-8000-000000000001',
      query: { fields: { 'node--article': 'body' } },
    })
    expect(body.data?.attributes?.body).toBe('The body')
    expect(requested(calls).filter((p) => p.includes('/jsonapi/node/article/'))).toHaveLength(1)
  })
})
