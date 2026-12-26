// cspell:ignore fieldsets (JSON:API's sparse fieldsets)
import type { DruxtFieldSchema, Schema, SchemaField } from '@druxt/schema/types'
import { ownValue } from '@druxt/core/routes'
import { kindOf, labelKeyFor } from '../field'

/**
 * What a display's references add to its entity's request: the relationships to include, and the fields of each
 * target type.
 */
export interface DruxtDisplayInclude {
  /** The relationship paths to include, such as `field_media_image.field_media_image`. */
  include: string[]
  /**
   * The fields to request for each included resource type, such as a term's label and path. A type requested in full
   * is absent.
   */
  fields: Record<string, string[]>
  /** The fields a label of the requested type itself needs. A limited request of that type must ask for them too. */
  rootFields: string[]
  /** Every type the plan includes, whole or with a sparse fieldset. */
  types?: string[]
  /** Whether the plan includes a reference whose target types the schema cannot name, such as a base field's. */
  unknown?: boolean
}

/** Reads a target's display schema, or undefined when the target type has none in that mode. */
export type DisplaySchemaReader = (resourceType: string, mode: string) => Promise<Schema | undefined>

// The attribute that holds an entity's internal id, by entity type. The id makes the entity's path when it has no
// alias.
const INTERNAL_ID: Record<string, string> = {
  node: 'drupal_internal__nid',
  taxonomy_term: 'drupal_internal__tid',
  user: 'drupal_internal__uid',
  media: 'drupal_internal__mid',
}

// The entity types core defines with no bundles. The one resource type of each repeats the entity type.
const WITHOUT_BUNDLES = new Set(['user', 'file'])

/**
 * Lists the fields a reference label renders of its target.
 *
 * They are the label and the path it links to. The internal id is added too, because core's path is built from it
 * when the target has no alias.
 *
 * @param type - The target's JSON:API resource type, such as `taxonomy_term--tags`.
 * @returns The field names.
 *
 * @example @lang js
 * labelFields('taxonomy_term--tags') // ['name', 'path', 'drupal_internal__tid']
 */
export function labelFields(type: string): string[] {
  const internal = ownValue(INTERNAL_ID, type.split('--')[0]!)
  return [labelKeyFor(type), 'path', ...(internal ? [internal] : [])]
}

/**
 * Lists the resource types a reference field may point at, from its storage and field settings.
 *
 * They are each target bundle of the target entity type, or of each entity type a `dynamic_entity_reference` allows.
 *
 * The result is undefined when the settings do not say, as for a base field in a view schema.
 *
 * @param field - The field's schema.
 * @returns The resource types, or undefined.
 *
 * @example @lang js
 * targetTypes(field) // ['taxonomy_term--tags']
 */
export function targetTypes(field: Pick<SchemaField, 'settings'>): string[] | undefined {
  const storage = field.settings?.storage as Record<string, unknown> | undefined
  const config = (field.settings?.config || {}) as Record<string, unknown>
  const typesOf = (entityType: string, settings: unknown): string[] | undefined => {
    const bundles = (settings as { handler_settings?: { target_bundles?: unknown } } | undefined)?.handler_settings?.target_bundles
    if (bundles && typeof bundles === 'object' && Object.keys(bundles).length) return Object.keys(bundles).map((bundle) => `${entityType}--${bundle}`)
    return WITHOUT_BUNDLES.has(entityType) ? [`${entityType}--${entityType}`] : undefined
  }
  if (!storage) return undefined
  if (typeof storage.target_type === 'string') return typesOf(storage.target_type, config)
  // A dynamic entity reference names the entity types it allows. Each has its own handler settings.
  const allowed = storage.entity_type_ids
  if (allowed && typeof allowed === 'object' && !storage.exclude_entity_types) {
    const types = Object.keys(allowed).map((entityType) => typesOf(entityType, config[entityType]))
    return types.every((list) => list) ? types.flat() as string[] : undefined
  }
  return undefined
}

// The output kinds that render a relationship's targets: a nested entity, a label, an image or a file.
const RELATED_KINDS = new Set(['reference', 'reference_label', 'image', 'file'])

/** What `displayInclude()` takes besides the schema. */
export interface DisplayIncludeOptions {
  /** How many levels of relationships to follow. `1` includes the display's own references, `2` their displays' too. */
  depth: number
  /** Reads a target's display schema, for the references a referenced entity renders in its view mode. */
  read: DisplaySchemaReader
  /** The requested resource's type. It is never given a sparse fieldset here, as that would limit the resource itself. */
  rootType: string
  /**
   * The fields a resource type does not serve, such as those JSON:API Extras disables.
   *
   * They are never included, because Drupal answers 400 for an include of one. They are left out of a sparse fieldset
   * too. Drupal drops such a field from the answer, and the store would read the resource again for the field it lacks.
   */
  disabled?: (type: string) => Promise<Set<string>> | Set<string>
}

