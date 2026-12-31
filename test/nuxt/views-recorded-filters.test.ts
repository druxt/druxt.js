import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { createMock } from 'decoupled-drupal-mock'
import type { Extension } from 'decoupled-drupal-mock'
import { loadOverlay } from 'decoupled-drupal-mock/node'
import umami, { dir } from 'decoupled-drupal-mock-umami'
import { clearNuxtData, useNuxtApp, useRouter, useState } from '#imports'
import type { Pinia } from 'pinia'
import { useDruxtStore } from '@druxt/core/store'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import { druxtViewProps } from '../../packages/views/src/runtime/props'
import { exposedFilters } from '../../packages/views/src/runtime/exposed'
import DruxtView from '../../packages/views/src/runtime/components/DruxtView'
import DruxtViewFilters from '../../packages/views/src/runtime/components/DruxtViewFilters'
import DruxtViewPage from '../../packages/views/src/runtime/pages/DruxtViewPage'
import type { DruxtViewConfig } from '../../packages/views/src/runtime/types'
import { BASE_URL } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

// The recordings, by path: `new URL()` on import.meta.url is rewritten by Vite, so the directory is named instead.
const overlays = resolve(import.meta.dirname, '../.mock-overlays')

/** A recorded answer, as the overlay tool keeps it in the oracle. */
interface Recorded {
  request: string
  status: number
  headers: Record<string, string>
  body: unknown
}

// A request by what it asks, whatever order its query is in. DruxtView writes the filter before the page, and the
// recordings the page first. `page=0` is left out: it is the first page, which the recordings ask for with no page.
const asked = (url: URL): string => {
  const query = [...url.searchParams]
    .filter(([name, value]) => !(name === 'page' && value === '0'))
    .map(([name, value]) => `${name}=${value}`)
    .sort()
  return `${url.pathname}?${query.join('&')}`
}

// The mock's build records each View's routes without a query, so a filtered or paged recipes request has no
// recording in the overlay itself. The build did ask Drupal those queries, and kept its answers in the overlay's
// oracle. This extension answers them from there: Drupal's own answers, not ones written here. Anything else falls
// through to the mock.
const recipesQueries = new Map(
  (JSON.parse(gunzipSync(readFileSync(resolve(overlays, 'oracle/views-recipes-difficulty.json.gz'))).toString()) as Recorded[])
    .filter(({ request }) => /^(?:\/en)?\/jsonapi\/views\/recipes\/[^/?]+(?:\?|$)/.test(request))
    .map((entry) => [asked(new URL(entry.request, BASE_URL)), entry]),
)
const recordedViewsQueries: Extension = {
  name: 'recorded-views-queries',
  answer: ({ method, url }, next) => {
    const entry = method === 'GET' ? recipesQueries.get(asked(url)) : undefined
    if (!entry) return next()
    // The build writes a placeholder for the site's address, as the mock does for its own recordings.
    const body = JSON.parse(JSON.stringify(entry.body).split('https://drupal.invalid').join(BASE_URL))
    return { status: entry.status, headers: entry.headers, body }
  },
}

// Umami with the views-recipes-difficulty overlay: the recipes view with its Difficulty field exposed as a filter,
// four to a page. Read once, and reset between tests. test/.mock-overlays/README.md says how it was recorded.
const drupal = createMock(umami(), {
  baseUrl: BASE_URL,
  extensions: [loadOverlay(dir, resolve(overlays, 'views-recipes-difficulty.json.gz')), recordedViewsQueries],
})

// The recipes view, as Umami lists it at /recipes.
const recipes = { viewId: 'recipes', displayId: 'page_1' }

/** The results requests the mock answered, decoded, so a bracketed query reads as it was written. */
const requests = () => drupal.requests()
  .filter(({ path }) => /\/jsonapi\/views\/recipes\/page_1$/.test(path))
  .map(({ search, status }) => ({ search: decodeURIComponent(search.replace(/^\?/, '')), status }))

// The query DruxtView sends for each Difficulty value.
const easy = 'views-filter[difficulty]=easy'
const medium = 'views-filter[difficulty]=medium'

// Umami's recipes by node ID, newest first: nodes 3, 4, 5 and 9 are easy, the rest medium.
const allFirstPage = [10, 9, 8, 7]
const allSecondPage = [6, 5, 4, 3]
const easyRecipes = [9, 5, 4, 3]
const mediumSecondPage = [2, 1]

/** The node IDs of the rows on the page, in order. */
const nodeIds = (wrapper: VueWrapper) => wrapper.findAll('li[data-nid]').map((row) => Number(row.attributes('data-nid')))

/** Types a Difficulty value into the default filters form, without sending it. */
const type = (wrapper: VueWrapper, value: string) => wrapper.find('form.druxt-view-filters input[name="difficulty"]').setValue(value)

/** Sends the default filters form. */
const submit = async (wrapper: VueWrapper) => {
  await wrapper.find('form.druxt-view-filters').trigger('submit')
  await settle()
}

