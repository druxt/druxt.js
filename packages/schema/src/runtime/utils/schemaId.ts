import type { SchemaContext } from '../types'

/** The parts of a schema id, `<entity type>--<bundle>--<mode>--<view|form>`. */
export interface SchemaIdParts {
  entityType: string
  bundle: string
  mode: string
  schemaType: 'view' | 'form'
}

/**
 * Parses a schema id into its parts.
 *
 * @param id - The schema id.
 * @returns The parts, or undefined for any other value.
 */
export const parseSchemaId = (id: unknown): SchemaIdParts | undefined => {
  if (typeof id !== 'string') return undefined
  const match = /^([a-z0-9_]+)--([a-z0-9_]+)--([a-z0-9_]+)--(view|form)$/.exec(id)
  if (!match) return undefined
  const [, entityType, bundle, mode, schemaType] = match
  return { entityType: entityType!, bundle: bundle!, mode: mode!, schemaType: schemaType as 'view' | 'form' }
}

/**
 * Gets the schema id that a context names, as the 1.x store built it.
 *
 * It is the context's own id when it has one. Otherwise it is built from the resource type, or else from the entity
 * type and bundle.
 *
 * @param context - A resource type, or an entity type and bundle, with the mode and the schema type.
 * @returns The schema id, or undefined when the context has no id, resource type or bundle.
 */
export const schemaIdFor = (context: SchemaContext): string | undefined => {
  const { id, resourceType, entityType = 'node', bundle, mode = 'default', schemaType = 'view' } = context
  if (id) return id
  if (resourceType) return [resourceType, mode, schemaType].join('--')
  if (bundle) return [entityType, bundle, mode, schemaType].join('--')
  return undefined
}
