import { computed, nextTick, shallowRef, watch } from 'vue'
import type { ComputedRef } from 'vue'
import { useRoute, useRouter } from '#imports'
import type { LocationQuery, LocationQueryRaw, Router } from 'vue-router'
import type { DruxtViewFilterValue, DruxtViewPage, DruxtViewPageState } from '../types'
import { viewPageChange, viewPageState } from '../page-state'

// The newest URL write of each router's views that has not ended.
const writes = new WeakMap<Router, Promise<unknown>>()

/**
 * Notes a view's URL write, for a view that has to wait for it.
 *
 * @param router - The app's router.
 * @param write - The write's navigation.
 * @returns The navigation.
 */
export const trackWrite = <T>(router: Router, write: Promise<T>): Promise<T> => {
  const done = () => { if (writes.get(router) === ended) writes.delete(router) }
  const ended: Promise<void> = write.then(done, done)
  writes.set(router, ended)
  return write
}

// Whether a view is going back to the page it has on screen, as the models it writes in that moment are read.
let goingBack = false

/**
 * Takes a view back to the page on screen when another page could not be read.
 *
 * A read can fail before the navigation to its page has ended. Going back at once would cancel that navigation, so
 * this waits for it: the visitor's click adds its history entry, and going back replaces that entry.
 *
 * @param router - The app's router.
 * @param back - Sets the page model. It is called once no URL write is out.
 */
export const goBack = async (router: Router, back: () => void): Promise<void> => {
  while (writes.has(router)) await writes.get(router)
  goingBack = true
  try {
    back()
  } finally {
    goingBack = false
  }
}

/** A view's own route: the state its URL holds, and the props that keep DruxtView and the URL in step. */
export interface DruxtViewPageRoute {
  /** The arguments, the exposed filters, the sort and the page. */
  state: ComputedRef<DruxtViewPageState>
  /** The props that bind DruxtView's named models to the URL, with the pager's links. */
  bound: () => Record<string, unknown>
}

/**
 * Keeps the exposed state of a view's own route in the URL's query, for the route components of `druxt.views.pages`
 * and of a Drupal Views page.
 *
 * A navigation waits on its guards, so the route still has the query from before it. A change made in that time
 * starts from the query the navigation goes to, as on 1.x, and the change before it stays.
 *
 * A filter change replaces the history entry, and the pager and the sorts add one, as on 1.x: the back button then
 * returns to the page of results before, and not to each filter value in turn. The hash stays. A page that could not be
 * read adds no entry of its own for going back: see `goBack()`.
 *
 * @param page - Gets the route's view.
 * @returns The state, and the props for DruxtView.
 */
export const useViewPageRoute = (page: () => DruxtViewPage): DruxtViewPageRoute => {
  const route = useRoute()
  const router = useRouter()

  // The query of the newest change whose navigation has not committed.
  const pending = shallowRef<LocationQueryRaw>()
  // A navigation that commits, this route's or another, ends the wait.
  watch(() => route.fullPath, () => { pending.value = undefined }, { flush: 'sync' })
  const query = (): LocationQuery => (pending.value || route.query) as LocationQuery
  const state = computed(() => viewPageState(page(), route.params, query()))

  const change = (next: Partial<DruxtViewPageState>): LocationQueryRaw => viewPageChange(query(), { ...state.value, ...next })
  const write = async (next: Partial<DruxtViewPageState>, replace: boolean): Promise<void> => {
    const to = change(next)
    pending.value = to
    try {
      await router[replace ? 'replace' : 'push']({ path: route.path, hash: route.hash, query: to })
      // The route follows a navigation that committed by the next tick.
      await nextTick()
    } finally {
      // A navigation that a guard refused leaves the URL as it was, and the view goes back to it.
      if (pending.value === to) pending.value = undefined
    }
  }

  const go = (next: Partial<DruxtViewPageState>, replace = false): Promise<void> => trackWrite(router, write(next, replace))

  return {
    state,
    bound: () => ({
      'filters': state.value.filters,
      'sort': state.value.sort,
      'page': state.value.page,
      // The pager's links: the same path and filters, with the page.
      'pageUrl': (to: number) => router.resolve({ path: route.path, hash: route.hash, query: change({ page: to }) }).href,
      'onUpdate:filters': (filters: Record<string, DruxtViewFilterValue> | undefined) => go({ filters: filters || {}, page: 0 }, true),
      'onUpdate:sort': (sort: string | undefined) => go({ sort, page: 0 }),
      'onUpdate:page': (next: number | undefined) => go({ page: next || 0 }, goingBack),
    }),
  }
}
