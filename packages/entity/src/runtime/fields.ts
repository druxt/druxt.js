import type { JsonApiError } from '@druxt/client'
import { isMapKey, ownValue } from '@druxt/core/routes'
import type { Schema } from '@druxt/schema/types'
import type { DruxtEntityField, DruxtEntityModel } from './types'
import { isEmpty } from './query'

/**
 * Whether a JSON:API error is about a field.
 *
 * It is when its pointer names the field's attribute or relationship, or a part of one.
 *
 * @param error - The error.
 * @param id - The field's id.
 */
export const matchesField = (error: JsonApiError, id: string): boolean => {
  const pointer = error.source?.pointer || ''
  return [`/data/attributes/${id}`, `/data/relationships/${id}`].some((path) => pointer === path || pointer.startsWith(`${path}/`))
}

/** What `buildFields()` takes. */
export interface BuildFieldsContext {
  /** The entity. */
  model: DruxtEntityModel
  /** The display's schema. */
  schema?: Schema
  /** `view` or `form`. */
  schemaType?: string
  /** JSON:API errors, matched to fields by their pointer. */
  errors?: JsonApiError[]
  /** The resource's language code. */
  langcode?: string
  /**
   * The resources Drupal left out of the entity's request as denied, from its `meta.omitted`.
   *
   * A view leaves them out of each relationship. It does the same for a target Drupal gives the id `missing` or
   * `virtual`. So an item with nothing to render renders no element, and a field left with no item renders nothing.
   */
  omitted?: Array<{ type: string, id?: string }>
}

// The ids Drupal gives a reference with no entity behind it: a deleted target, and a root such as a term's parent.
const NO_TARGET = new Set(['missing', 'virtual'])

/**
 * Removes the targets with nothing to render from a relationship's value.
 *
 * Those are the targets Drupal denied, and the targets with no entity.
 *
 * @param value - The relationship's `{ data }`.
 * @param denied - Whether Drupal denied a target, by its type and id.
 */
const withoutDenied = (value: unknown, denied: (type: string, id: string) => boolean): unknown => {
  const data = (value as { data?: unknown } | undefined)?.data
  if (!data) return value
  const keep = (item: { type?: string, id?: string } | null) => !!item && !NO_TARGET.has(item.id || '') && !denied(item.type || '', item.id || '')
  if (Array.isArray(data)) {
    const kept = data.filter(keep)
    return kept.length === data.length ? value : { ...(value as object), data: kept }
  }
  return keep(data as { type?: string, id?: string }) ? value : { ...(value as object), data: null }
}

/**
 * Builds the fields DruxtEntity hands to DruxtField, keyed by field id.
 *
 * - A field whose schema type is `null` is left out.
 * - In a view, a field with no value is left out.
 * - In a view, a relationship's denied and missing targets are left out of its value. So a field whose every target
 *   is gone is left out too.
 *
 * A field is a relationship when its storage names a target type, or else when the model has a relationship under its
 * id.
 *
 * A map can keep nothing under `__proto__`, `hasOwnProperty` or a key Vue keeps for itself, such as `__v_raw`, so a
 * field with such an id is left out.
 *
 * @param context - The entity, its schema, schema type, errors, language and denied resources.
 * @returns The fields, or `undefined` without a schema.
 */
export function buildFields({ model, schema, schemaType, errors, langcode, omitted }: BuildFieldsContext): Record<string, DruxtEntityField> | undefined {
  if (!schema) return undefined

  const denied = new Set((omitted || []).map(({ type, id }) => `${type}:${id}`))
  const isDenied = (type: string, id: string) => denied.has(`${type}:${id}`)
  const fields: Record<string, DruxtEntityField> = {}
  for (const field of schema.fields || []) {
    if (field.type === null) continue

    // A field's id is Drupal's own name. One a map can keep nothing under, such as `__proto__`, is not built. Any
    // other is read as the entity's own: every object inherits a member for an id such as `constructor`.
    if (!isMapKey(field.id)) continue
    const relationship = !!field.settings?.storage?.target_type || !!ownValue(model.relationships, field.id)
    const held = relationship ? ownValue(model.relationships, field.id) : ownValue(model.attributes, field.id)
    const value = relationship && schemaType !== 'form' ? withoutDenied(held, isDenied) : held
    if (schemaType !== 'form' && isEmpty(value)) continue

    fields[field.id] = {
      id: field.id,
      errors: (errors || []).filter((error) => matchesField(error, field.id)),
      langcode,
      relationship,
      schema: { config: schema.config, ...field },
      value,
    }
  }
  return fields
}
