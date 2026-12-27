import { computed, defineComponent, h, reactive } from 'vue'
import { useRoute, useRouter } from '#imports'
import DruxtView from '../components/DruxtView'
import type { DruxtViewFilterValue, DruxtViewPage } from '../types'
import { viewPageQuery, viewPageState } from '../page-state'

/**
 * The page of a `druxt.views.pages` route.
 *
 * It renders the route's view with the path parameters as its arguments. The exposed filters, the sort and the page
 * are read from the URL's query and written back to it, so a filtered or paged listing has a URL of its own. A change
 * to the filters or the sort goes back to the first page, as Drupal's own view pages do.
 */
export default defineComponent({
  name: 'DruxtViewPage',
  setup() {
    const route = useRoute()
    const router = useRouter()
    const page = computed(() => route.meta.druxtView as DruxtViewPage)
    const state = computed(() => viewPageState(page.value, route.params, route.query))

    // A page with `query: false` keeps the view's state itself. It binds the view's models, so the view does not put
    // them in the URL either, as a view placed on a page of the site's own does.
    const local = reactive<{ filters?: Record<string, DruxtViewFilterValue>, sort?: string, page?: number }>({})

    // The query is replaced whole, so a filter that was cleared leaves the URL. The hash stays. A filter change
    // replaces the history entry, and the pager and the sorts add one, as on 1.x: the back button then returns to the
    // page of results before, and not to each filter value in turn.
    const go = (next: Parameters<typeof viewPageQuery>[0], replace = false) => router[replace ? 'replace' : 'push']({ path: route.path, hash: route.hash, query: viewPageQuery(next) })

    return () => {
      const synced = page.value.query !== false
      return h(DruxtView, {
        viewId: page.value.viewId,
        displayId: page.value.displayId || 'default',
        arguments: state.value.arguments,
        ...(synced
          ? {
              'filters': state.value.filters,
              'sort': state.value.sort,
              'page': state.value.page,
              // The pager's links: the same path and filters, with the page.
              'pageUrl': (to: number) => router.resolve({ path: route.path, hash: route.hash, query: viewPageQuery({ filters: state.value.filters, sort: state.value.sort, page: to }) }).href,
              'onUpdate:filters': (filters: Record<string, DruxtViewFilterValue> | undefined) => go({ filters: filters || {}, sort: state.value.sort, page: 0 }, true),
              'onUpdate:sort': (sort: string | undefined) => go({ filters: state.value.filters, sort, page: 0 }),
              'onUpdate:page': (next: number | undefined) => go({ filters: state.value.filters, sort: state.value.sort, page: next || 0 }),
            }
          : {
              'filters': local.filters,
              'sort': local.sort,
              'page': local.page,
              'onUpdate:filters': (filters: Record<string, DruxtViewFilterValue> | undefined) => { local.filters = filters },
              'onUpdate:sort': (sort: string | undefined) => { local.sort = sort },
              'onUpdate:page': (next: number | undefined) => { local.page = next },
            }),
      })
    }
  },
})
