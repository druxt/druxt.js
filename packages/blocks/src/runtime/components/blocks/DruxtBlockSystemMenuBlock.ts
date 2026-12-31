import { defineComponent, h, resolveDynamicComponent } from 'vue'
import type { Component } from 'vue'
import { druxtBlockProps } from '../../props'
import { pluginParts } from '../../visibility/plugin'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * The default for a menu block, `system_menu_block:<menu>`.
 *
 * It renders `DruxtMenu`, resolved by name, for the menu the plugin names:
 *
 * - The block's `level` is the menu's `minDepth`. Drupal counts levels from 1 for the top.
 * - The block's `depth` is the menu's `depth`. 0 means every level.
 * - The block's label is the menu's label.
 * - A block that expands only the active trail, with `expand_all_items` off, renders a collapsible menu.
 * - The block's language is passed to the menu as its langcode.
 *
 * It has no root element of its own. The block renders its element around it.
 *
 * A site without `@druxt/menu` renders nothing (`DRUXT_E08004`).
 *
 * @example <caption>The main menu block alone, by its placement</caption> @lang vue
 * <DruxtBlock id="umami_main_menu" />
 */
export default defineComponent({
  name: 'DruxtBlockSystemMenuBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: {
    ...druxtBlockProps,
    /** The block's language, which the menu reads in. */
    langcode: { type: String, default: undefined },
  },
  setup(props) {
    const labelled = useDruxtBlockLabel()
    return () => {
      const menu = resolveDynamicComponent('DruxtMenu')
      const block = props.block
      const name = pluginParts(block?.attributes.plugin || '').pluginId
      if (!block || !name || typeof menu === 'string') return null
      const settings = block.attributes.settings
      return labelled(block, h(menu as Component, {
        name,
        minDepth: Number(settings.level) || 0,
        depth: Number(settings.depth) || 0,
        label: typeof settings.label === 'string' ? settings.label : undefined,
        // Drupal expands only the active trail, unless the block expands every item. A collapsible menu behaves the
        // same way.
        collapsible: settings.expand_all_items === false,
        langcode: props.langcode,
      }))
    }
  },
})
