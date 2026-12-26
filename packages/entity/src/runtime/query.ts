// cspell:ignore fieldsets (JSON:API's sparse fieldsets)
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import type { Schema } from '@druxt/schema/types'
import type { DruxtEntitySettings } from './types'
import type { DruxtDisplayInclude } from './utils/include'

/**
 * Builds the JSON:API query for an entity request.
 *
 * Includes come from `query.include`.
 *
 * Fields come from `query.fields`. It is a flat list for the root resource, `[type, fields]` maps for included
 * resources, or both. A map for the root's own type joins the flat list. A map is sent only for a type the request
 * can return:
 *
 * - The root's type.
 * - A type in the include plan.
 * - Any type, when the settings name includes, or when the plan includes a reference whose target types are unknown.
 *
 * With `query.schema`, the schema's field ids join the root resource's fields.
 *
 * @param settings - The merged module, wrapper and prop settings.
 * @param schema - The display's schema, for `query.schema`.
 * @param type - The root resource type. Defaults to the schema's.
 * @param required - Fields always added to the root resource's fields when those are limited, such as the label a
 * full page renders.
 * @param references - What the display's references add, from `displayInclude()`. Their includes join the settings'.
 * Their sparse fieldsets apply to each type the settings give no fields for.
 * @returns The `DrupalJsonApiParams` for the request.
 */
export function getQuery(settings: DruxtEntitySettings, schema?: Schema, type?: string, required: string[] = [], references?: DruxtDisplayInclude): DrupalJsonApiParams {
  const query = new DrupalJsonApiParams()
  const resourceType = type || schema?.resourceType

  const include = [...new Set([...(Array.isArray(settings.query?.include) ? settings.query.include : []), ...(references?.include || [])])]
  if (include.length) query.addInclude(include)

  let rootFields: Array<string | undefined> = []
  const fields = settings.query?.fields
  if (Array.isArray(fields)) {
    if (fields.length === 0 || typeof fields[0] === 'string' || typeof fields[0] === 'undefined') {
      // A flat list: the root resource's fields.
      rootFields = fields as Array<string | undefined>
    } else if (Array.isArray(fields[0])) {
      const sets = fields as Array<string[] | [string, string[]]>
      // The flat set is the one whose last item is not an array. A `[type, fields]` map ends in its fields array.
      rootFields = sets.find((set) => set.length === 0 || typeof [...set].pop() === 'string' || typeof [...set].pop() === 'undefined') as string[] | undefined || []
      // A fieldset is sent only for a type the request can return: its own, or its include plan's. Any type can be
      // returned when the plan has a reference of unknown types, or when the settings name includes of their own,
      // whose types are unknown. A fieldset for another type does nothing but mislead.
      const returns = (target: string) => target === resourceType || !!references?.types?.includes(target) || Object.hasOwn(references?.fields || {}, target)
        || !!references?.unknown || (Array.isArray(settings.query?.include) && settings.query.include.length > 0)
      for (const map of sets.filter((set): set is [string, string[]] => set.length === 2 && typeof set[0] === 'string' && Array.isArray(set[1]))) {
        // A map for the root's own type is its root fields, so the schema's and the required fields join it.
        if (map[0] === resourceType) rootFields = [...new Set([...rootFields, ...map[1]])]
        else if (returns(map[0])) query.addFields(map[0], map[1])
      }
    }
  }

  if (settings.query?.schema && schema) {
    // A display component with no field, such as an extra field, is not a field of the resource. It is never asked
    // for.
    rootFields = [...new Set([...schema.fields.filter((field) => field.type !== null).map((field) => field.id), ...rootFields])]
  }

  if (rootFields.length && required.length) rootFields = [...new Set([...rootFields, ...required])]

  if (rootFields.length && resourceType) {
    query.addFields(resourceType, rootFields.filter((field): field is string => typeof field === 'string'))
  }

  // The settings' own fields for a type win over a reference's.
  const given = (query.getQueryObject() as { fields?: Record<string, unknown> }).fields || {}
  for (const [target, names] of Object.entries(references?.fields || {})) {
    if (target !== resourceType && !Object.hasOwn(given, target)) query.addFields(target, names)
  }

  return query
}

/**
 * Checks whether a field value is empty.
 *
 * - An attribute is empty when it is `undefined`, `null`, an empty string or an empty array.
 * - A text item with an empty or `null` `value`, and no `processed` text or `summary`, is empty. So is a list of only
 *   such items.
 * - A relationship is empty when its `data` is.
 * - Zero and `false` are values, not empty.
 *
 * @param value - An attribute's value, or a relationship's `{ data }`.
 * @returns `true` if the value is empty.
 */
export function isEmpty(value: unknown): boolean {
  if (typeof value === 'undefined' || value === null || value === '') return true
  // A list is empty when it has no item, or only empty items, such as text items with no text.
  if (Array.isArray(value)) return value.every(emptyItem)
  if (typeof value === 'object' && 'data' in value) {
    const { data } = value as { data?: unknown }
    return Array.isArray(data) ? data.length === 0 : !data
  }
  return emptyItem(value)
}

/** Whether an item is a text item with no text: an empty or null `value`, and no `processed` text or `summary`. */
const emptyItem = (item: unknown): boolean => {
  if (typeof item !== 'object' || item === null || !('value' in item)) return false
  const { value, processed, summary } = item as { value?: unknown, processed?: unknown, summary?: unknown }
  return (value === '' || value === null) && !processed && !summary
}
