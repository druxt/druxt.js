// The runtime exports. They are kept apart from the Nuxt module, so the browser bundle never imports @nuxt/kit.

// The router: the DruxtRouter class, a route's home path, and a route as the store keeps it.
export { DruxtRouter, homePathFor, storedRoute } from './router'

// Types: Decoupled Router's response, and the route that Druxt builds from it.
export type { DecoupledRouterEntity, DecoupledRouterJsonApi, DecoupledRouterRedirect, DecoupledRouterResponse, DecoupledRouterView, DruxtRouterData, DruxtRouterOptions, DruxtRouterRedirectTarget, DruxtRouterRoute, DruxtRouterRouteEntity, DruxtRouterRouteError, DruxtRouterType } from './router'

// The store, and the key it caches a path under.
export { druxtRoutePath, useDruxtRouterStore } from './store'
export type { DruxtRouterState, DruxtStoredRoute } from './store'

// Wrapper components: the props they declare, and the composables they call.
export { druxtRouterEntityProps, druxtRouterProps } from './props'
export { useDruxtRouter, useDruxtRouterEntity } from './composables'
export type { DruxtRouterWrapperProps } from './composables'

/**
 * The DruxtRouter component, for a component that registers it locally.
 *
 * The module registers it globally, so a local registration is a choice. 1.x exported it as DruxtRouterComponent.
 *
 * @example @lang vue
 * <script>
 * import { DruxtRouterComponent } from '@druxt/router/runtime'
 *
 * export default {
 *   components: { DruxtRouterComponent }
 * }
 * </script>
 */
export { default as DruxtRouterComponent } from './components/DruxtRouter'
