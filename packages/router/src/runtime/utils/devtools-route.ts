import type { DruxtDevtoolsBlock } from '@druxt/core/runtime'
import type { DruxtStoredRoute } from '../store'

/**
 * Builds the Route section's data: the current path, the entity that Drupal resolved it to, and the language prefix.
 *
 * @param path - The Nuxt route's path.
 * @param route - The route the router resolved.
 * @param prefix - The URL's language prefix, which is the Nuxt route's `meta.langcode`. It is empty for the unprefixed
 *   default language.
 * @returns The section's blocks.
 */
export const routeBlocks = (path: string, route: DruxtStoredRoute, prefix?: string): DruxtDevtoolsBlock[] => [{
  type: 'pairs',
  items: {
    'path': path,
    'resolved path': route.resolvedPath ?? '',
    'entity type': (route.props?.type as string | undefined) ?? route.type ?? '',
    ...(route.entity?.id ? { 'entity id': route.entity.id } : {}),
    'entity uuid': route.entity?.uuid ?? '',
    'language prefix': prefix ?? '',
    ...(route.error ? { error: `${route.error.statusCode}${route.error.message ? ` ${route.error.message}` : ''}` } : {}),
  },
}]
