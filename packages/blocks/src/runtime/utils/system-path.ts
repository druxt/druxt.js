import { ownValue } from '@druxt/core/routes'

/** The start of the path, for each of Drupal core's entity types whose path is not `/<type>/<id>`. */
const PATHS: Readonly<Record<string, string>> = { taxonomy_term: '/taxonomy/term/' }

/**
 * Gets the path Drupal gives an entity's page when it has no alias.
 *
 * The paths are `/node/<id>`, `/taxonomy/term/<id>`, `/media/<id>` and `/user/<id>`.
 *
 * @param entity - The route's entity, with its type and its internal id.
 * @returns The path, without a language prefix, or undefined for an entity with no type or no id.
 *
 * @example @lang ts
 * systemPathOf({ type: 'taxonomy_term', id: '5' }) // '/taxonomy/term/5'
 */
export const systemPathOf = (entity?: { type?: string, id?: string }): string | undefined =>
  entity?.type && entity.id ? `${ownValue(PATHS, entity.type) || `/${entity.type}/`}${entity.id}` : undefined
