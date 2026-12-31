import { computed, defineComponent, h, reactive } from 'vue'
import { useRoute } from '#imports'
import DruxtView from '../components/DruxtView'
import type { DruxtViewFilterValue, DruxtViewPage } from '../types'
import { useViewPageRoute } from '../utils/page'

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
    const page = computed(() => route.meta.druxtView as DruxtViewPage)
    const { state, bound } = useViewPageRoute(() => page.value)

    // A page with `query: false` keeps the view's state itself. It binds the view's models, so the view does not put
    // them in the URL either, as a view placed on a page of the site's own does.
    const local = reactive<{ filters?: Record<string, DruxtViewFilterValue>, sort?: string, page?: number }>({})

    return () => {
      const synced = page.value.query !== false
      return h(DruxtView, {
        viewId: page.value.viewId,
        displayId: page.value.displayId || 'default',
        arguments: state.value.arguments,
        ...(synced
          ? bound()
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
