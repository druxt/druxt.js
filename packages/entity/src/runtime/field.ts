import { ownValue } from '@druxt/core/routes'
import type { Schema, SchemaField } from '@druxt/schema/types'
import { DRUXT_FORMATTERS } from './field-plugins'

/** The kind of output a field has, from its type, formatter or widget. */
export type DruxtFieldKind = 'boolean' | 'datetime' | 'email' | 'file' | 'image' | 'link' | 'text' | 'string' | 'number' | 'list' | 'none' | 'reference' | 'reference_id' | 'reference_label' | 'telephone' | 'unknown'

/** A field's label: its text, and where it sits. */
export interface DruxtFieldLabel {
  text?: string
  position: 'above' | 'inline' | 'hidden'
  /** A hidden label that stays in the markup for screen readers, as Drupal's `visually_hidden` position renders it. */
  visuallyHidden?: boolean
}

// The label key of each entity type core defines with a key other than `label`.
const LABEL_KEYS: Record<string, string> = {
  block_content: 'info',
  comment: 'subject',
  file: 'filename',
  media: 'name',
  menu_link_content: 'title',
  node: 'title',
  taxonomy_term: 'name',
  user: 'display_name',
}

/**
 * The formatters known to render an entity's label through another field. `druxt.entity.labelFormatters` adds to
 * them.
 */
export const DRUXT_LABEL_FORMATTERS: readonly string[] = ['title_value_field_formatter']

/**
 * Finds the attribute an entity is labelled by.
 *
 * It is the first of these:
 *
 * 1. The schema's `labelKey`, when it carries one.
 * 2. The key core gives the entity type, such as `title` for a node and `name` for a term.
 * 3. `label`.
 *
 * A user is labelled by its `display_name`, which JSON:API gives, not by its account name.
 *
 * @param type - The JSON:API resource type, such as `node--page`.
 * @param schema - The display's schema.
 * @returns The label key.
 *
 * @example @lang js
 * labelKeyFor('taxonomy_term--tags') // 'name'
 */
export function labelKeyFor(type: string, schema?: Pick<Schema, 'config'>): string {
  const key = schema?.config?.labelKey
  if (typeof key === 'string' && key) return key
  const entityType = schema?.config?.entityType || type.split('--')[0]!
  // An entity type is Drupal's own name. One every object inherits a member for, such as `constructor`, has the label
  // key of any type Druxt does not know.
  return ownValue(LABEL_KEYS, entityType) || 'label'
}

/**
 * Gets the CSS classes for an entity, from its schema.
 *
 * They are the id, resource type, entity type, bundle, display mode and schema type.
 *
 * @param schema - The display's schema.
 * @returns The classes, space separated, or `undefined` without a schema.
 */
export function classesFor(schema?: Schema): string | undefined {
  if (!schema) return undefined
  return [
    schema.id,
    schema.resourceType,
    schema.config.entityType,
    schema.config.bundle,
    schema.config.mode,
    schema.config.schemaType,
  ].filter(Boolean).join(' ')
}

/**
 * Gets a field's value as an array of items, for rendering.
 *
 * A relationship's items are mapped to `{ type, uuid, mode }`. The mode is the field's `view_mode` display setting,
 * or `default`. An item also has the relationship's `meta` when it has one.
 *
 * @param value - The field's value, or a relationship's `{ data }`.
 * @param relationship - Whether the field is a relationship.
 * @param schema - The field's schema.
 * @returns The items, empty for `undefined` and `null`.
 */
export function itemsFor(value: unknown, relationship: boolean, schema?: Pick<SchemaField, 'settings'>): unknown[] {
  if (typeof value === 'undefined' || value === null) return []
  if (relationship) {
    const { data } = value as { data?: unknown }
    if (typeof data === 'undefined' || data === null) return []
    type Item = { type?: string, id?: string, meta?: Record<string, unknown>, data?: { type?: string, id?: string } }
    const items = (Array.isArray(data) ? data : [data]) as Item[]
    return items.map((item) => ({
      type: item.type || item.data?.type,
      uuid: item.id || item.data?.id,
      mode: schema?.settings?.display?.view_mode || 'default',
      // The relationship's own data, such as an image's `alt`, `width` and `height`.
      ...(item.meta ? { meta: item.meta } : {}),
    }))
  }
  return Array.isArray(value) ? [...value] : [value]
}

/**
 * Drupal's labels for the core base fields.
 *
 * JSON:API does not carry them, because a base field has no field config. A label for each language needs a Druxt
 * Drupal module endpoint, planned for 2.1.0.
 */
export const DRUXT_BASE_FIELD_LABELS: Readonly<Record<string, string>> = {
  created: 'Authored on',
  langcode: 'Language',
  moderation_state: 'Moderation state',
  path: 'URL alias',
  promote: 'Promoted to front page',
  status: 'Published',
  sticky: 'Sticky at top of lists',
  title: 'Title',
  uid: 'Authored by',
}

/** Drupal's base field labels for the entity types where they differ from the node's, by entity type. */
export const DRUXT_ENTITY_BASE_FIELD_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  media: { name: 'Name' },
  taxonomy_term: { name: 'Name', description: 'Description' },
  user: { created: 'Created', mail: 'Email', name: 'Name', status: 'User status' },
}

