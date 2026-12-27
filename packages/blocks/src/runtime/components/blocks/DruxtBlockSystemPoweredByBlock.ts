import { defineComponent, h } from 'vue'
import { druxtBlockProps } from '../../props'
import { useDruxtBlockLabel } from '../../utils/label'

/**
 * The default for the powered by block, `system_powered_by_block`.
 *
 * It renders `Powered by Drupal`, linked to drupal.org, as Drupal renders it.
 *
 * It has no root element of its own. The block renders its element around it.
 */
export default defineComponent({
  name: 'DruxtBlockSystemPoweredByBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: druxtBlockProps,
  setup(props) {
    const labelled = useDruxtBlockLabel()
    return () => labelled(props.block, ['Powered by ', h('a', { href: 'https://www.drupal.org' }, 'Drupal')])
  },
})
