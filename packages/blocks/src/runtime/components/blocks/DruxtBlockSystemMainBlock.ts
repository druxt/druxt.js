import { defineComponent, h } from 'vue'
import { NuxtPage } from '#components'
import { druxtBlockProps } from '../../props'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * The default for the main page content block, `system_main_block`. It renders the page, `NuxtPage`.
 *
 * It has no root element of its own. The block renders its element around it.
 *
 * `NuxtPage` is imported, because Nuxt registers it for imports and never by name.
 *
 * An app without pages renders Nuxt's placeholder here. The placeholder renders nothing, and warns in development.
 *
 * @example <caption>The page in a layout's content region</caption> @lang vue
 * <DruxtBlockRegion name="content" theme="umami" />
 */
export default defineComponent({
  name: 'DruxtBlockSystemMainBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: druxtBlockProps,
  setup(props) {
    const labelled = useDruxtBlockLabel()
    return () => labelled(props.block, h(NuxtPage))
  },
})
