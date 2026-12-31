import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp, useRouter } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import { druxtViewProps } from '../../packages/views/src/runtime/props'
import DruxtViewComponent from '../../packages/views/src/runtime/components/DruxtView'
import DruxtViewPager from '../../packages/views/src/runtime/components/DruxtViewPager'
import DruxtViewFilters from '../../packages/views/src/runtime/components/DruxtViewFilters'
import { BASE_URL, drupal, index, json, requested, viewConfig, viewResults } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { nest, settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

enableAutoUnmount(afterEach)

const view = (components: Record<string, Component> = {}) =>
  nest(defineComponent({ ...DruxtViewComponent, components }) as Component)

let calls: Call[]

/** The results requests, decoded, so a bracketed query reads as it was written. */
const resultRequests = () =>
  requested(calls)
    .map((r) => decodeURIComponent(r))
    .filter((r) => r.includes('/jsonapi/views/'))

/** A view that exposes a filter and two sorts and has a pager, with results that link to a next page. */
const site = (options: Record<string, unknown> = {}) => {
  const config = viewConfig()
  Object.assign(config.data.attributes.display.default.display_options, {
    filters: { title: { id: 'title', exposed: true, expose: { identifier: 'title', label: 'Title' } } },
    sorts: {
      created: { id: 'created', exposed: true, expose: { label: 'Newest' } },
      title: { id: 'title', exposed: true, expose: { label: 'By title' } },
    },
    pager: { type: 'mini', options: { items_per_page: 2, tags: { previous: 'Back', next: 'More' } } },
    ...options,
  })
  const fake = drupal({
    'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
    'GET /jsonapi/view/view': () => json({ data: [config.data] }),
    'GET /jsonapi/views/frontpage/page_1': () => json({
      ...viewResults(),
      links: { next: { href: `${BASE_URL}/jsonapi/views/frontpage/page_1?page=1` } },
    }),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

beforeEach(() => {
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
})

const mount = async (props: Record<string, unknown> = {}, components: Record<string, Component> = {}) => {
  const wrapper = await mountSuspended(view(components), { props: { viewId: 'frontpage', displayId: 'page_1', ...props } })
  await settle()
  return wrapper
}

describe('DruxtView\'s default controls', () => {
  it('renders a form for the exposed filters, and reads the results again when it is submitted', async () => {
    site()
    const wrapper = await mount()

    const form = wrapper.find('form.druxt-view-filters')
    expect(form.find('label span').text()).toBe('Title')
    expect(form.find('input[name="title"]').exists()).toBe(true)

    await form.find('input[name="title"]').setValue('soup')
    // Typing asks Drupal nothing: the form sends on submit.
    expect(resultRequests()).toHaveLength(1)
    await form.trigger('submit')
    await settle()

    expect(resultRequests().at(-1)).toContain('views-filter[title]=soup')
    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:filters')?.at(-1)).toEqual([{ title: 'soup' }])
  })

  it('sends one request when a submitted filter also takes the view back from a later page', async () => {
    site()
    const wrapper = await mount({ page: 1 })
    const before = resultRequests().length
    const form = wrapper.find('form.druxt-view-filters')
    await form.find('input[name="title"]').setValue('soup')
    await form.trigger('submit')
    await settle()
    expect(resultRequests().slice(before)).toEqual(['GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup'])
  })

  // A page's query can hold keys that are nobody's filter, such as a campaign's. Drupal is asked only what the
  // display exposes.
  it('sends Drupal only the filters the display exposes', async () => {
    site()
    await mount({ filters: { title: 'soup', utm_source: 'news' } })
    expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup')
  })

  // The parent owns the state while it binds a model, whether it did from the start or not.
  it('leaves the URL to a parent that binds a model after the view has mounted, and takes it back after', async () => {
    site()
    const router = useRouter()
    const binds = ref(false)
    const filters = ref<unknown>({ title: 'soup' })
    const View = view()
    const wrapper = await mountSuspended(defineComponent(() => () => h(View, {
      viewId: 'frontpage',
      displayId: 'page_1',
      ...(binds.value ? { 'filters': filters.value, 'onUpdate:filters': (value: unknown) => { filters.value = value } } : {}),
    })), { route: '/listing' })
    await settle()
    const submit = async (text: string) => {
      const form = wrapper.find('form.druxt-view-filters')
      await form.find('input[name="title"]').setValue(text)
      await form.trigger('submit')
      await settle()
    }
    await submit('soup')
    await settle(() => expect(router.currentRoute.value.query).toEqual({ 'filter[title]': 'soup' }))

    binds.value = true
    await settle()
    await submit('stew')
    expect(filters.value).toEqual({ title: 'stew' })
    expect(resultRequests().at(-1)).toContain('views-filter[title]=stew')
    expect(router.currentRoute.value.query).toEqual({ 'filter[title]': 'soup' })

    binds.value = false
    await settle()
    await submit('broth')
    await settle(() => expect(router.currentRoute.value.query).toEqual({ 'filter[title]': 'broth' }))
  })

  // As 1.x did for a sort: a `sort` a parent passes, or binds, is sent only when the display exposes it.
  it('sends Drupal only a sort the display exposes', async () => {
    site()
    const wrapper = await mount({ sort: 'nid' })
    expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1')
    await wrapper.setProps({ sort: 'created' })
    await settle(() => expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-sort[sort_by]=created'))
  })

  // 0.26.0: an exposed operator and a grouped filter take values of their own, under the names Drupal reads them by.
  describe('an exposed operator and a grouped filter', () => {
    const filters = {
      title: { id: 'title', exposed: true, expose: { identifier: 'title', label: 'Title', operator_id: 'title_op', use_operator: true } },
      status: { id: 'status', exposed: true, expose: { identifier: 'status', label: 'Status' }, is_grouped: true, group_info: { identifier: 'published' } },
    }

    it('are sent to Drupal with the filter\'s own value', async () => {
      site({ filters })
      await mount({ filters: { title: 'soup', title_op: 'contains', published: '1', utm_source: 'news' } })
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup&views-filter[title_op]=contains&views-filter[published]=1')
    })

    it('gives a grouped filter a control whose value Drupal reads, under the group\'s identifier', async () => {
      site({ filters })
      const wrapper = await mount()
      const form = wrapper.find('form.druxt-view-filters')
      expect(form.findAll('input').map((input) => input.attributes('name'))).toEqual(['title', 'published'])
      await form.find('input[name="published"]').setValue('1')
      await form.trigger('submit')
      await settle(() => expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[published]=1'))
    })

    it('are read from the URL of a page the view is placed on, and kept there when the form is sent', async () => {
      site({ filters })
      const router = useRouter()
      if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing?filter[title]=soup&filter[title_op]=contains&filter[published]=1' })
      await settle()
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup&views-filter[title_op]=contains&views-filter[published]=1')

      const form = wrapper.find('form.druxt-view-filters')
      await form.find('input[name="title"]').setValue('stew')
      await form.trigger('submit')
      await settle(() => expect(router.currentRoute.value.query).toEqual({ 'filter[title]': 'stew', 'filter[title_op]': 'contains', 'filter[published]': '1' }))
    })
  })

  // 0.26.0: a filter with named parts, such as a range, or with several values kept its state in the URL.
  describe('a filter with named parts, and one with several values', () => {
    const filters = {
      difficulty: { id: 'difficulty', exposed: true, expose: { identifier: 'difficulty', label: 'Difficulty' } },
      tags: { id: 'tags', exposed: true, expose: { identifier: 'tags', label: 'Tags' } },
      title: { id: 'title', exposed: true, expose: { identifier: 'title', label: 'Title' } },
    }

    it('are read from the URL of a page the view is placed on, sent to Drupal, and kept when the form is sent', async () => {
      site({ filters })
      const router = useRouter()
      if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing?filter[difficulty][min]=1&filter[difficulty][max]=3&filter[tags][0]=4&filter[tags][1]=5' })
      await settle()
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[difficulty][min]=1&views-filter[difficulty][max]=3&views-filter[tags][0]=4&views-filter[tags][1]=5')
      // The default form has a text input for each filter. It shows nothing for a value that is not text.
      const form = wrapper.find('form.druxt-view-filters')
      expect((form.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('')

      await form.find('input[name="title"]').setValue('soup')
      await form.trigger('submit')
      await settle(() => expect(router.currentRoute.value.query).toEqual({ 'filter[difficulty][min]': '1', 'filter[difficulty][max]': '3', 'filter[tags][0]': '4', 'filter[tags][1]': '5', 'filter[title]': 'soup' }))
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[difficulty][min]=1&views-filter[difficulty][max]=3&views-filter[tags][0]=4&views-filter[tags][1]=5&views-filter[title]=soup')
    })

    it('are written to the URL when a control of the site\'s sets them', async () => {
      site({ filters })
      const router = useRouter()
      if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing?utm_source=mail' })
      await settle()
      wrapper.findComponent(DruxtViewFilters).vm.$emit('update:modelValue', { difficulty: { min: '2' }, tags: ['7', '8'] })
      await settle(() => expect(router.currentRoute.value.query).toEqual({ 'utm_source': 'mail', 'filter[difficulty][min]': '2', 'filter[tags][0]': '7', 'filter[tags][1]': '8' }))
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[difficulty][min]=2&views-filter[tags][0]=7&views-filter[tags][1]=8')
    })
  })

  // A reader who may read a view's results and not the view itself: Drupal answers the configuration with no entity.
  // Nothing in the URL is then known to be the view's own, and 1.x sent none of it.
  it('sends Drupal nothing from the URL when the view\'s configuration cannot be read', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const router = useRouter()
    if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
    await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing?filter[other]=x&sort=title&page=2' })
    await settle()
    expect([...new Set(resultRequests())]).toEqual(['GET /jsonapi/views/frontpage/page_1'])
    expect(router.currentRoute.value.query).toEqual({ 'filter[other]': 'x', 'sort': 'title', 'page': '2' })
  })

  // 1.x sent a parent's filters and sort only when the configuration it had read exposed them.
  it('sends Drupal no filter and no sort of a parent\'s when the view\'s configuration cannot be read', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    await mount({ filters: { utm_source: 'mail', title: 'soup' }, sort: 'title', page: 2 })
    // The page is no name of the view's, and is sent.
    expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1?page=2'])
  })

  // 0.26.0: another display of a view can own another part of the URL, such as another pager's place in `page`.
  describe('a display change, for a view placed on a page', () => {
    /**
     * A view whose `page_2` display has the pager ID 1 and no exposed filter, and whose `page_1` display has the
     * default pager, 0, and the exposed title filter.
     */
    const twoDisplays = () => {
      const config = viewConfig()
      const displays = config.data.attributes.display as Record<string, unknown>
      displays.page_2 = { id: 'page_2', display_plugin: 'page', display_options: { filters: {}, pager: { type: 'full', options: { id: 1, items_per_page: 10 } } } }
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [config.data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
        'GET /jsonapi/views/frontpage/page_2': () => json(viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      const router = useRouter()
      if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
      return router
    }

    // The page of the second pager, spelled with a first page after it. The view reads it, and leaves it as it is.
    it('opens at a page the URL spells with a trailing first page, and does not rewrite it', async () => {
      const router = twoDisplays()
      await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_2' }, route: '/listing?page=0,1,0' })
      await settle()
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_2?page=0,1')
      expect(router.currentRoute.value.query).toEqual({ page: '0,1,0' })
    })

    // Two views on one page write different keys of the URL. A navigation waits on its guards, and the second
    // view's write starts from the first one's, which has not committed yet.
    it('keeps the keys another view wrote in a write that is still held', async () => {
      const router = twoDisplays()
      const View = view()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => [h('div', { class: 'first' }, h(View, { viewId: 'frontpage', displayId: 'page_1' })), h('div', { class: 'second' }, h(View, { viewId: 'frontpage', displayId: 'page_2' }))],
      }), { route: '/listing' })
      await settle(() => expect(wrapper.find('.first form.druxt-view-filters').exists()).toBe(true))

      const held: Array<{ query: Record<string, string> }> = []
      const release: Array<() => void> = []
      const wait = (to: unknown) => new Promise<void>((resolve) => { held.push(to as { query: Record<string, string> }); release.push(resolve) })
      const spies = [vi.spyOn(router, 'replace').mockImplementation(wait as never), vi.spyOn(router, 'push').mockImplementation(wait as never)]
      try {
        await wrapper.find('.first input[name="title"]').setValue('soup')
        await wrapper.find('.first form.druxt-view-filters').trigger('submit')
        await settle(() => expect(held.map((to) => to.query)).toEqual([{ 'filter[title]': 'soup' }]))
        // The second view's pager moves on, in its own place in `page`.
        wrapper.findAllComponents({ name: 'DruxtViewPager' }).at(-1)!.vm.$emit('update:modelValue', 1)
        await settle(() => expect(held.at(-1)!.query).toEqual({ 'filter[title]': 'soup', 'page': '0,1' }))
      } finally {
        spies.forEach((spy) => spy.mockRestore())
        // A write left unsettled would stay the router's newest one, and the next test's view would start from it.
        for (const settled of release) settled()
        await settle()
      }
    })

    it.each([
      ['takes what the new display owns of the URL', {}],
      ['opens at the new display\'s own page in the URL, with the route setting off', { settings: { route: false } }],
    ])('on a change of its display, %s', async (_, props) => {
      const router = twoDisplays()
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', ...props }, route: '/listing?page=3,2' })
      await settle()
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?page=3')

      await wrapper.setProps({ displayId: 'page_2' })
      await settle(() => expect(resultRequests().at(-1)).toContain('/jsonapi/views/frontpage/page_2'))
      await settle()
      // The second pager's page, in its place, and not the first pager's page moved there.
      expect(resultRequests().filter((request) => request.includes('/page_2'))).toEqual(['GET /jsonapi/views/frontpage/page_2?page=0,2'])
      // The URL is read, and left as it was.
      expect(router.currentRoute.value.query).toEqual({ page: '3,2' })
    })
  })

  // Each view has keys of its own in the URL, so a view that becomes another one reads its keys from there.
  describe('a view change, for a view placed on a page', () => {
    const exposing = (name: string) => ({ [name]: { id: name, exposed: true, expose: { identifier: name, label: name } } })

    /** Two views: `frontpage` exposes the title filter, and `recipes` the difficulty filter. */
    const twoViews = () => {
      const config = (viewId: string, filter: string) => {
        const { data } = viewConfig(viewId)
        Object.assign(data.attributes.display.default.display_options, { filters: exposing(filter), pager: { type: 'full', options: { id: viewId === 'recipes' ? 1 : 0, items_per_page: 10 } } })
        return data
      }
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': (call) => json({ data: [call.url.includes('recipes') ? config('recipes', 'difficulty') : config('frontpage', 'title')] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
        'GET /jsonapi/views/recipes/page_1': () => json(viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      const router = useRouter()
      if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
      return router
    }
    const url = '/listing?filter[title]=soup&filter[difficulty]=easy&page=3,2'
    const query = { 'filter[title]': 'soup', 'filter[difficulty]': 'easy', 'page': '3,2' }
    const recipes = () => resultRequests().filter((request) => request.includes('/recipes/'))

    it.each([['as it is', {}], ['with the route setting off', { settings: { route: false } }]])('takes what the new view owns of the URL, %s', async (_, props) => {
      const router = twoViews()
      const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1', ...props }, route: url })
      await settle(() => expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup&page=3'))

      await wrapper.setProps({ viewId: 'recipes' })
      await settle(() => expect(recipes().length).toBeGreaterThan(0))
      await settle()
      expect(recipes()).toEqual(['GET /jsonapi/views/recipes/page_1?views-filter[difficulty]=easy&page=0,2'])
      expect((wrapper.find('input[name="difficulty"]').element as HTMLInputElement).value).toBe('easy')
      // The URL is read, and left as it was.
      expect(router.currentRoute.value.query).toEqual(query)
    })

    it('takes what the new view owns of the URL when another view on the page has read it already', async () => {
      const router = twoViews()
      const View = view()
      const viewId = ref('frontpage')
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => [h('div', { class: 'first' }, h(View, { viewId: viewId.value, displayId: 'page_1' })), h('div', { class: 'second' }, h(View, { viewId: 'recipes', displayId: 'page_1' }))],
      }), { route: url })
      await settle(() => expect(wrapper.find('.first input[name="title"]').exists() && wrapper.find('.second input[name="difficulty"]').exists()).toBe(true))
      viewId.value = 'recipes'
      await settle(() => expect(wrapper.find('.first input[name="difficulty"]').exists()).toBe(true))
      await settle()
      expect((wrapper.find('.first input[name="difficulty"]').element as HTMLInputElement).value).toBe('easy')
      expect(recipes()).toEqual(['GET /jsonapi/views/recipes/page_1?views-filter[difficulty]=easy&page=0,2'])
      expect(router.currentRoute.value.query).toEqual(query)
    })

    it('follows the new view\'s keys after a navigation that changes the view and the URL together', async () => {
      const router = twoViews()
      const View = view()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(View, { viewId: router.currentRoute.value.query['filter[difficulty]'] ? 'recipes' : 'frontpage', displayId: 'page_1' }),
      }), { route: '/listing?filter[title]=soup' })
      await settle(() => expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup'))
      await router.push('/listing?filter[difficulty]=easy')
      await settle(() => expect(wrapper.find('input[name="difficulty"]').exists()).toBe(true))
      await settle()
      expect(recipes()).toEqual(['GET /jsonapi/views/recipes/page_1?views-filter[difficulty]=easy'])
      expect(router.currentRoute.value.query).toEqual({ 'filter[difficulty]': 'easy' })
    })

    it('keeps the filters its parent binds', async () => {
      const router = twoViews()
      const written: unknown[] = []
      const props = { 'viewId': 'frontpage', 'displayId': 'page_1', 'filters': { difficulty: 'hard' }, 'onUpdate:filters': (value: unknown) => written.push(value) }
      const wrapper = await mountSuspended(view(), { props, route: url })
      await settle()
      await wrapper.setProps({ viewId: 'recipes' })
      await settle(() => expect(recipes().length).toBeGreaterThan(0))
      await settle()
      expect(recipes()).toEqual(['GET /jsonapi/views/recipes/page_1?views-filter[difficulty]=hard'])
      expect(written).toEqual([])
      expect(router.currentRoute.value.query).toEqual(query)
    })
  })

  // 1.x bound each filter's control to the model, so one shown later had its value.
  describe('a filter the form shows after it has mounted', () => {
    const filters = {
      title: { id: 'title', exposed: true, expose: { identifier: 'title', label: 'Title' } },
      category: { id: 'category', exposed: true, expose: { identifier: 'category', label: 'Category' } },
    }

    it('starts from the value the model has for it, and leaves what is typed in the others', async () => {
      const title = { id: 'title', identifier: 'title', label: 'Title' }
      const category = { id: 'category', identifier: 'category', label: 'Category' }
      const wrapper = await mountSuspended(DruxtViewFilters, { props: { filters: [title], modelValue: { title: 'soup', category: 'pasta' } } })
      await wrapper.find('input[name="title"]').setValue('stew')
      await wrapper.setProps({ filters: [title, category] })
      expect(wrapper.findAll('input').map((input) => (input.element as HTMLInputElement).value)).toEqual(['stew', 'pasta'])

      await wrapper.find('form').trigger('submit')
      expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual([{ title: 'stew', category: 'pasta' }])
    })

    it('keeps a parent\'s value for a filter that a change of display exposes', async () => {
      const config = viewConfig()
      const displays = config.data.attributes.display as Record<string, unknown>
      Object.assign(config.data.attributes.display.default.display_options, { filters: { title: filters.title } })
      displays.page_2 = { id: 'page_2', display_options: { filters } }
      const fake = drupal({
        'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
        'GET /jsonapi/view/view': () => json({ data: [config.data] }),
        'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
        'GET /jsonapi/views/frontpage/page_2': () => json(viewResults()),
      })
      calls = fake.calls
      vi.stubGlobal('fetch', fake.fetch)
      const wrapper = await mount({ filters: { title: 'soup', category: 'pasta' } })
      expect(wrapper.find('input[name="category"]').exists()).toBe(false)
      await wrapper.setProps({ displayId: 'page_2' })
      await settle(() => expect(wrapper.find('input[name="category"]').exists()).toBe(true))
      await wrapper.find('form').trigger('submit')
      expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:filters')?.at(-1)).toEqual([{ title: 'soup', category: 'pasta' }])
    })
  })

  it('clears a filter when its input is emptied', async () => {
    site()
    const wrapper = await mount({ filters: { title: 'soup' } })
    const form = wrapper.find('form.druxt-view-filters')
    expect((form.find('input[name="title"]').element as HTMLInputElement).value).toBe('soup')

    await form.find('input[name="title"]').setValue('')
    await form.trigger('submit')
    await settle()

    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:filters')?.at(-1)).toEqual([{}])
  })

  it('renders a button for each exposed sort, marks the one in use, and sorts by it', async () => {
    site()
    const wrapper = await mount()

    const buttons = wrapper.findAll('ul.druxt-view-sorts button')
    expect(buttons.map((button) => button.text())).toEqual(['Newest', 'By title'])
    await buttons[1]!.trigger('click')
    await settle()

    expect(resultRequests().at(-1)).toContain('views-sort[sort_by]=title')
    expect(wrapper.findAll('ul.druxt-view-sorts button').map((button) => button.attributes('aria-pressed'))).toEqual(['false', 'true'])
  })

  // 1.x rendered the label the view's exposed form gives its sorts. It is the list's label here.
  it('labels the sorts with the label the display\'s exposed form gives them', async () => {
    site({ exposed_form: { type: 'basic', options: { exposed_sorts_label: 'Order by' } } })
    const wrapper = await mount()
    expect(wrapper.find('ul.druxt-view-sorts').attributes('aria-label')).toBe('Order by')
  })

  // The sort is the view's own key of the URL. A sort control adds a history entry, as the pager does.
  it('writes a new sort to the URL of a page the view is placed on, and adds a history entry for it', async () => {
    site()
    const router = useRouter()
    if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
    const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing?utm_source=mail' })
    await settle()
    const push = vi.spyOn(router, 'push')
    const replace = vi.spyOn(router, 'replace')
    try {
      await wrapper.findAll('ul.druxt-view-sorts button')[1]!.trigger('click')
      await settle(() => expect(router.currentRoute.value.query).toEqual({ utm_source: 'mail', sort: 'title' }))
      expect(push).toHaveBeenCalledTimes(1)
      expect(replace).not.toHaveBeenCalled()
      expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-sort[sort_by]=title')
    } finally {
      push.mockRestore()
      replace.mockRestore()
    }
  })

  // A link has a URL, so a crawler finds the next page, and a visitor can open it in a new tab.
  it('renders the pager as links when the view is given its pages\' URLs, and still pages without a reload', async () => {
    site()
    const wrapper = await mount({ page: 1, pageUrl: (page: number) => `/recipes${page ? `?page=${page}` : ''}` })
    const links = wrapper.findAll('nav.druxt-view-pager a')
    expect(links.map((link) => [link.attributes('rel'), link.attributes('href'), link.text()])).toEqual([['prev', '/recipes', 'Back'], ['next', '/recipes?page=2', 'More']])
    expect(wrapper.find('nav.druxt-view-pager button').exists()).toBe(false)

    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    links[1]!.element.dispatchEvent(click)
    await settle()
    expect(click.defaultPrevented).toBe(true)
    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([2])

    // A click meant for the browser, such as one that opens a new tab, is left to it: the page in this tab stays.
    const pages = wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')!.length
    const modified = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    wrapper.findAll('nav.druxt-view-pager a')[0]!.element.dispatchEvent(modified)
    expect(modified.defaultPrevented).toBe(false)
    await settle()
    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')).toHaveLength(pages)
  })

  // As on a static build, where only the first page was generated, or when Drupal is down.
  it('keeps the rows and the page when the next page cannot be read', async () => {
    site()
    const config = viewConfig()
    Object.assign(config.data.attributes.display.default.display_options, { pager: { type: 'mini', options: { items_per_page: 2 } } })
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [config.data] }),
      'GET /jsonapi/views/frontpage/page_1': (call) => call.url.includes('page=1')
        ? json({ errors: [{ status: '404', title: 'Not Found' }] }, 404)
        : json({ ...viewResults(), links: { next: { href: `${BASE_URL}/jsonapi/views/frontpage/page_1?page=1` } } }),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const wrapper = await mount()
    const before = wrapper.html()
    expect(before).toContain('druxt-view-pager')

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await wrapper.find('nav.druxt-view-pager [rel="next"]').trigger('click')
      await settle()
      expect(resultRequests().at(-1)).toContain('page=1')
      expect(wrapper.html()).toBe(before)
      expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([0])
      // In development the console says which page could not be read, and which one stays.
      const said = warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes('DruxtView could not read page'))
      expect(said).toEqual(['[druxt] DruxtView could not read page 1 of frontpage, so it keeps page 0.'])
    } finally {
      warn.mockRestore()
    }
  })

  // The view writes its own page to the URL here. The failed read can end before the click's navigation does.
  it.each([
    ['cannot be read', 404, ['push /listing?page=1', 'replace /listing']],
    ['is read', 200, ['push /listing?page=1']],
  ])('adds one history entry for a pager click on a placed view, when the page %s before the navigation ends', async (_, status, expected) => {
    site()
    const router = useRouter()
    if (!router.hasRoute('test-listing')) router.addRoute({ name: 'test-listing', path: '/listing', component: { render: () => null } })
    const wrapper = await mountSuspended(view(), { props: { viewId: 'frontpage', displayId: 'page_1' }, route: '/listing' })
    await settle()
    if (status !== 200) vi.stubGlobal('fetch', async () => json({ errors: [{ status: String(status) }] }, status))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { history } = router.options
    const entries: string[] = []
    const spies = [
      vi.spyOn(history, 'push').mockImplementation((to) => { entries.push(`push ${to}`) }),
      vi.spyOn(history, 'replace').mockImplementation((to) => { entries.push(`replace ${to}`) }),
    ]
    const remove = router.beforeEach(() => new Promise<void>((resolve) => { setTimeout(resolve, 20) }))
    try {
      await wrapper.find('nav.druxt-view-pager [rel="next"]').trigger('click')
      await settle(() => expect(entries).toEqual(expected))
      await settle()
      expect(entries).toEqual(expected)
    } finally {
      remove()
      for (const spy of [warn, ...spies]) spy.mockRestore()
    }
  })

  // A static site has no Drupal at all: the view's own config cannot be read again either, nor the JSON:API index.
  it('keeps the rows and the page when nothing can be read after the first render', async () => {
    const config = viewConfig()
    Object.assign(config.data.attributes.display.default.display_options, { pager: { type: 'mini', options: { items_per_page: 2 } } })
    let down = false
    const gone = () => json({ errors: [{ status: '404', title: 'Not Found' }] }, 404)
    const fake = drupal({
      'GET /jsonapi': () => down ? gone() : json(index('', ['view--view', 'node--article', 'user--user'])),
      'GET /jsonapi/view/view': () => down ? gone() : json({ data: [config.data] }),
      'GET /jsonapi/views/frontpage/page_1': () => down ? gone() : json({ ...viewResults(), links: { next: { href: `${BASE_URL}/jsonapi/views/frontpage/page_1?page=1` } } }),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const wrapper = await mount()
    const before = wrapper.html()
    expect(before).toContain('druxt-view-pager')

    down = true
    // The client reads the index and the configuration again. A clear of the views store would drop the rows.
    useNuxtApp().$druxt.clearCache()
    await wrapper.find('nav.druxt-view-pager [rel="next"]').trigger('click')
    await settle()
    expect(wrapper.html()).toBe(before)
    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([0])
  })

  it('renders a pager with the view\'s labels, and pages forward and back', async () => {
    site()
    const wrapper = await mount()

    // The first page has no previous button.
    expect(wrapper.findAll('nav.druxt-view-pager [rel]').map((control) => control.text())).toEqual(['More'])
    await wrapper.find('nav.druxt-view-pager [rel="next"]').trigger('click')
    await settle()
    expect(resultRequests().at(-1)).toContain('page=1')
    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([1])

    expect(wrapper.findAll('nav.druxt-view-pager [rel]').map((control) => control.text())).toEqual(['Back', 'More'])
    await wrapper.find('nav.druxt-view-pager [rel="prev"]').trigger('click')
    await settle()
    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([0])
  })

  // A shared link to a page the listing no longer has. 1.x rendered the pager with no rows, so a reader could go back.
  it('keeps the pager on a page past the last, with no rows and nothing else to show', async () => {
    const config = viewConfig()
    config.data.attributes.display.default.display_options = { row: { type: 'entity:node' }, pager: { type: 'mini', options: { items_per_page: 2, tags: { previous: 'Back' } } } } as never
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [config.data] }),
      'GET /jsonapi/views/frontpage/page_1': (call) => (call.url.includes('page=') ? json({ data: [], meta: { count: 0 }, links: {} }) : json(viewResults())),
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
    const wrapper = await mount({ page: 9 })
    expect(resultRequests().at(-1)).toContain('page=9')
    expect(wrapper.findAll('nav.druxt-view-pager [rel]').map((control) => [control.attributes('rel'), control.text()])).toEqual([['prev', 'Back']])

    await wrapper.find('nav.druxt-view-pager [rel="prev"]').trigger('click')
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([8]))
  })

  it('goes back to the first page when a filter or the sort changes', async () => {
    site()
    const wrapper = await mount({ page: 3 })

    await wrapper.findAll('ul.druxt-view-sorts button')[0]!.trigger('click')
    await settle()

    expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([0])
    expect(resultRequests().at(-1)).not.toContain('page=3')
  })

  // 1.x set the page with the filter. Here the page model follows once the rows are in.
  describe('a second filter change made before the first one\'s rows arrive', () => {
    const twoChanges = async (second: Record<string, unknown>) => {
      site()
      const wrapper = await mount({ filters: {}, page: 3 })
      let release: () => void = () => {}
      const answer = globalThis.fetch
      vi.stubGlobal('fetch', (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = decodeURIComponent(String(input instanceof Request ? input.url : input))
        if (url.includes('=slow')) await new Promise<void>((resolve) => { release = resolve })
        return answer(input, init)
      }) as typeof fetch)
      const before = resultRequests().length
      await wrapper.setProps({ filters: { title: 'slow' } })
      await settle()
      await wrapper.setProps(second)
      await settle(() => expect(resultRequests().some((request) => request.includes('=fast'))).toBe(true))
      release()
      await settle()
      return { wrapper, requests: resultRequests().slice(before).filter((request) => request.includes('=fast')) }
    }

    it('goes back to the first page too', async () => {
      const { wrapper, requests } = await twoChanges({ filters: { title: 'fast' } })
      expect(requests).toEqual(['GET /jsonapi/views/frontpage/page_1?views-filter[title]=fast'])
      expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([0])
    })

    it('keeps a page the parent sets with it', async () => {
      const { requests } = await twoChanges({ filters: { title: 'fast' }, page: 2 })
      expect(requests).toEqual(['GET /jsonapi/views/frontpage/page_1?views-filter[title]=fast&page=2'])
    })
  })

  it('renders no control a display does not have', async () => {
    site({ filters: {}, sorts: {}, pager: { type: 'none' } })
    const wrapper = await mount()

    expect(wrapper.find('form.druxt-view-filters').exists()).toBe(false)
    expect(wrapper.find('ul.druxt-view-sorts').exists()).toBe(false)
    expect(wrapper.find('nav.druxt-view-pager').exists()).toBe(false)
  })

  it('gives a wrapper each control as a slot, and the rows alone as results', async () => {
    site()
    const DruxtViewFrontpage = defineComponent({
      props: druxtViewProps,
      setup: (_props, { slots }) => () => h('section', [
        h('aside', [slots.filters?.(), slots.sorts?.()]),
        h('main', slots.results?.()),
        h('footer', slots.pager?.()),
      ]),
    })
    const wrapper = await mount({}, { DruxtViewFrontpage })

    expect(wrapper.find('aside form.druxt-view-filters').exists()).toBe(true)
    expect(wrapper.find('aside ul.druxt-view-sorts').exists()).toBe(true)
    expect(wrapper.find('footer nav.druxt-view-pager').exists()).toBe(true)
    expect(wrapper.find('main form').exists()).toBe(false)
  })
})

