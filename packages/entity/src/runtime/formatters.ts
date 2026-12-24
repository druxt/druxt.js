import type { SchemaField } from '@druxt/schema/types'
import type { DruxtFormatterDefaults } from './types'

/**
 * A field's formatter, given in place of its display's.
 *
 * A view's fields row or a Layout Builder field block configures a field this way.
 */
export interface DruxtFieldDisplay {
  /** The formatter, such as `string`. */
  type?: string
  /** The formatter's settings. */
  settings?: Record<string, unknown>
  /** The label, or `false` for none. */
  label?: string | false
}

/**
 * Whether a setting is unset: missing or `null`.
 *
 * An empty string is a value, such as `thousand_separator: ''` for no separator.
 */
const unset = (value: unknown): boolean => value === undefined || value === null

/**
 * Resolves a field's formatter settings. It runs once for each field.
 *
 * The settings come from three places:
 *
 * 1. Drupal's display settings, from `schema.settings.display`, come first.
 * 2. The site's defaults for the formatter, from `druxt.entity.formatters`, fill each setting the display leaves
 *    unset: missing or `null`.
 * 3. A given `display` wins over both. Its settings replace the display's.
 *
 * A `display.type` other than the schema's names another formatter. The display's settings belong to the schema's
 * formatter, so they are not read then.
 *
 * @param schema - The field's schema.
 * @param siteDefaults - The site's default settings, by formatter id.
 * @param display - A formatter given in place of the display's.
 * @returns The settings.
 *
 * @example @lang js
 * resolveFormatterSettings({ type: 'link', settings: { display: { rel: 'nofollow' } } }, { link: { rel: '', target: '_blank' } })
 * // { rel: 'nofollow', target: '_blank' }
 */
export function resolveFormatterSettings(schema: Pick<SchemaField, 'type' | 'settings'>, siteDefaults?: DruxtFormatterDefaults, display?: DruxtFieldDisplay): Record<string, unknown> {
  const type = display?.type || schema.type || ''
  const own = display?.settings ?? (!display?.type || display.type === schema.type ? schema.settings?.display : undefined)
  const settings: Record<string, unknown> = { ...(own && typeof own === 'object' && !Array.isArray(own) ? own : {}) }
  for (const [key, value] of Object.entries(siteDefaults?.[type] || {})) {
    if (unset(settings[key])) settings[key] = value
  }
  return settings
}

/**
 * Applies a given formatter to a field's schema, in place of its display's.
 *
 * The `display`'s formatter and label replace the schema's. Everything else stays, such as the field's storage and
 * cardinality. Without a `display`, the schema itself is returned.
 *
 * The settings are not set here. `resolveFormatterSettings()` resolves them.
 *
 * A string `label` sits where the display puts it, or above when the display hides it. `false` hides the label.
 *
 * @param schema - The field's schema.
 * @param display - A formatter given in place of the display's.
 * @returns The schema, with the formatter and label replaced.
 *
 * @example @lang js
 * applyDisplay({ id: 'title', type: 'string', label: { text: 'Title', position: 'hidden' } }, { type: 'string', label: 'Recipe' })
 * // { id: 'title', type: 'string', label: { text: 'Recipe', position: 'above' } }
 */
export function applyDisplay<T extends Pick<SchemaField, 'type' | 'label'>>(schema: T, display?: DruxtFieldDisplay): T {
  if (!display) return schema
  const applied = { ...schema }
  if (display.type) applied.type = display.type
  if (display.label === false) applied.label = { text: null, position: 'hidden' }
  else if (typeof display.label === 'string') applied.label = { text: display.label, position: schema.label?.position === 'inline' ? 'inline' : 'above' }
  return applied
}
