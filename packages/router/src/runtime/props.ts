import type { PropType } from 'vue'
import type { DruxtStoredRoute } from './store'

/**
 * The props that a DruxtRouter wrapper declares. They take the place of 1.x's DruxtRouterMixin.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtRouterProps)
 * </script>
 */
export const druxtRouterProps = {
  /** The route's language: the language prefix of its URL. The module sets it. It is not the entity's langcode. */
  langcode: { type: String, default: undefined },

  /** The Decoupled Router path. */
  path: { type: String, default: undefined },

  /** The Decoupled Router object. */
  route: { type: Object as PropType<DruxtStoredRoute>, required: true },
} as const

/** The props of a component that loads one entity of a route. They take the place of 1.x's DruxtRouterEntityMixin. */
export const druxtRouterEntityProps = {
  /**
   * The JSON:API language prefix to load the entity under, such as a route wrapper's `langcode`.
   *
   * Without it, the default language is loaded.
   */
  langcode: { type: String, default: undefined },

  /** The entity's display mode. */
  mode: { type: String, default: 'default' },

  /** The entity's JSON:API resource type, such as `node--page`. */
  type: { type: String, required: true },

  /** The entity's UUID. */
  uuid: { type: String, required: true },
} as const
