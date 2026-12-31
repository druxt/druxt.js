import { ownValue } from '@druxt/core/routes'
import type { useDruxtStore } from '@druxt/core/store'
import type { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { DruxtFieldSchema, Schema } from '@druxt/schema/types'
import { resourceError } from '../contract'
import { kindOf } from '../field'
import { applyDisplay } from '../formatters'
import type { DruxtFieldDisplay } from '../formatters'
import type { DruxtEntityModel, DruxtStandaloneField } from '../types'

/** What a standalone field loads: its schema, its value, and why nothing renders when nothing does. */
export interface DruxtStandaloneFieldData {
  /** The field's schema from the display, with the display's `config`. Undefined when the display does not show it. */
  schema?: DruxtFieldSchema
  /** The field's value, a relationship's as `{ data }`. */
  value?: unknown
  /** Whether Drupal returned the field as a relationship. */
  relationship: boolean
  /** The entity's path and internal id, when the formatter links to the entity. */
  entity?: DruxtEntityModel
  /** The entity's langcode, when asked for and Drupal returned it. */
  langcode?: string
  /**
   * Why the field renders nothing, for the development tools. Either a display does not show it, or Drupal did not
   * return it.
   */
  missing?: string
}

// The formatter kinds whose field is a JSON:API relationship. They decide when the field's storage is not known.
const RELATED = new Set(['reference', 'reference_label', 'image', 'file'])

// The attribute that holds an entity's internal id, by entity type. The id makes the entity's path when it has no
// alias.
const INTERNAL_ID: Record<string, string> = {
  node: 'drupal_internal__nid',
  taxonomy_term: 'drupal_internal__tid',
  user: 'drupal_internal__uid',
  media: 'drupal_internal__mid',
}

/**
 * Whether a formatter's settings link to the field's entity.
 *
 * They do with a string's `link_to_entity`, or with an image linked to its content. A standalone field then also
 * requests the entity's path.
 *
 * @param settings - The formatter's resolved settings.
 */
export const linksToEntity = (settings?: Record<string, unknown>): boolean => !!settings?.link_to_entity || settings?.image_link === 'content'

/**
 * Reads a display schema.
 *
 * The schema is undefined when the resource type has none for the display. When the schema filter excluded the
 * display, the display's id is given as `excluded`.
 */
const read = async (schemaStore: ReturnType<typeof useDruxtSchemaStore>, resourceType: string | undefined, mode: string, schemaType: string, langcode?: string): Promise<{ schema?: Schema, excluded?: string }> => {
  try {
    // The store turns the langcode into the prefix the site serves the language at, which keys its schemas.
    return { schema: await schemaStore.get({ resourceType, mode, schemaType, langcode }) }
  } catch (err) {
    const failure = err as { absent?: boolean, excluded?: boolean, id?: string }
    if (!failure.absent && !failure.excluded) throw err
    return failure.excluded ? { excluded: failure.id } : {}
  }
}

/**
 * Reads a standalone field's schema from the display schema of its entity.
 *
 * With a `display`, as a view's fields row gives, the display gives the formatter. A field the view display does not
 * show still renders then. Its storage facts, such as the cardinality and the storage settings, come from the default
 * form display when that holds it.
 *
 * Without a `display`, a field the view display does not show gives no schema, and a reason in `missing`. So does a
 * display the schema filter excluded, which never falls back to `default`.
 *
 * @param schemaStore - The schema store, read in setup.
 * @param field - The entity, the field and the display.
 * @param lang - The URL's language, for the language's own labels and settings.
 */
export async function loadFieldSchema(schemaStore: ReturnType<typeof useDruxtSchemaStore>, { type, field, mode = 'default', schemaType = 'view', display }: DruxtStandaloneField, lang?: string): Promise<DruxtStandaloneFieldData> {
  const { schema: view, excluded } = await read(schemaStore, type, mode, schemaType, lang)
  const entry = view?.fields.find((item) => item.id === field)
  if (view && entry) return { schema: { config: view.config, ...entry }, relationship: false }
  const missing = excluded
    ? `druxt.schema.filter excluded the ${excluded} display, so ${field} has no schema.`
    : `${field} is not in the ${type} ${mode} ${schemaType} display.`
  if (!display?.type) return { relationship: false, missing }

  const { schema: form } = await read(schemaStore, type, 'default', 'form', lang)
  const stored = form?.fields.find((item) => item.id === field)
  const [entityType = '', bundle = null] = (type || '').split('--')
  const config = { ...(view?.config || form?.config || { entityType, bundle, filter: [] }), mode, schemaType: 'view' }
  // The display's formatter is put on the field's storage. The form's widget and its settings are not the
  // formatter's, so they are left out.
  const schema: DruxtFieldSchema = {
    id: field!,
    description: stored?.description ?? null,
    label: { text: null, position: 'hidden' },
    required: stored?.required ?? false,
    type: null,
    weight: null,
    ...(typeof stored?.cardinality === 'number' ? { cardinality: stored.cardinality } : {}),
    settings: { config: stored?.settings.config || {}, display: {}, ...(stored?.settings.storage ? { storage: stored.settings.storage } : {}) },
    thirdPartySettings: {},
    config,
  }
  return { schema, relationship: false }
}

/**
 * Whether a field is a JSON:API relationship, before it is read.
 *
 * It is when its storage names a target type. Without its storage, as in a view schema, the formatter's kind decides.
 *
 * @param schema - The field's schema.
 * @param display - A formatter given in place of the display's.
 */
export const isRelated = (schema: DruxtFieldSchema, display?: DruxtFieldDisplay): boolean => {
  const storage = schema.settings?.storage
  if (storage && typeof storage === 'object') return !!storage.target_type
  return RELATED.has(kindOf(applyDisplay(schema, display)))
}

/** The store's reader of one resource, as `useDruxtStore()` gives it. */
type DruxtStore = ReturnType<typeof useDruxtStore>
/** What one read of a resource gives: the store's result. */
type ResourceResult = Awaited<ReturnType<DruxtStore['getResource']>>

/**
 * Standalone reads of one resource that wait to be sent together: their fields and includes, and the shared result.
 */
interface Batch {
  fields: Set<string>
  include: Set<string>
  result: Promise<ResourceResult>
}

// The batches waiting to be sent, by language prefix, type and id. They are kept per store, so per request on the
// server.
const batches = new WeakMap<object, Map<string, Batch>>()

/**
 * Reads a resource for a standalone field, batched with the other standalone reads of the same resource.
 *
 * The batch is every read of the resource that starts before the next task. The reads make one request, with the
 * union of their fields and includes. Each read shares the result and picks its own field from it.
 *
 * A failed request fails each read, with no request of its own. The exception is a 400 for a batch with includes.
 * Each read then tries alone, so one field's rejected include fails only its own read.
 *
 * @param store - The core store.
 * @param read - The resource, the fields and includes this read needs, and the language prefix.
 * @param read.type - The JSON:API resource type.
 * @param read.id - The resource's id.
 * @param read.fields - The fields of the resource this read needs.
 * @param read.include - The relationships this read needs included.
 * @param read.prefix - The JSON:API language prefix.
 */
async function batchedRead(store: DruxtStore, { type, id, fields, include, prefix }: { type: string, id: string, fields: string[], include: string[], prefix?: string }): Promise<ResourceResult> {
  if (!batches.has(store)) batches.set(store, new Map())
  const pending = batches.get(store)!
  const key = JSON.stringify([prefix ?? null, type, id])
  let batch = pending.get(key)
  if (!batch) {
    const created: Batch = { fields: new Set(), include: new Set(), result: Promise.resolve({}) }
    created.result = new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      pending.delete(key)
      return store.getResource({ type, id, query: { fields: { [type]: [...created.fields].join(',') }, ...(created.include.size ? { include: [...created.include].join(',') } : {}) }, prefix })
    })
    pending.set(key, created)
    batch = created
  }
  for (const name of fields) batch.fields.add(name)
  for (const name of include) batch.include.add(name)
  const shared = await batch.result
  // Drupal refused the shared request, such as for another field's include. This read is tried alone, so one field's
  // rejected include fails only its own read.
  if (shared.error?.statusCode === 400 && batch.include.size) {
    return store.getResource({ type, id, query: { fields: { [type]: fields.join(',') }, ...(include.length ? { include: include.join(',') } : {}) }, prefix })
  }
  return shared
}