/**
 * A page that owns a view's exposed state, as the README's `v-model:filters` example does, with a select of its own
 * for the Difficulty filter. The select applies as it changes.
 */
const listing = () => {
  const filters = ref<Record<string, string> | undefined>()
  const page = ref<number | undefined>()
  const options = [['', '- Any -'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]
  const component = defineComponent({
    setup: () => () => [
      h('select', {
        'data-test': 'difficulty',
        'value': filters.value?.difficulty || '',
        'onChange': (event: Event) => {
          const value = (event.target as HTMLSelectElement).value
          filters.value = value ? { difficulty: value } : {}
        },
      }, options.map(([value, label]) => h('option', { value }, label))),
      h(DruxtView, {
        ...recipes,
        'filters': filters.value,
        'page': page.value,
        'onUpdate:filters': (value: Record<string, string> | undefined) => { filters.value = value },
        'onUpdate:page': (value: number | undefined) => { page.value = value },
      }),
    ],
  })
  return { component, filters, page }
}

beforeAll(() => {
  // The site's wrapper for the view. The test app has no @druxt/entity, so the rows reach a wrapper and it renders
  // them itself, between the default controls.
  useNuxtApp().vueApp.component('DruxtViewRecipes', defineComponent({
    props: druxtViewProps,
    setup: (props, { slots }) => () => h('section', [
      slots.filters?.(),
      h('ol', props.resources.map((resource) => h('li', { 'key': resource.id, 'data-nid': String(resource.attributes?.drupal_internal__nid) }))),
      slots.pager?.(),
    ]),
  }))

  const router = useRouter()
  router.addRoute({ name: 'test-recipes', path: '/recipes', component: DruxtViewPage, meta: { druxtView: recipes } })
  router.addRoute({ name: 'test-recipes-plain', path: '/recipes-plain', component: DruxtViewPage, meta: { druxtView: { ...recipes, query: false } } })
  // A page of the site's own, which a view is placed on.
  router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
})

beforeEach(() => {
  // A reset drops the request log with the writes.
  drupal.reset()
  vi.stubGlobal('fetch', drupal.fetch)
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
})

describe('DruxtView against the mock, with the recorded Difficulty filter', () => {
  it('renders recipes page_1 with no filter, from one request', async () => {
    const wrapper = await mountSuspended(listing().component)
    await settle()

    expect(requests()).toStrictEqual([{ search: '', status: 200 }])
    expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
  })

  describe('a control of the page\'s own, bound with v-model:filters', () => {
    it('sends one request per filter change', async () => {
      const wrapper = await mountSuspended(listing().component)
      await settle()

      await wrapper.find('[data-test=difficulty]').setValue('easy')
      await settle()

      expect(requests().slice(1)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    it('goes back to any', async () => {
      const wrapper = await mountSuspended(listing().component)
      await settle()
      await wrapper.find('[data-test=difficulty]').setValue('easy')
      await settle()
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      const before = requests()

      await wrapper.find('[data-test=difficulty]').setValue('')
      await settle()

      // The unfiltered first page is still in the store from the first request.
      expect(requests()).toStrictEqual(before)
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    it('keeps the filter and the page when the page alone changes', async () => {
      const { component, filters, page } = listing()
      const wrapper = await mountSuspended(component)
      await settle()

      filters.value = { difficulty: 'medium' }
      await settle()
      page.value = 1
      await settle()

      expect(requests().slice(1)).toStrictEqual([
        { search: medium, status: 200 },
        { search: `${medium}&page=1`, status: 200 },
      ])
      expect(wrapper.findComponent(DruxtView).props()).toMatchObject({ filters: { difficulty: 'medium' }, page: 1 })
      expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage)
    })

    // 0.25.2: a filter change goes back to the first page, whichever control made it. The page of one filter is no
    // page of another: page 2 of the easy recipes may not exist.
    it('returns to the first page when the page\'s own control changes the filter on page 2', async () => {
      const { component, filters, page } = listing()
      const wrapper = await mountSuspended(component)
      await settle()

      filters.value = { difficulty: 'medium' }
      await settle()
      page.value = 1
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage))

      const before = requests().length
      await wrapper.find('[data-test="difficulty"]').setValue('easy')
      await settle(() => expect(page.value || 0).toBe(0))
      await settle()
      // One request, for the first page: none for page 2 of the new filter on the way.
      expect(requests().slice(before)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      expect(wrapper.findComponent(DruxtView).props()).toMatchObject({ filters: { difficulty: 'easy' } })
    })

    // 0.23.2: a filter change on a later page goes back to the first one, on a page the server rendered too.
    it('returns to the first page for the first filter change after hydration', async () => {
      const first = listing()
      first.filters.value = { difficulty: 'medium' }
      first.page.value = 1
      const rendered = await mountSuspended(first.component)
      await settle(() => expect(nodeIds(rendered)).toStrictEqual(mediumSecondPage))
      const nuxtApp = useNuxtApp()
      const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
      const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
      rendered.unmount()
      await settle()

      clearNuxtData()
      useDruxtViewsStore().flushResults()
      useDruxtStore().clearCache()
      Object.assign(nuxtApp.payload.data, data)
      useDruxtViewsStore().$patch(pinia.druxtViews as never)
      useDruxtStore().$patch(pinia.druxt as never)
      // The page takes its state from its own URL, as the server did.
      const { component, filters, page } = listing()
      filters.value = { difficulty: 'medium' }
      page.value = 1
      const before = requests().length
      nuxtApp.isHydrating = true
      let wrapper: VueWrapper
      try {
        wrapper = await mountSuspended(component)
        await settle(() => expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage))
      } finally {
        nuxtApp.isHydrating = false
      }
      await settle()
      expect(requests()).toHaveLength(before)

      await wrapper.find('[data-test="difficulty"]').setValue('easy')
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
      expect(requests().slice(before)).toStrictEqual([{ search: easy, status: 200 }])
      expect(page.value || 0).toBe(0)
    })

    // Two views that ask the same thing share one entry of the page's data, so a view can have its rows from a read
    // the other one made.
    describe('beside another view of the same results', () => {
      const two = async () => {
        const first = listing()
        const second = listing()
        const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h('div', { class: 'first' }, h(first.component)), h('div', { class: 'second' }, h(second.component))]) }))
        const rows = (name: string) => wrapper.findAll(`.${name} li[data-nid]`).map((row) => Number(row.attributes('data-nid')))
        await settle(() => expect([rows('first'), rows('second')]).toStrictEqual([allFirstPage, allFirstPage]))
        return { first, second, rows }
      }

      it('returns to the first page for a filter change on a page the other view read', async () => {
        const { first, second, rows } = await two()
        second.page.value = 1
        await settle(() => expect(rows('second')).toStrictEqual(allSecondPage))
        first.page.value = 1
        await settle(() => expect(rows('first')).toStrictEqual(allSecondPage))
        const before = requests().length

        first.filters.value = { difficulty: 'easy' }
        await settle(() => expect(requests().length).toBeGreaterThan(before))
        await settle()
        expect(requests().slice(before)).toStrictEqual([{ search: easy, status: 200 }])
        expect(rows('first')).toStrictEqual(easyRecipes)
        expect(first.page.value).toBe(0)
      })

      it('goes back to the page the other view read when the next page cannot be read', async () => {
        const { first, second, rows } = await two()
        second.page.value = 1
        await settle(() => expect(rows('second')).toStrictEqual(allSecondPage))
        first.page.value = 1
        await settle(() => expect(rows('first')).toStrictEqual(allSecondPage))
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')))

        first.page.value = 2
        await settle()
        await settle()
        expect(first.page.value).toBe(1)
        expect(rows('first')).toStrictEqual(allSecondPage)
      })

      it('returns both views to the first page when their filters change together, and the next time too', async () => {
        const { first, second, rows } = await two()
        first.page.value = 1
        second.page.value = 1
        await settle(() => expect([rows('first'), rows('second')]).toStrictEqual([allSecondPage, allSecondPage]))
        const before = requests().length

        first.filters.value = { difficulty: 'easy' }
        second.filters.value = { difficulty: 'easy' }
        await settle(() => expect([rows('first'), rows('second')]).toStrictEqual([easyRecipes, easyRecipes]))
        await settle()
        expect(requests().slice(before)).toStrictEqual([{ search: easy, status: 200 }])
        expect([first.page.value, second.page.value]).toStrictEqual([0, 0])

        second.filters.value = { difficulty: 'medium' }
        await settle(() => expect(rows('second')).not.toStrictEqual(easyRecipes))
        await settle()
        expect(requests().slice(before + 1)).toStrictEqual([{ search: medium, status: 200 }])
      })

      // 1.x went to the first page on the filter change itself, whatever Drupal then answered.
      it('returns both views to the first page when Drupal refuses the results of the filter they change to', async () => {
        const { first, second, rows } = await two()
        first.page.value = 1
        second.page.value = 1
        await settle(() => expect([rows('first'), rows('second')]).toStrictEqual([allSecondPage, allSecondPage]))
        const asked: string[] = []
        const refuse = (input: string | URL | Request) => {
          const { pathname, search } = new URL(String(input))
          if (pathname.includes('/jsonapi/views/')) asked.push(decodeURIComponent(search.replace(/^\?/, '')))
          return Promise.resolve(new Response('{}', { status: 403 }))
        }
        vi.stubGlobal('fetch', refuse)
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        onTestFinished(() => warn.mockRestore())

        first.filters.value = { difficulty: 'easy' }
        second.filters.value = { difficulty: 'easy' }
        await settle(() => expect([rows('first'), rows('second')]).toStrictEqual([[], []]))
        await settle()
        expect([first.page.value, second.page.value]).toStrictEqual([0, 0])
        // The page model's change asks for the first page once more, as nothing is stored to answer it.
        expect(asked).toStrictEqual([easy, easy])
      })
    })

    it('keeps a page its parent sets with the filter, in one change', async () => {
      const { component, filters, page } = listing()
      const wrapper = await mountSuspended(component)
      await settle()

      filters.value = { difficulty: 'medium' }
      page.value = 1
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage))
      expect(page.value).toBe(1)
      expect(requests().at(-1)).toStrictEqual({ search: `${medium}&page=1`, status: 200 })
    })
  })

  // The form applies when it is submitted, where 1.x's default applied on each change.
  describe('the default filters form', () => {
    it('sends no request until it is submitted', async () => {
      const wrapper = await mountSuspended(listing().component)
      await settle()

      await type(wrapper, 'medium')
      await settle()

      expect(requests()).toStrictEqual([{ search: '', status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    it('sends one request when it is submitted', async () => {
      const wrapper = await mountSuspended(listing().component)
      await settle()

      await type(wrapper, 'easy')
      await submit(wrapper)

      expect(requests().slice(1)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    // The form sets the filter and the first page in one step, and the view asks once for both.
    it('returns to the first page for a filter change on page 2, with one request', async () => {
      const { component, filters, page } = listing()
      const wrapper = await mountSuspended(component)
      await settle()
      filters.value = { difficulty: 'medium' }
      await settle()
      page.value = 1
      await settle()
      const before = requests().length

      await type(wrapper, 'easy')
      await submit(wrapper)

      expect(requests().slice(before)).toStrictEqual([{ search: easy, status: 200 }])
      expect(wrapper.findComponent(DruxtView).props()).toMatchObject({ filters: { difficulty: 'easy' }, page: 0 })
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    it('shows a value its parent sets, and does not send it back', async () => {
      const bracketed = encodeURIComponent('[drupal_internal__id]')
      const view = drupal.handle('GET', `${BASE_URL}/en/jsonapi/view/view?filter${bracketed}=recipes`)
      const config = (view.body as { data: Array<{ attributes: DruxtViewConfig }> }).data[0]!.attributes
      const model = ref<Record<string, string>>({})
      const inputs: unknown[] = []
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(DruxtViewFilters, {
          'filters': exposedFilters(config, 'page_1'),
          'modelValue': model.value,
          'onUpdate:modelValue': (value: unknown) => inputs.push(value),
        }),
      }))
      expect(wrapper.find('label span').text()).toBe('Difficulty')

      model.value = { difficulty: 'easy' }
      await settle()

      // The parent set the value, so it does not hear it back.
      expect(inputs).toStrictEqual([])
      // The value reached the control of the filter it belongs to.
      expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('easy')
    })
  })
})

// 0.26.0 (#1043): a view placed on a page keeps its exposed state in the URL, under its own keys. A reload or a
// shared link then shows the same results.
describe('DruxtView on a page of the site\'s, with its state in the URL', () => {
  const onPage = (props: Record<string, unknown> = {}) => defineComponent({ setup: () => () => h(DruxtView, { ...recipes, ...props }) })
  const query = () => useRouter().currentRoute.value.query

  it('opens with the filter and the page the URL holds, in one request', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?filter[difficulty]=medium&page=1' })
    await settle()
    expect(requests()).toStrictEqual([{ search: `${medium}&page=1`, status: 200 }])
    expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage)
    expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('medium')
  })

  it('writes a filter to the URL as it changes, keeps the rest of the query, and adds no history entry', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?utm_source=mail' })
    await settle()
    const router = useRouter()
    const push = vi.spyOn(router, 'push')
    const replace = vi.spyOn(router, 'replace')
    try {
      await type(wrapper, 'easy')
      await submit(wrapper)
      await settle(() => expect(query()).toEqual({ 'utm_source': 'mail', 'filter[difficulty]': 'easy' }))
      expect(replace).toHaveBeenCalled()
      expect(push).not.toHaveBeenCalled()
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    } finally {
      push.mockRestore()
      replace.mockRestore()
    }
  })

  it('removes a value back at its default from the URL', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?filter[difficulty]=easy&utm_source=mail' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
    await type(wrapper, '')
    await submit(wrapper)
    await settle(() => expect(query()).toEqual({ utm_source: 'mail' }))
    expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
  })

  it('follows the URL when it changes, as the back button changes it', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
    await useRouter().push('/listing?filter[difficulty]=easy')
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
    expect(requests().at(-1)).toStrictEqual({ search: easy, status: 200 })
    expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('easy')
  })

  /** The view's own writes to the URL: each is a location object, where a test's own navigation is a path. */
  const writes = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([to]) => typeof to === 'object')

  it.each([
    ['no query', '/listing', {}],
    ['a filter of its own and a key that is nobody\'s', '/listing?filter[difficulty]=easy&utm_source=mail', { 'filter[difficulty]': 'easy', 'utm_source': 'mail' }],
  ])('writes nothing to the URL as it opens, with %s', async (_, route, expected) => {
    const router = useRouter()
    const replace = vi.spyOn(router, 'replace')
    const push = vi.spyOn(router, 'push')
    try {
      const wrapper = await mountSuspended(onPage(), { route })
      await settle(() => expect(nodeIds(wrapper).length).toBeGreaterThan(0))
      await settle()
      expect(writes(replace)).toEqual([])
      expect(writes(push)).toEqual([])
      expect(query()).toEqual(expected)
    } finally {
      replace.mockRestore()
      push.mockRestore()
    }
  })

  // The URL can spell a view's state another way, such as a page with a first page after it. The view reads it, and
  // leaves it as the link wrote it.
  it('reads a URL another link changes, and does not rewrite it', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
    const router = useRouter()
    const replace = vi.spyOn(router, 'replace')
    try {
      await router.push('/listing?page=1,0')
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allSecondPage))
      await settle()
      expect(writes(replace)).toEqual([])
      expect(query()).toEqual({ page: '1,0' })
    } finally {
      replace.mockRestore()
    }
  })

  // The URL says which page goes with a filter. A filter a link changes under a page it still names shows that page.
  it('shows the page the URL names when a link changes the filter with it', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?page=1' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allSecondPage))
    const router = useRouter()
    const before = requests().length
    await router.push('/listing?filter[difficulty]=medium&page=1')
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage))
    await settle()
    expect(requests().slice(before)).toStrictEqual([{ search: `${medium}&page=1`, status: 200 }])
    expect(query()).toEqual({ 'filter[difficulty]': 'medium', 'page': '1' })
  })

  // A navigation waits on its guards, as on an async route middleware. Each of these tests holds the view's own
  // writes back, and commits one when it chooses to.
  describe('while a write to the URL is held back', () => {
    type Location = { path: string, hash: string, query: Record<string, string> }
    /** Holds every write of a view to the URL. `commit()` lets the newest through, as Vue Router does. */
    const hold = () => {
      const router = useRouter()
      const real = { replace: router.replace.bind(router), push: router.push.bind(router) }
      const held: Array<{ to: Location, settle: () => void }> = []
      const wait = (to: unknown) => new Promise<void>((resolve) => { held.push({ to: to as Location, settle: resolve }) })
      const spies = [vi.spyOn(router, 'replace').mockImplementation(wait as never), vi.spyOn(router, 'push').mockImplementation(wait as never)]
      return {
        held,
        real,
        commit: async () => {
          await real.replace(held.at(-1)!.to)
          for (const write of held.splice(0)) write.settle()
        },
        // A write left unsettled would stay the router's newest one, and the next test's view would start from it.
        restore: async () => {
          spies.forEach((spy) => spy.mockRestore())
          for (const write of held.splice(0)) write.settle()
          await settle()
        },
      }
    }

    it('writes a cleared filter over the write still held, and leaves the URL clear', async () => {
      const wrapper = await mountSuspended(onPage(), { route: '/listing' })
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
      const writes = hold()
      try {
        await type(wrapper, 'easy')
        await submit(wrapper)
        expect(writes.held.map(({ to }) => to.query)).toEqual([{ 'filter[difficulty]': 'easy' }])
        await type(wrapper, '')
        await submit(wrapper)
        expect(writes.held.map(({ to }) => to.query)).toEqual([{ 'filter[difficulty]': 'easy' }, {}])
        await writes.commit()
        await settle()
        expect(query()).toEqual({})
        expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
      } finally {
        await writes.restore()
      }
    })

    it('starts its next write from the query another navigation committed meanwhile', async () => {
      const wrapper = await mountSuspended(onPage(), { route: '/listing?utm=old' })
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
      const writes = hold()
      try {
        await type(wrapper, 'easy')
        await submit(wrapper)
        expect(writes.held.at(-1)!.to.query).toEqual({ 'utm': 'old', 'filter[difficulty]': 'easy' })
        // Another link commits while the write is held.
        await writes.real.push('/listing?utm=new')
        await settle()
        await type(wrapper, 'medium')
        await submit(wrapper)
        expect(writes.held.at(-1)!.to.query).toEqual({ 'utm': 'new', 'filter[difficulty]': 'medium' })
      } finally {
        await writes.restore()
      }
    })

    it('follows a navigation that commits in place of its own write', async () => {
      const wrapper = await mountSuspended(onPage(), { route: '/listing' })
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
      const writes = hold()
      try {
        await type(wrapper, 'easy')
        await submit(wrapper)
        expect(writes.held.map(({ to }) => to.query)).toEqual([{ 'filter[difficulty]': 'easy' }])
        // The back button, or a link, commits another filter. Vue Router then cancels the held write.
        await writes.real.push('/listing?filter[difficulty]=medium')
        for (const write of writes.held.splice(0)) write.settle()
        await settle(() => expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('medium'))
        await settle(() => expect(requests().at(-1)).toStrictEqual({ search: medium, status: 200 }))
        expect(query()).toEqual({ 'filter[difficulty]': 'medium' })
      } finally {
        await writes.restore()
      }
    })
  })

  // A link to the bare page, after the view wrote its filter and another navigation went by.
  it('is reset by a URL that is cleared after the view wrote it', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?page=1' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allSecondPage))
    await type(wrapper, 'easy')
    await submit(wrapper)
    await settle(() => expect(query()).toEqual({ 'filter[difficulty]': 'easy' }))
    const router = useRouter()
    await router.push('/listing?utm_source=news')
    await settle()
    await router.push('/listing')
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
    expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('')
  })

  it('opens with the URL\'s values and then leaves the URL alone, with the route setting off', async () => {
    const wrapper = await mountSuspended(onPage({ settings: { route: false } }), { route: '/listing?filter[difficulty]=easy' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
    // It does not write.
    await type(wrapper, 'medium')
    await submit(wrapper)
    await settle(() => expect(requests().at(-1)).toStrictEqual({ search: medium, status: 200 }))
    expect(query()).toEqual({ 'filter[difficulty]': 'easy' })
    // It does not follow.
    const before = requests().length
    await useRouter().push('/listing')
    await settle()
    expect(requests()).toHaveLength(before)
  })

  // The server renders the view at the URL's state, and the page's payload has it under the same key. The browser
  // then hydrates with no request, and no second read once it has.
  it('hydrates at the filter the URL holds, with no request', async () => {
    const View = onPage()
    const first = await mountSuspended(View, { route: '/listing?filter[difficulty]=easy' })
    await settle(() => expect(nodeIds(first)).toStrictEqual(easyRecipes))
    const nuxtApp = useNuxtApp()
    const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
    const state = JSON.parse(JSON.stringify(nuxtApp.payload.state)) as Record<string, unknown>
    const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
    first.unmount()
    // Nuxt drops an unmounted component's async data a tick later, and would take the entry seeded below with it.
    await settle()

    clearNuxtData()
    useDruxtViewsStore().flushResults()
    useDruxtStore().clearCache()
    Object.assign(nuxtApp.payload.data, data)
    Object.assign(nuxtApp.payload.state, state)
    useDruxtViewsStore().$patch(pinia.druxtViews as never)
    useDruxtStore().$patch(pinia.druxt as never)
    const before = drupal.requests().length
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(View, { route: '/listing?filter[difficulty]=easy' })
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
    } finally {
      nuxtApp.isHydrating = false
    }
    await settle()
    expect(drupal.requests().slice(before).map(({ path, search }) => `${path}${search}`)).toEqual([])
  })

  // A page's URL also holds what is not the view's own, such as another view's filter. The server renders the view
  // under the state it started with, the URL's whole guess, and the browser finds it there.
  it('hydrates beside another view\'s filter in the URL, with no results request and the URL as it was', async () => {
    const View = onPage()
    const route = '/listing?filter[other]=x'
    const first = await mountSuspended(View, { route })
    await settle(() => expect(nodeIds(first)).toStrictEqual(allFirstPage))
    const nuxtApp = useNuxtApp()
    // The view dropped the other view's filter when it opened, so the browser's key holds no filter.
    const key = Object.keys(nuxtApp.payload.data).find((name) => name.startsWith('druxt:DruxtView:') && name.includes('"recipes"') && nuxtApp.payload.data[name])!
    expect(key).toContain('{}')
    const entry = JSON.parse(JSON.stringify(nuxtApp.payload.data[key])) as Record<string, unknown>
    const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
    first.unmount()
    await settle()

    clearNuxtData()
    useDruxtViewsStore().flushResults()
    useDruxtStore().clearCache()
    // The server's key, with the filter the URL held when the view started.
    nuxtApp.payload.data[key.replace('{}', '{"other":"x"}')] = entry
    useDruxtViewsStore().$patch(pinia.druxtViews as never)
    useDruxtStore().$patch(pinia.druxt as never)
    const before = requests().length
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(View, { route })
      // The rows are there at once, from what the page carries.
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
      await settle()
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    } finally {
      nuxtApp.isHydrating = false
    }
    await settle()
    expect(requests().slice(before)).toEqual([])
    expect(query()).toEqual({ 'filter[other]': 'x' })
  })

  it('leaves the URL alone for every view with druxt.views.route off', async () => {
    const settings = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    settings.value = { views: { route: false } }
    try {
      const wrapper = await mountSuspended(onPage(), { route: '/listing' })
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
      await type(wrapper, 'easy')
      await submit(wrapper)
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
      expect(query()).toEqual({})
      // With the URL off, the pager's controls are buttons.
      expect(wrapper.find('nav.druxt-view-pager a').exists()).toBe(false)
    } finally {
      settings.value = {}
    }
  })

  // A view's own `route` setting takes precedence over the site's: one view keeps its state in the URL of a site
  // that has it off.
  it('writes the URL for a view with the route setting on, where druxt.views.route is off', async () => {
    const settings = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    settings.value = { views: { route: false } }
    try {
      const wrapper = await mountSuspended(onPage({ settings: { route: true } }), { route: '/listing' })
      await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
      await type(wrapper, 'easy')
      await submit(wrapper)
      await settle(() => expect(query()).toEqual({ 'filter[difficulty]': 'easy' }))
    } finally {
      settings.value = {}
    }
  })

  // A wrapper's own `druxt` settings are the view's, between the site's and the `settings` prop.
  it('leaves the URL alone for a view whose wrapper sets route off', async () => {
    const Wrapper = defineComponent({
      props: druxtViewProps,
      druxt: { route: false },
      setup: (props, { slots }) => () => h('section', [slots.filters?.(), h('ol', props.resources.map((resource) => h('li', { 'key': resource.id, 'data-nid': String(resource.attributes?.drupal_internal__nid) })))]),
    })
    const View = defineComponent({ ...DruxtView, components: { DruxtViewRecipesPage1: Wrapper } })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(View, recipes) }), { route: '/listing?utm_source=mail' })
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
    await type(wrapper, 'easy')
    await submit(wrapper)
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(easyRecipes))
    expect(query()).toEqual({ utm_source: 'mail' })
  })

  // Another link drops the filter from the URL before the view's configuration has loaded. The view opens at the
  // URL as it is then.
  it('does not keep a filter the URL drops while the view loads', async () => {
    let release: () => void = () => {}
    const loading = new Promise<void>((resolve) => { release = resolve })
    let asked: () => void = () => {}
    const sent = new Promise<void>((resolve) => { asked = resolve })
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (decodeURIComponent(String(input instanceof Request ? input.url : input)).includes('/jsonapi/view/view?')) {
        asked()
        await loading
      }
      return drupal.fetch(input as never, init as never)
    })
    const wrapper = await mountSuspended(onPage(), { route: '/listing?filter[difficulty]=easy&utm=x' })
    await sent
    await useRouter().push('/listing?utm=x')
    release()
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allFirstPage))
    await settle()
    expect(requests()).toStrictEqual([{ search: '', status: 200 }])
    expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('')
  })

  it('keeps the hash of the URL in what it writes, and in its pager\'s links', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?filter[difficulty]=medium#list' })
    await settle(() => expect(nodeIds(wrapper)).toHaveLength(4))
    expect(decodeURIComponent(wrapper.find('nav.druxt-view-pager a[rel="next"]').attributes('href') || '')).toBe('/listing?filter[difficulty]=medium&page=1#list')
    await type(wrapper, 'easy')
    await submit(wrapper)
    await settle(() => expect(query()).toEqual({ 'filter[difficulty]': 'easy' }))
    expect(useRouter().currentRoute.value.hash).toBe('#list')
  })

  // `nuxt generate` renders a page with no query. Opened at a page of the view, the browser finds no data for it
  // in what the page carries, reads that page from Drupal, and shows it.
  it('shows the page the URL names on a generated page, which carries the first page', async () => {
    const View = onPage()
    const first = await mountSuspended(View, { route: '/listing' })
    await settle(() => expect(nodeIds(first)).toStrictEqual(allFirstPage))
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
    const before = requests().length
    nuxtApp.isHydrating = true
    let wrapper: VueWrapper
    try {
      wrapper = await mountSuspended(View, { route: '/listing?page=1' })
      await settle()
    } finally {
      nuxtApp.isHydrating = false
    }
    await settle(() => expect(nodeIds(wrapper)).toStrictEqual(allSecondPage))
    expect(requests().slice(before)).toStrictEqual([{ search: 'page=1', status: 200 }])
    expect(query()).toEqual({ page: '1' })
  })

  // Views share a key only when their filters have the same identifier. One that writes the URL is followed by the
  // other, and neither write loses the other's keys.
  it('keeps two views with the same filter in step, through the URL', async () => {
    const View = onPage()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => [h('div', { class: 'first' }, h(View)), h('div', { class: 'second' }, h(View))] }), { route: '/listing?utm_source=mail' })
    await settle(() => expect(wrapper.findAll('.second li[data-nid]')).toHaveLength(4))
    await wrapper.find('.first form.druxt-view-filters input[name="difficulty"]').setValue('easy')
    await wrapper.find('.first form.druxt-view-filters').trigger('submit')
    await settle(() => expect(query()).toEqual({ 'utm_source': 'mail', 'filter[difficulty]': 'easy' }))
    await settle(() => expect(wrapper.findAll('.second li[data-nid]').map((row) => Number(row.attributes('data-nid')))).toStrictEqual(easyRecipes))
    expect((wrapper.find('.second input[name="difficulty"]').element as HTMLInputElement).value).toBe('easy')
  })

  it('leaves the URL to a parent that binds one of its models', async () => {
    const { component } = listing()
    const wrapper = await mountSuspended(component, { route: '/listing?filter[difficulty]=easy' })
    await settle()
    // The parent's filters are empty, and the URL's are not read over them.
    expect(requests()).toStrictEqual([{ search: '', status: 200 }])
    await wrapper.find('[data-test="difficulty"]').setValue('medium')
    await settle(() => expect(requests().at(-1)).toStrictEqual({ search: medium, status: 200 }))
    expect(query()).toEqual({ 'filter[difficulty]': 'easy' })
  })

  it('links the pager to the next page with the rest of its state, and adds a history entry for it', async () => {
    const wrapper = await mountSuspended(onPage(), { route: '/listing?filter[difficulty]=medium' })
    await settle(() => expect(nodeIds(wrapper)).toHaveLength(4))
    const next = wrapper.find('nav.druxt-view-pager a[rel="next"]')
    expect(decodeURIComponent(next.attributes('href') || '')).toBe('/listing?filter[difficulty]=medium&page=1')
    const router = useRouter()
    const push = vi.spyOn(router, 'push')
    try {
      await next.trigger('click')
      await settle(() => expect(query()).toEqual({ 'filter[difficulty]': 'medium', 'page': '1' }))
      expect(push).toHaveBeenCalled()
      expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage)
    } finally {
      push.mockRestore()
    }
  })
})

