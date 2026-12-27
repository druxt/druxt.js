import { defineComponent, h, resolveDynamicComponent } from 'vue'
import type { Component } from 'vue'
import { druxtBlockProps } from '../../props'
import { pluginParts } from '../../visibility/plugin'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * Gets the view and the display that a Views block's plugin id names.
 *
 * The id is `<view>-<display>`, such as `promoted_items-block_1`. A machine name has no hyphen, so the first hyphen
 * separates the two.
 *
 * @param pluginId - The plugin's derivative.
 * @returns The view's id and the display's id, or undefined when the id does not name both.
 */
const viewDisplay = (pluginId?: string): { viewId: string, displayId: string } | undefined => {
  const at = pluginId ? pluginId.indexOf('-') : -1
  return pluginId && at > 0 ? { viewId: pluginId.slice(0, at), displayId: pluginId.slice(at + 1) } : undefined
}

/**
 * The default for a Views block, `views_block:<view>-<display>`.
 *
 * It renders `DruxtView`, resolved by name, for the view and the display the plugin names.
 *
 * The block's own `items_per_page` is not passed yet, because Drupal answers a size outside the display's exposed
 * options with no rows. `DruxtBlock` notes it in development (`DRUXT_E08005`).
 *
 * An attachment display that is attached to the block's display is not rendered.
 *
 * It has no root element of its own. The block renders its element around it.
 *
 * A site without `@druxt/views` renders nothing (`DRUXT_E08004`).
 *
 * @example @lang vue
 * <DruxtBlock uuid="43d613c6-ab66-453d-bce1-e1dfc990b4a1" />
 */
export default defineComponent({
  name: 'DruxtBlockViewsBlock',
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
      const view = resolveDynamicComponent('DruxtView')
      const ids = viewDisplay(pluginParts(props.block?.attributes.plugin || '').pluginId)
      if (!ids || typeof view === 'string') return null
      return labelled(props.block, h(view as Component, { ...ids, langcode: props.langcode }))
    }
  },
})