// 1.x's pager link had no click handler of its own, so the browser opened it as the visitor asked.
describe('DruxtViewPager', () => {
  it('leaves the page as it is when its link is opened in a new tab', async () => {
    const changed: unknown[] = []
    const wrapper = await mountSuspended(DruxtViewPager as Component, { props: {
      'modelValue': 0,
      'hasNext': true,
      'labels': { next: 'Next' },
      'label': 'Pages',
      'pageUrl': (page: number) => `/list?page=${page}`,
      'onUpdate:modelValue': (page: unknown) => changed.push(page),
    } })
    /** Clicks the link, and tells whether the pager kept the browser from following it. */
    const click = (init: MouseEventInit) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init })
      wrapper.find('a[rel="next"]').element.dispatchEvent(event)
      return event.defaultPrevented
    }
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) expect(click(init), JSON.stringify(init)).toBe(false)
    expect(changed).toEqual([])
    // A plain click changes the page in place.
    expect(click({})).toBe(true)
    expect(changed).toEqual([1])
  })
})

// An exposed filter's identifier is the view's own name in Drupal. It can be one every object inherits a member for,
// such as `constructor`. The form can hold no text under `__proto__` or `hasOwnProperty`, so it shows no input for
// either.
describe.each(INHERITED_KEYS)('DruxtViewFilters, with a filter named %s', (name) => {
  const shown = !UNKEPT_KEYS.includes(name)

  it('starts that filter empty, and sends what is typed in it', async () => {
    const sent: unknown[] = []
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(DruxtViewFilters, {
        'filters': [{ id: name, identifier: name, label: 'Named' }, { id: 'title', identifier: 'title', label: 'Title' }],
        'modelValue': { title: 'soup' },
        'onUpdate:modelValue': (value: unknown) => sent.push(value),
      }),
    }))
    expect(wrapper.findAll('label span').map((label) => label.text())).toEqual(shown ? ['Named', 'Title'] : ['Title'])
    expect(wrapper.findAll('input').map((input) => (input.element as HTMLInputElement).value)).toEqual(shown ? ['', 'soup'] : ['soup'])

    if (shown) await wrapper.find(`input[name="${name}"]`).setValue('easy')
    await wrapper.find('form').trigger('submit')
    expect(sent).toHaveLength(1)
    expect(Object.entries(sent[0] as object)).toEqual(shown ? [['title', 'soup'], [name, 'easy']] : [['title', 'soup']])
    expect(Object.getPrototypeOf(sent[0])).toBe(Object.prototype)
  })
})