/**
 * Plans what a view display's references add to its entity's request.
 *
 * With the plan, the entity and every reference it renders arrive in one request.
 *
 * What each formatter includes:
 *
 * - A label formatter includes its target, with the target's label and path only.
 * - A referenced entity rendered in a view mode includes its target whole. That is `entity_reference_entity_view`, or
 *   a formatter Druxt does not know. Below `depth`, it also includes the references its own display renders.
 * - An image or file formatter includes its file.
 *
 * How the sparse fieldsets are made:
 *
 * - JSON:API applies one sparse fieldset per type to every resource of that type in the response. So each type's
 *   fieldset is the union of what the whole plan needs of it.
 * - A type some reference needs whole is never given a sparse fieldset.
 * - The requested type's needs come from a label of it, or from an entity of it rendered in a view mode. They are
 *   given as `rootFields`, for the requested entity's own fieldset.
 * - A field the type does not serve, by `disabled`, is left out.
 *
 * Targets' displays are read in parallel.
 *
 * @param schema - The display's schema.
 * @param options - The depth, the schema reader and the requested resource's type.
 * @returns The includes and the sparse fieldsets.
 *
 * @example @lang js
 * await displayInclude(recipeView, { depth: 2, read, rootType: 'node--recipe' })
 * // { include: ['field_media_image', 'field_media_image.field_media_image', 'field_tags'], fields: { 'taxonomy_term--tags': ['name', 'path', 'drupal_internal__tid'] }, rootFields: [] }
 */
export async function displayInclude(schema: Schema | undefined, { depth, read, rootType, disabled }: DisplayIncludeOptions): Promise<DruxtDisplayInclude> {
  const include = new Set<string>()
  const sparse: Record<string, Set<string>> = {}
  const whole = new Set<string>([rootType])
  let unknown = false
  const off = async (type: string): Promise<Set<string>> => (disabled ? await disabled(type) : new Set())
  const visit = async (display: Schema, prefix: string, level: number): Promise<void> => {
    const skipped = await off(display.resourceType)
    // The targets' displays are read together, then visited.
    const nestedVisits: Array<Promise<void>> = []
    for (const field of display.fields as DruxtFieldSchema[]) {
      if (!field.type || skipped.has(field.id)) continue
      const kind = kindOf(field)
      const types = targetTypes(field)
      // When the storage says a field is a relationship, a formatter Druxt does not know renders it as a nested
      // entity. Its target types can still be unknown, as for a target type with every bundle open.
      const storage = field.settings?.storage as Record<string, unknown> | undefined
      const nested = kind === 'reference' || (kind === 'unknown' && (!!types || typeof storage?.target_type === 'string' || !!storage?.entity_type_ids))
      if (!RELATED_KINDS.has(kind) && !nested) continue
      const path = `${prefix}${field.id}`
      include.add(path)
      if (!types) unknown = true
      // A media item's thumbnail renders its file.
      if (field.type === 'media_thumbnail') include.add(`${path}.thumbnail`)
      if (kind === 'reference_label') {
        for (const type of types || []) for (const name of labelFields(type)) (sparse[type] ||= new Set()).add(name)
        continue
      }
      for (const type of types || []) whole.add(type)
      if (!nested || !types) continue
      // Below the depth, the targets' own references are followed. At the depth, only the display of a target of the
      // requested type is still read, for its fields.
      const deeper = level < depth
      const mode = (field.settings?.display?.view_mode as string | undefined) || 'default'
      for (const type of types) {
        if (!deeper && type !== rootType) continue
        nestedVisits.push(read(type, mode).then((target) => {
          if (!target) return undefined
          // JSON:API applies one fieldset per type to every resource of it in the response, the requested one
          // included. So a nested entity of the requested type adds what its own display renders to that fieldset.
          if (type === rootType) {
            for (const name of [...target.fields.filter((item) => item.type !== null).map((item) => item.id), ...labelFields(type)]) (sparse[type] ||= new Set()).add(name)
          }
          return deeper ? visit(target, `${path}.`, level + 1) : undefined
        }))
      }
    }
    await Promise.all(nestedVisits)
  }
  if (schema && depth > 0) await visit(schema, '', 1)
  const fields: Record<string, string[]> = {}
  for (const [type, names] of Object.entries(sparse)) {
    if (whole.has(type)) continue
    const skipped = await off(type)
    fields[type] = [...names].filter((name) => !skipped.has(name))
  }
  const types = [...new Set([...whole, ...Object.keys(sparse)])].filter((type) => type !== rootType)
  // The requested type's own fieldset is filtered as the others are. Drupal drops a field it does not serve from the
  // answer, and the store would read the entity again for it.
  const rootSkipped = await off(rootType)
  // The requested type is the site's own name, and can be one every object inherits a member for, such as
  // `constructor`. Its fields are the plan's own.
  const rootFields = [...(ownValue(sparse, rootType) || [])].filter((name) => !rootSkipped.has(name))
  return { include: [...include], fields, rootFields, types, unknown }
}
