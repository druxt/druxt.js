import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { useRouter } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import DruxtView from '../../packages/views/src/runtime/components/DruxtView'
import DruxtViewPage from '../../packages/views/src/runtime/pages/DruxtViewPage'
import { drupal, index, json, requested, viewConfig, viewResults } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

let calls: Call[]

/** The results requests, decoded, so a bracketed query reads as it was written. */
const resultRequests = () =>
  requested(calls)
    .map((r) => decodeURIComponent(r))
    .filter((r) => r.includes('/jsonapi/views/'))

beforeAll(() => {
  const router = useRouter()
  router.addRoute({ name: 'test-view-page', path: '/listing/:tag?', component: DruxtViewPage, meta: { druxtView: { viewId: 'frontpage', displayId: 'page_1', arguments: ['tag'] } } })
  router.addRoute({ name: 'test-view-page-plain', path: '/plain', component: DruxtViewPage, meta: { druxtView: { viewId: 'frontpage', displayId: 'page_1', query: false } } })
})

beforeEach(() => {
  // The display exposes the sort the tests pass. A sort it does not expose is never sent.
  const config = viewConfig()
  Object.assign(config.data.attributes.display.default.display_options, { sorts: { created: { id: 'created', exposed: true } } })
  const fake = drupal({
    'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
    'GET /jsonapi/view/view': () => json({ data: [config.data] }),
    'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
  useDruxtViewsStore().flushResults()
  useDruxtStore().clearCache()
})

describe('DruxtViewPage', () => {
  it('renders the route\'s view, with the path parameter as its argument and the query as its exposed state', async () => {
    const wrapper = await mountSuspended(DruxtViewPage, { route: '/listing/pasta?title=soup&sort_by=created&page=2' })
    await settle()

    expect(wrapper.findComponent(DruxtView).props()).toMatchObject({
      viewId: 'frontpage',
      displayId: 'page_1',
      arguments: ['pasta'],
      filters: { title: 'soup' },
      sort: 'created',
      page: 2,
    })
    const request = resultRequests()[0]!
    expect(request).toContain('views-argument[0]=pasta')
    expect(request).toContain('views-filter[title]=soup')
    expect(request).toContain('views-sort[sort_by]=created')
    expect(request).toContain('page=2')
  })

  it('writes a new page to the URL, and a new filter goes back to the first page', async () => {
    const wrapper = await mountSuspended(DruxtViewPage, { route: '/listing/pasta?title=soup&page=2' })
    await settle()
    const router = useRouter()

    wrapper.findComponent(DruxtView).vm.$emit('update:page', 3)
    await settle()
    expect(router.currentRoute.value.fullPath).toBe('/listing/pasta?title=soup&page=3')

    wrapper.findComponent(DruxtView).vm.$emit('update:filters', { title: 'stew' })
    await settle()
    expect(router.currentRoute.value.fullPath).toBe('/listing/pasta?title=stew')
  })

  // As 1.x wrote a view's URL: a filter change replaces the history entry, the pager and the sort add one, and the
  // hash stays.
  it('replaces the history entry for a filter, adds one for a page or a sort, and keeps the hash', async () => {
    const wrapper = await mountSuspended(DruxtViewPage, { route: '/listing/pasta?title=soup#list' })
    await settle()
    const router = useRouter()
    const replace = vi.spyOn(router, 'replace')
    const push = vi.spyOn(router, 'push')
    try {
      wrapper.findComponent(DruxtView).vm.$emit('update:filters', { title: 'stew' })
      await settle(() => expect(router.currentRoute.value.fullPath).toBe('/listing/pasta?title=stew#list'))
      expect(replace).toHaveBeenCalledTimes(1)
      expect(push).not.toHaveBeenCalled()

      wrapper.findComponent(DruxtView).vm.$emit('update:page', 2)
      await settle(() => expect(router.currentRoute.value.fullPath).toBe('/listing/pasta?title=stew&page=2#list'))
      wrapper.findComponent(DruxtView).vm.$emit('update:sort', 'created')
      await settle(() => expect(router.currentRoute.value.fullPath).toBe('/listing/pasta?title=stew&sort_by=created#list'))
      expect(push).toHaveBeenCalledTimes(2)
      expect(replace).toHaveBeenCalledTimes(1)
    } finally {
      replace.mockRestore()
      push.mockRestore()
    }
  })

  it('keeps the state out of the URL for a page with query off', async () => {
    const wrapper = await mountSuspended(DruxtViewPage, { route: '/plain?title=soup&page=2' })
    await settle()

    const props = wrapper.findComponent(DruxtView).props()
    expect(props.filters).toBeUndefined()
    expect(props.page).toBeUndefined()
    expect(resultRequests()[0]).not.toContain('views-filter')
  })
})
