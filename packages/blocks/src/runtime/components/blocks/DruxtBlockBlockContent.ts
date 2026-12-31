import { defineComponent, h, resolveDynamicComponent } from 'vue'
import type { Component } from 'vue'
import { druxtBlockProps } from '../../props'
import { blockContentTarget } from '../../visibility/plugin'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * The default for a block content block, `block_content:<uuid>`.
 *
 * It renders the block content entity through `DruxtEntity`, resolved by name. The entity is named by the placement's
 * content dependency, `block_content:<bundle>:<uuid>`, so the default makes no read of its own. It claims no page
 * title.
 *
 * The block's language is passed to the entity as its langcode.
 *
 * It has no root element of its own. The block renders its element around it.
 *
 * It renders nothing in two cases, and the block then renders nothing too:
 *
 * - The placement has no content dependency.
 * - The site does not have `@druxt/entity` (`DRUXT_E08004`).
 *
 * @example <caption>A site's own, for one bundle, DruxtBlockBlockContent.vue</caption> @lang vue
 * <script setup lang="ts">
 * defineOptions({ druxtRootless: true })
 * const props = defineProps(druxtBlockProps)
 * const { block } = useDruxtBlock(props)
 * </script>
 */
export default defineComponent({
  name: 'DruxtBlockBlockContent',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: {
    ...druxtBlockProps,
    /** The block's language, which the entity reads in. */
    langcode: { type: String, default: undefined },
  },
  setup(props) {
    const labelled = useDruxtBlockLabel()
    return () => {
      const target = blockContentTarget(props.block?.attributes.dependencies)
      const entity = resolveDynamicComponent('DruxtEntity')
      if (!target || typeof entity === 'string') return null
      return labelled(props.block, h(entity as Component, { type: target.type, uuid: target.uuid, pageTitle: false, langcode: props.langcode }))
    }
  },
})
