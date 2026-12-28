import { computed, nextTick, shallowRef, watch } from 'vue'
import type { ComputedRef } from 'vue'
import { useRoute, useRouter } from '#imports'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { DruxtViewFilterValue, DruxtViewPage, DruxtViewPageState } from '../types'
import { viewPageChange, viewPageState } from '../page-state'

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
 * returns to the page of results before, and not to each filter value in turn. The hash stays.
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
  const go = async (next: Partial<DruxtViewPageState>, replace = false): Promise<void> => {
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
      'onUpdate:page': (next: number | undefined) => go({ page: next || 0 }),
    }),
  }
}