describe('DruxtViewPage against the mock, with the recorded Difficulty filter', () => {

  describe('filters from the URL', () => {
    it('sends the filter in the first request, and the page hears no change', async () => {
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes?difficulty=easy' })
      await settle()

      expect(requests()).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      expect(wrapper.findComponent(DruxtView).emitted('update:filters')).toBeUndefined()
    })

    it('sends one request with no filter when the URL is cleared', async () => {
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes?difficulty=easy' })
      await settle()
      expect(requests()).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)

      await useRouter().push('/recipes')
      await settle()

      expect(requests().slice(1)).toStrictEqual([{ search: '', status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
      // The view's own filters are reset, and the form with them.
      expect(wrapper.findComponent(DruxtView).props('filters')).toStrictEqual({})
      expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('')
    })
  })

  describe('the URL', () => {
    // A key that is nobody's filter, such as a campaign's, stays in the URL and is not sent to Drupal.
    it('sends Drupal the display\'s filter alone when the URL holds another key', async () => {
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes?difficulty=medium&utm_source=news' })
      await settle()
      expect(requests()).toStrictEqual([{ search: medium, status: 200 }])
      expect(nodeIds(wrapper).length).toBeGreaterThan(0)
    })

    it('follows a filter change: the filter it holds changes, and the page goes', async () => {
      const router = useRouter()
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes?difficulty=medium&page=1' })
      await settle()
      expect(nodeIds(wrapper)).toStrictEqual(mediumSecondPage)

      const before = requests().length
      await type(wrapper, 'easy')
      await submit(wrapper)

      expect(router.currentRoute.value.fullPath).toBe('/recipes?difficulty=easy')
      expect(requests().slice(before)).toStrictEqual([{ search: easy, status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    it('keeps the filter when a link changes only the hash', async () => {
      const router = useRouter()
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes' })
      await settle()
      await type(wrapper, 'easy')
      await submit(wrapper)
      expect(router.currentRoute.value.fullPath).toBe('/recipes?difficulty=easy')
      const before = requests()

      await router.push({ path: '/recipes', query: router.currentRoute.value.query, hash: '#top' })
      await settle()

      expect(wrapper.findComponent(DruxtView).props('filters')).toStrictEqual({ difficulty: 'easy' })
      expect(requests()).toStrictEqual(before)
      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
    })

    it('drops the filter when the form goes back to any', async () => {
      const router = useRouter()
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes?difficulty=easy' })
      await settle()

      await type(wrapper, '')
      await submit(wrapper)

      expect(router.currentRoute.value.fullPath).toBe('/recipes')
      expect(requests().slice(1)).toStrictEqual([{ search: '', status: 200 }])
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    it('follows the pager', async () => {
      const router = useRouter()
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes' })
      await settle()

      await wrapper.find('nav.druxt-view-pager a[rel="next"]').trigger('click')
      await settle()
      expect(router.currentRoute.value.fullPath).toBe('/recipes?page=1')
      expect(nodeIds(wrapper)).toStrictEqual(allSecondPage)

      await wrapper.find('nav.druxt-view-pager a[rel="prev"]').trigger('click')
      await settle()
      expect(router.currentRoute.value.fullPath).toBe('/recipes')
      expect(nodeIds(wrapper)).toStrictEqual(allFirstPage)
    })

    it('is left alone by a page with query off', async () => {
      const router = useRouter()
      const wrapper = await mountSuspended(DruxtViewPage, { route: '/recipes-plain?utm_source=news' })
      await settle()

      await type(wrapper, 'easy')
      await submit(wrapper)

      expect(nodeIds(wrapper)).toStrictEqual(easyRecipes)
      expect(router.currentRoute.value.fullPath).toBe('/recipes-plain?utm_source=news')
    })
  })
})
