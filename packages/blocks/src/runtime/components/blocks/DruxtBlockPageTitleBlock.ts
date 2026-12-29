import { computed, defineComponent, h } from 'vue'
import { useNuxtApp } from '#imports'
import { getDruxtStores } from '@druxt/core/registry'
import { useDruxtClasses, useDruxtPageTitle } from '@druxt/core/runtime'
import { druxtBlockProps } from '../../props'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * The default for the page title block, `page_title_block`. It renders the route's label in an
 * `h1.druxt-block__page-title`.
 *
 * It claims the page's title first, through `useDruxtPageTitle()`. So a page with this block and a full-mode
 * `DruxtEntity` renders one `h1`, whichever of the two renders first. When another component holds the title, the
 * block renders nothing.
 *
 * It has no root element of its own. The block renders its element around it.
 *
 * @example <caption>A site's own page title for Umami, DruxtBlockPageTitleBlockUmami.vue</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBlockProps)
 * const router = useDruxtRouterStore()
 * </script>
 *
 * <template>
 *   <h1 class="page-title">{{ router.route.label }}</h1>
 * </template>
 */
export default defineComponent({
  name: 'DruxtBlockPageTitleBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: druxtBlockProps,
  setup(props) {
    const nuxtApp = useNuxtApp()
    const title = useDruxtPageTitle()
    const classes = useDruxtClasses()

    // The router's store, when @druxt/router is installed. It has the route's label. Blocks never depend on the
    // router.
    const useRouterStore = getDruxtStores().druxtRouter
    const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: { label?: string } } : undefined
    const label = computed(() => routerStore?.route?.label)
    const labelled = useDruxtBlockLabel()

    return () => {
      if (!label.value || !title.claim('page_title_block')) return null
      const names = classes({ element: 'block', part: 'page-title' })
      return labelled(props.block, h('h1', names.length ? { class: names } : {}, label.value))
    }
  },
})
