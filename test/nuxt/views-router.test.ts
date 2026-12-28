import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { Component } from 'vue'
import { useRouter } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import DruxtRouterView from '../../packages/views/src/runtime/components/DruxtRouterView'
import { BASE_URL, drupal, index, json, requested, viewConfig, viewResults } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

let calls: Call[]

/** The results requests, decoded, so a bracketed query reads as it was written. */
const resultRequests = () =>
  requested(calls)
    .map((r) => decodeURIComponent(r))
    .filter((r) => r.includes('/jsonapi/views/'))

/** The route DruxtRouter hands its wrapper for a Drupal Views page. */
const route = () => ({ component: 'druxt-view', label: 'Recipes', props: { displayId: 'page_1', type: 'view--view', uuid: 'view-uuid', viewId: 'frontpage' } })

beforeEach(async () => {
  const config = viewConfig()
  Object.assign(config.data.attributes.display.default.display_options, {
    filters: { title: { id: 'title', exposed: true, expose: { identifier: 'title', label: 'Title' } } },
    pager: { type: 'mini', options: { items_per_page: 2, tags: { previous: 'Back', next: 'More' } } },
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
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
  await useRouter().push('/')
})

afterEach(() => vi.unstubAllGlobals())

describe('DruxtRouterView', () => {
  it('renders the view a Drupal Views page route names', async () => {
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' } })
    await settle()
    expect(wrapper.findComponent({ name: 'DruxtView' }).props()).toMatchObject({ viewId: 'frontpage', displayId: 'page_1' })
    expect(resultRequests()).toEqual(['GET /jsonapi/views/frontpage/page_1'])
  })

  // The listing has a URL of its own, so a reload or a shared link shows the same page of it.
  it('reads the filter and the page from the URL, and writes a new page back to it', async () => {
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' }, route: '/?title=soup&page=1' })
    await settle()
    expect(resultRequests().at(-1)).toBe('GET /jsonapi/views/frontpage/page_1?views-filter[title]=soup&page=1')

    wrapper.findComponent({ name: 'DruxtView' }).vm.$emit('update:page', 2)
    await settle()
    expect(useRouter().currentRoute.value.query).toEqual({ title: 'soup', page: '2' })

    wrapper.findComponent({ name: 'DruxtView' }).vm.$emit('update:filters', { title: 'stew' })
    await settle()
    expect(useRouter().currentRoute.value.query).toEqual({ title: 'stew' })
  })

  // As 1.x wrote a view's URL: a filter change replaces the history entry, the pager and the sort add one, and the
  // hash stays.
  it('replaces the history entry for a filter, adds one for a page or a sort, and keeps the hash', async () => {
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' }, route: '/?title=soup#list' })
    await settle()
    const router = useRouter()
    const replace = vi.spyOn(router, 'replace')
    const push = vi.spyOn(router, 'push')
    try {
      wrapper.findComponent({ name: 'DruxtView' }).vm.$emit('update:filters', { title: 'stew' })
      await settle(() => expect(router.currentRoute.value.fullPath).toBe('/?title=stew#list'))
      expect(replace).toHaveBeenCalledTimes(1)
      expect(push).not.toHaveBeenCalled()

      wrapper.findComponent({ name: 'DruxtView' }).vm.$emit('update:page', 2)
      await settle(() => expect(router.currentRoute.value.fullPath).toBe('/?title=stew&page=2#list'))
      wrapper.findComponent({ name: 'DruxtView' }).vm.$emit('update:sort', 'created')
      await settle(() => expect(router.currentRoute.value.fullPath).toBe('/?title=stew&sort_by=created#list'))
      expect(push).toHaveBeenCalledTimes(2)
      expect(replace).toHaveBeenCalledTimes(1)
      // The pager's links name the hash too.
      expect(wrapper.find('nav.druxt-view-pager a[rel="next"]').attributes('href')).toBe('/?title=stew&sort_by=created&page=1#list')
    } finally {
      replace.mockRestore()
      push.mockRestore()
    }
  })

  // A flag, an empty value and a repeated key are nobody's filter, and stay as the link wrote them, as on 1.x.
  it('keeps a flag and a repeated key of the URL when the page or a filter changes, in the pager\'s links too', async () => {
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' }, route: '/?title=soup&preview&campaign=a&campaign=b' })
    await settle()
    const router = useRouter()
    const shown = wrapper.findComponent({ name: 'DruxtView' })
    expect((shown.props('pageUrl') as (page: number) => string)(1)).toBe('/?title=soup&preview&campaign=a&campaign=b&page=1')

    shown.vm.$emit('update:page', 1)
    await settle()
    expect(router.currentRoute.value.query).toEqual({ title: 'soup', preview: null, campaign: ['a', 'b'], page: '1' })

    shown.vm.$emit('update:filters', { title: 'stew', campaign: 'a' })
    await settle()
    expect(router.currentRoute.value.query).toEqual({ title: 'stew', preview: null, campaign: ['a', 'b'] })
  })

  // A navigation waits on its guards. As on 1.x, a change made meanwhile starts from the one that waits.
  it('keeps a filter whose navigation has not committed when the sort changes', async () => {
    const router = useRouter()
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' }, route: '/?title=soup' })
    await settle()
    const held: Array<() => void> = []
    const remove = router.beforeEach(() => new Promise<void>((resolve) => { held.push(resolve) }))
    try {
      const shown = wrapper.findComponent({ name: 'DruxtView' })
      shown.vm.$emit('update:filters', { title: 'stew' })
      await settle()
      expect(shown.props('filters')).toEqual({ title: 'stew' })
      shown.vm.$emit('update:sort', 'created')
      await settle()
      for (const release of held) release()
      await settle()
    } finally {
      remove()
    }
    expect(router.currentRoute.value.query).toEqual({ title: 'stew', sort_by: 'created' })
  })

  it('goes back to the URL\'s filter when a guard refuses the change', async () => {
    const router = useRouter()
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' }, route: '/?title=soup' })
    await settle()
    const remove = router.beforeEach(() => false)
    try {
      const shown = wrapper.findComponent({ name: 'DruxtView' })
      shown.vm.$emit('update:filters', { title: 'stew' })
      await settle()
      expect(shown.props('filters')).toEqual({ title: 'soup' })
    } finally {
      remove()
    }
    expect(router.currentRoute.value.query).toEqual({ title: 'soup' })
  })

  it('gives the pager links that keep the filters and carry the page', async () => {
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: route(), path: '/recipes' }, route: '/?title=soup' })
    await settle()
    expect(wrapper.find('nav.druxt-view-pager a[rel="next"]').attributes('href')).toBe('/?title=soup&page=1')
  })

  it('renders nothing for a route that names no view', async () => {
    const wrapper = await mountSuspended(DruxtRouterView as Component, { props: { route: { component: 'druxt-view', props: {} }, path: '/recipes' } })
    await settle()
    expect(wrapper.findComponent({ name: 'DruxtView' }).exists()).toBe(false)
    expect(resultRequests()).toEqual([])
  })
})