/**
 * Reads a standalone field's value through the store, under the URL's language prefix.
 *
 * - It asks for a sparse fieldset of the one field, so the store answers when it holds the entity or the field.
 * - The read is batched with the entity's other standalone fields read in the same tick.
 * - A relationship is included, so its entity is in the store when it renders.
 * - A formatter that links to the entity adds the entity's path and internal id.
 * - The anchors add the entity's langcode, and so does a built-in label, which shows for an English entity alone.
 *
 * A field Drupal does not return gives no value, and a reason in `missing`.
 *
 * @param store - The core store, read in setup.
 * @param field - The entity, the field, the display, the schema loadFieldSchema() read, whether the formatter links to
 *   the entity, and whether to read the entity's langcode.
 * @param lang - The JSON:API prefix, the URL's language.
 * @throws The module's error for a denied or missing entity, without the backend URL.
 */
export async function loadFieldValue(store: DruxtStore, { type, uuid, field, display, schema, link, readLangcode }: DruxtStandaloneField & { schema: DruxtFieldSchema, link?: boolean, readLangcode?: boolean }, lang?: string): Promise<DruxtStandaloneFieldData> {
  const related = isRelated(schema, display)
  // An entity type and a field are a site's own names. Either can be one every object inherits a member for, such
  // as `constructor`, so each is read as the table's or the resource's own.
  const internal = ownValue(INTERNAL_ID, (type || '').split('--')[0]!)
  const linkFields = link ? ['path', ...(internal ? [internal] : [])] : []
  // Batched with the entity's other standalone fields read in the same tick, such as those of a views fields row.
  const result = await batchedRead(store, {
    type: type!,
    id: uuid!,
    fields: [field!, ...linkFields, ...(readLangcode ? ['langcode'] : [])],
    include: related ? [field!] : [],
    prefix: lang,
  })
  if (result.error) throw resourceError(result.error)
  const resource = result.data
  const entity: DruxtEntityModel | undefined = link && resource
    ? { type: resource.type, id: resource.id, attributes: Object.fromEntries(linkFields.filter((key) => key in (resource.attributes || {})).map((key) => [key, resource.attributes![key]])), relationships: {} }
    : undefined
  const relationship = !!resource?.relationships && Object.hasOwn(resource.relationships, field!)
  const value = relationship ? resource!.relationships![field!] : ownValue(resource?.attributes, field!)
  if (value === undefined) return { schema, relationship, missing: `Drupal did not return ${field} of ${type}.` }
  const held = readLangcode ? resource?.attributes?.langcode : undefined
  // A copy is returned, so a wrapper that writes its model never writes into the store.
  return {
    schema,
    value: JSON.parse(JSON.stringify(value)),
    relationship,
    ...(entity ? { entity: JSON.parse(JSON.stringify(entity)) } : {}),
    ...(typeof held === 'string' ? { langcode: held } : {}),
  }
}

/**
 * Tells which way a DruxtField renders, from its props.
 *
 * - Embedded: a DruxtEntity gives it its `schema`.
 * - Standalone: it names its entity with `type`, `uuid` and `field`.
 *
 * @param props - The module's props.
 * @returns `true` when standalone.
 * @throws A `TypeError` when given a schema and an entity both, or a standalone form.
 */
export function isStandalone(props: DruxtStandaloneField & { schema?: unknown }): boolean {
  const named = (['type', 'uuid', 'field'] as const).filter((key) => props[key] !== undefined)
  if (props.schema && named.length) {
    throw new TypeError(`DruxtField takes a schema, or a type, uuid and field, not both: it was given schema and ${named.join(', ')}.`)
  }
  if (props.schema) return false
  if (props.schemaType && props.schemaType !== 'view') {
    throw new TypeError(`DruxtField renders a standalone field in a view only, not the ${props.schemaType} schema type.`)
  }
  return true
}
