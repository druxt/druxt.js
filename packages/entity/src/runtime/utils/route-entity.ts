import { useRoute } from '#imports'
import { useDruxtRouterStore } from '@druxt/router/runtime'

/**
 * Makes a test of whether an entity is the page's route entity.
 *
 * An entity is the route entity when its type and uuid match one of these:
 *
 * - The router's active route.
 * - The route cached for the Vue route's path.
 *
 * The component that rendered the route does not matter. A site's own router wrapper that binds the route's props
 * counts too.
 *
 * Call it in setup.
 *
 * @returns The test, by resource type and uuid.
 */
export function useRouteEntityTest(): (type?: string, uuid?: string) => boolean {
  const store = useDruxtRouterStore()
  const vueRoute = useRoute()
  return (type, uuid) => {
    if (!type || !uuid) return false
    const routes = [store.route, store.routes[vueRoute.fullPath], store.routes[vueRoute.path]]
    return routes.some((route) => {
      const props = route?.props as { type?: unknown, uuid?: unknown } | undefined
      return props?.uuid === uuid && props?.type === type
    })
  }
}
