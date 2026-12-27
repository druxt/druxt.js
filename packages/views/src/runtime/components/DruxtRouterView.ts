import { computed, defineComponent, h } from 'vue'
import type { PropType } from 'vue'
import { useRoute, useRouter } from '#imports'
import DruxtView from './DruxtView'
import { viewPageQuery, viewPageState } from '../page-state'
import type { DruxtViewFilterValue } from '../types'

/**
 * The DruxtRouter wrapper for a Drupal Views page route.
 *
 * It renders the route's view and display through DruxtView. The view's id and display come from the route's `props`.
 *
 * The exposed filters, the sort and the page are read from the URL's query and written back to it, under Drupal's own
 * names. So a filtered or paged listing has a URL of its own, as on a `druxt.views.pages` route. A change to the
 * filters or the sort goes back to the first page.
 *
 * Its language is the wrapper's `langcode`, which is the URL's prefix.
 *
 * A route that names no view renders nothing.
 *
 * A site's own `DruxtRouterView` component replaces this one, as with any wrapper.
 *
 * @example <caption>A site's own views route wrapper</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtRouterProps)
 * const { route } = useDruxtRouter(props)
 * </script>
 *
 * <template>
 *   <DruxtView v-if="route?.props?.viewId" :view-id="route.props.viewId" :display-id="route.props.displayId" :langcode="props.langcode" />
 * </template>
 */
export default defineComponent({
  name: 'DruxtRouterView',

  /** The props DruxtRouter hands a wrapper. They are declared here, so the views module does not depend on the router's. */
  props: {
    /** The route's language: the language prefix of its URL. */
    langcode: { type: String, default: undefined },
    /** The Decoupled Router path. */
    path: { type: String, default: undefined },
    /** The Decoupled Router object. */
    route: { type: Object as PropType<{ props?: Record<string, unknown> }>, required: true },
  },

  setup(props) {
    const page = useRoute()
    const router = useRouter()
    const view = computed(() => {
      const named = props.route?.props as { viewId?: unknown, displayId?: unknown } | undefined
      if (typeof named?.viewId !== 'string') return undefined
      return { viewId: named.viewId, displayId: typeof named.displayId === 'string' ? named.displayId : 'default' }
    })
    const state = computed(() => viewPageState(view.value || { viewId: '' }, {}, page.query))

    // The query is replaced whole, so a filter that was cleared leaves the URL. The hash stays. A filter change
    // replaces the history entry, and the pager and the sorts add one, as on 1.x: the back button then returns to the
    // page of results before, and not to each filter value in turn.
    const go = (next: Parameters<typeof viewPageQuery>[0], replace = false) => router[replace ? 'replace' : 'push']({ path: page.path, hash: page.hash, query: viewPageQuery(next) })

    return () => {
      if (!view.value) return null
      return h(DruxtView, {
        'viewId': view.value.viewId,
        'displayId': view.value.displayId,
        'langcode': props.langcode,
        'filters': state.value.filters,
        'sort': state.value.sort,
        'page': state.value.page,
        // The pager's links: the same path and filters, with the page.
        'pageUrl': (to: number) => router.resolve({ path: page.path, hash: page.hash, query: viewPageQuery({ filters: state.value.filters, sort: state.value.sort, page: to }) }).href,
        'onUpdate:filters': (filters: Record<string, DruxtViewFilterValue> | undefined) => go({ filters: filters || {}, sort: state.value.sort, page: 0 }, true),
        'onUpdate:sort': (sort: string | undefined) => go({ filters: state.value.filters, sort, page: 0 }),
        'onUpdate:page': (next: number | undefined) => go({ filters: state.value.filters, sort: state.value.sort, page: next || 0 }),
      })
    }
  },
})