/**
 * Turns a field id into words, as core names a field it has no label for: `revision_log` is `Revision log`.
 *
 * @param id - The field id.
 * @returns The words.
 */
const words = (id: string): string => {
  const text = id.replace(/^field_/, '').replace(/_+/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.substring(1)
}

/**
 * Gets a field's label.
 *
 * Without text from Drupal:
 *
 * - A core base field takes Drupal's label for its entity type, such as `Authored by` for a node's `uid` or
 *   `User status` for a user's `status`.
 * - A form field takes its id as words.
 * - The labels are English. So a view of an entity in another language shows none, until 2.1.0 reads Drupal's
 *   translations.
 * - A view field still without text is hidden.
 *
 * The positions:
 *
 * - Drupal's `visually_hidden` position is `hidden`, with `visuallyHidden`, so the label stays for screen readers.
 * - Drupal's `hidden` position renders no label in a view.
 *
 * @param schema - The field's schema.
 * @param schemaType - `view` or `form`.
 * @param context - The field's entity type, and the entity's langcode.
 * @param context.entityType - The entity type, such as `user`, for its own base field labels.
 * @param context.langcode - The entity's langcode. A view in a language other than English shows no built-in label.
 * @returns The label's text and position.
 */
export function labelFor(schema: Pick<SchemaField, 'id' | 'label'>, schemaType?: string, { entityType, langcode }: { entityType?: string, langcode?: string } = {}): DruxtFieldLabel {
  const english = !langcode || langcode === 'en' || langcode.startsWith('en-')
  // A field and an entity type are Drupal's own names. Each has a built-in label only when the tables list it.
  const builtIn = schemaType === 'form' || english ? (entityType && ownValue(ownValue(DRUXT_ENTITY_BASE_FIELD_LABELS, entityType), schema.id)) || ownValue(DRUXT_BASE_FIELD_LABELS, schema.id) : undefined
  const text = schema.label?.text || builtIn || (schemaType === 'form' ? words(schema.id) : undefined)
  const position = schema.label?.position
  if (!text) return { position: 'hidden' }
  if (position === 'visually_hidden') return { text, position: 'hidden', visuallyHidden: true }
  return { text, position: position === 'inline' || position === 'hidden' ? position : 'above' }
}

/**
 * Whether a view field's label is one of the built-in English ones, so the entity's language decides if it shows.
 *
 * @param schema - The field's schema.
 */
export const hasBuiltInLabel = (schema: Pick<SchemaField, 'id' | 'label'> & { config?: { entityType?: string } }): boolean =>
  !schema.label?.text && !!labelFor(schema, 'view', { entityType: schema.config?.entityType }).text

/**
 * Finds the kind of output a field has, from its schema type. The type is the formatter in a view and the widget in a
 * form.
 *
 * - A formatter core ships has the kind the coverage matrix, `DRUXT_FORMATTERS`, gives it. The kind `none` renders
 *   nothing, such as a feed's formatter.
 * - Any other type is read from its name.
 *
 * @param schema - The field's schema.
 * @returns The kind, `unknown` when the type is `null` or not recognized.
 */
export function kindOf(schema: Pick<SchemaField, 'type'>): DruxtFieldKind {
  const type = schema.type
  if (!type) return 'unknown'
  const known = Object.hasOwn(DRUXT_FORMATTERS, type) ? DRUXT_FORMATTERS[type]!.kind : undefined
  if (known) return known
  // Layout Paragraphs' formatter. The paragraphs render as nested entities in order, without the layout. The contrib
  // module's own wrapper renders the layout.
  if (type === 'layout_paragraphs') return 'reference'
  if (type === 'entity_reference_label') return 'reference_label'
  if (type === 'entity_reference_entity_id') return 'reference_id'
  if (type === 'email_mailto') return 'email'
  if (type === 'telephone_link') return 'telephone'
  if (type.startsWith('entity_reference')) return 'reference'
  if (type.startsWith('boolean')) return 'boolean'
  if (type.startsWith('date') || type.startsWith('timestamp')) return 'datetime'
  if (type.startsWith('image') || type.startsWith('responsive_image')) return 'image'
  if (type.startsWith('file')) return 'file'
  if (type.startsWith('link')) return 'link'
  if (type.startsWith('text')) return 'text'
  // `basic_string` is the formatter of a long plain text field, `string_long`.
  if (type.startsWith('string') || type.startsWith('language') || type === 'basic_string') return 'string'
  if (type.startsWith('number') || type.startsWith('integer') || type.startsWith('decimal') || type.startsWith('float')) return 'number'
  if (type.startsWith('list')) return 'list'
  return 'unknown'
}

/**
 * Whether a field holds several values.
 *
 * The schema's cardinality decides when it has one. Any cardinality but one is multiple.
 *
 * Without a cardinality, the value decides. It is multiple when it is an array, or a relationship with an array for
 * its `data`.
 *
 * @param schema - The field's schema.
 * @param value - The field's value.
 * @returns `true` if the field is multiple.
 */
export function isMultiple(schema: Pick<SchemaField, 'cardinality'> | undefined, value: unknown): boolean {
  const cardinality = schema?.cardinality
  if (typeof cardinality === 'number') return cardinality !== 1
  return Array.isArray(value) || Array.isArray((value as { data?: unknown } | undefined | null)?.data)
}
