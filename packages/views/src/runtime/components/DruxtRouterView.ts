import { computed, defineComponent, h } from 'vue'
import type { PropType } from 'vue'
import DruxtView from './DruxtView'
import { useViewPageRoute } from '../utils/page'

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
    const view = computed(() => {
      const named = props.route?.props as { viewId?: unknown, displayId?: unknown } | undefined
      if (typeof named?.viewId !== 'string') return undefined
      return { viewId: named.viewId, displayId: typeof named.displayId === 'string' ? named.displayId : 'default' }
    })
    const { bound } = useViewPageRoute(() => view.value || { viewId: '' })

    return () => {
      if (!view.value) return null
      return h(DruxtView, {
        viewId: view.value.viewId,
        displayId: view.value.displayId,
        langcode: props.langcode,
        ...bound(),
      })
    }
  },
})
