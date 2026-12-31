import { defineComponent, h, resolveDynamicComponent } from 'vue'
import type { Component } from 'vue'
import { druxtBlockProps } from '../../props'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * The default for the breadcrumb block, `system_breadcrumb_block`.
 *
 * It renders `DruxtBreadcrumb`, resolved by name, for the current page.
 *
 * It has no root element of its own. The block renders its element around it.
 *
 * A site without `@druxt/breadcrumb` renders nothing (`DRUXT_E08004`).
 *
 * @example <caption>The breadcrumb block alone, by its placement</caption> @lang vue
 * <DruxtBlock id="umami_breadcrumbs" />
 */
export default defineComponent({
  name: 'DruxtBlockSystemBreadcrumbBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: {
    ...druxtBlockProps,
    /** The block's language. */
    langcode: { type: String, default: undefined },
  },
  setup(props) {
    const labelled = useDruxtBlockLabel()
    return () => {
      const breadcrumb = resolveDynamicComponent('DruxtBreadcrumb')
      return typeof breadcrumb === 'string' ? null : labelled(props.block, h(breadcrumb as Component, { langcode: props.langcode }))
    }
  },
})
