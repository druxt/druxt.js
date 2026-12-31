import { defineComponent, h, resolveDynamicComponent } from 'vue'
import type { Component } from 'vue'
import { consola } from 'consola'
import { druxtRouterProps, useDruxtRouter } from '@druxt/router/runtime'

// Development warns about a route with no entity once for each process. `warned` records that it has.
const DRUXT_E_ROUTE_NO_ENTITY = 'DRUXT_E04002'
let warned = false

/**
 * The DruxtRouter wrapper for an entity route.
 *
 * It renders the route's entity through DruxtEntity, in the `full` view mode.
 *
 * The entity's type and uuid come from the route's `props`.
 *
 * Its language is the wrapper's `langcode`, which is the URL's prefix. It is never the entity's own langcode, because
 * Drupal reports that as `en` on a site with no prefix.
 *
 * A route with no entity renders nothing, and development warns once.
 *
 * A site's own `DruxtRouterEntity` component replaces this one, as with any wrapper. It can render the route's entity
 * through `DruxtEntity` the same way.
 *
 * @example <caption>A site's own entity route wrapper, rendering the full view mode</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtRouterProps)
 * const { route } = useDruxtRouter(props)
 * </script>
 *
 * <template>
 *   <DruxtEntity v-if="route?.props?.uuid" :type="route.props.type" :uuid="route.props.uuid" mode="full" :langcode="props.langcode" />
 * </template>
 */
export default defineComponent({
  name: 'DruxtRouterEntity',

  /** The props DruxtRouter hands its wrapper: the language, the path and the route. */
  props: druxtRouterProps,

  setup(props) {
    const { route } = useDruxtRouter(props)
    return () => {
      const entity = route.value?.props as { type?: unknown, uuid?: unknown } | undefined
      if (typeof entity?.type !== 'string' || typeof entity.uuid !== 'string') {
        if (import.meta.dev && !warned) {
          warned = true
          consola.warn(`[druxt] ${DRUXT_E_ROUTE_NO_ENTITY}: DruxtRouterEntity rendered a route with no entity type and uuid in its props, so it renders nothing.`)
        }
        return null
      }
      return h(resolveDynamicComponent('DruxtEntity') as Component, { type: entity.type, uuid: entity.uuid, mode: 'full', langcode: props.langcode })
    }
  },
})
