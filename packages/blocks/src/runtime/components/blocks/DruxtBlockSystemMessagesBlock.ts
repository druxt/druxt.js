import { defineComponent } from 'vue'
import { druxtBlockProps } from '../../props'

/**
 * The default for the status messages block. The block shows Drupal's own messages.
 *
 * It renders nothing, because the frontend has nothing of it to show. The block leaves no element, and the
 * development tools list no missing wrapper for it.
 *
 * A site renders its own with a wrapper of the same name.
 */
export default defineComponent({
  name: 'DruxtBlockSystemMessagesBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: druxtBlockProps,
  setup: () => () => null,
})
