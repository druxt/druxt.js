import type { Schema, SchemaField } from '@druxt/schema/types'
import type { DruxtFormatterDefaults, DruxtHeading } from '../types'
import { kindOf } from '../field'
import { resolveFormatterSettings } from '../formatters'
import { targetTypes } from './include'
import { decodeEntities, DEFAULT_TRIM_LENGTH, stripTags, trimHtml } from './items'

// The formatters whose output is a text field's processed HTML.
const TEXT_FORMATTERS = new Set(['text_default', 'text_trimmed', 'text_summary_or_trimmed'])

// An `h2` to `h6` element and its content. Drupal's filtered HTML closes its headings.
const HEADING = /<h([2-6])(\s[^>]*)?>([\s\S]*?)<\/h\1\s*>/gi
const ID = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i

/** A heading's own id, if it has one. */
const ownId = (attrs: string): string | undefined => {
  const match = ID.exec(attrs)
  return match ? (match[1] ?? match[2] ?? match[3]) || undefined : undefined
}

// Letters that have no accent to drop, and the ASCII each becomes.
const LETTERS: Record<string, string> = { 'ß': 'ss', 'æ': 'ae', 'ø': 'o', 'œ': 'oe', 'đ': 'd', 'ł': 'l', 'þ': 'th' }

/**
 * Turns a heading's text into an id.
 *
 * The text is transliterated to ASCII as Drupal does, so a shared link needs no percent-encoding. It is put in lower
 * case, its accents are dropped, and its letters and digits are joined by hyphens. The id is `heading` when no letter
 * or digit is left.
 *
 * @param text - The heading's text.
 * @returns The id.
 *
 * @example @lang js
 * headingSlug('Method & tips') // 'method-tips'
 */
export function headingSlug(text: string): string {
  return text.toLowerCase().replace(/./gu, (char) => LETTERS[char] ?? char).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'heading'
}

/**
 * Gets the HTML a text formatter renders for an item, before any heading id.
 *
 * It is the `processed` HTML. `text_trimmed` and `text_summary_or_trimmed` trim it to the formatter's `trim_length`.
 *
 * It is undefined when the formatter renders no HTML: for a raw value, or for a summary, which renders as text.
 *
 * @param item - The text item.
 * @param type - The formatter.
 * @param settings - The formatter's resolved settings.
 * @returns The HTML, or undefined.
 */
export function textMarkup(item: unknown, type: string | null | undefined, settings: Record<string, unknown> = {}): string | undefined {
  if (typeof item !== 'object' || item === null) return undefined
  const { processed, summary } = item as { processed?: unknown, summary?: unknown }
  if (type === 'text_summary_or_trimmed' && typeof summary === 'string' && summary.trim()) return undefined
  if (typeof processed !== 'string') return undefined
  const trimmed = type === 'text_trimmed' || type === 'text_summary_or_trimmed'
  return trimmed ? trimHtml(processed, Number(settings.trim_length) || DEFAULT_TRIM_LENGTH) : processed
}

/**
 * Gives each `h2` to `h6` in filtered HTML an `id` made from its text, when it has none.
 *
 * - With `add` false, no id is added.
 * - An id is deduplicated against `used` with a numeric suffix: `method`, `method-1`, `method-2`.
 * - A heading's own `id` is kept.
 *
 * It is a pure function of its input, so the server and the browser give the same ids.
 *
 * @param html - Drupal's filtered HTML.
 * @param field - The field the HTML belongs to.
 * @param used - The ids taken in the entity, which it adds to.
 * @param add - Whether to add ids. Without it, only the headings with an id of their own are listed.
 * @param prefix - What each added id starts with, such as `e1e1e1e1-` for an entity other than the route's.
 * @returns The HTML, with the ids, and its headings in document order.
 *
 * @example @lang js
 * addHeadingIds('<h2>Method</h2>', 'body', new Set())
 * // { html: '<h2 id="method">Method</h2>', headings: [{ id: 'method', text: 'Method', level: 2, field: 'body' }] }
 */
export function addHeadingIds(html: string, field: string, used: Set<string>, add = true, prefix = ''): { html: string, headings: DruxtHeading[] } {
  const headings: DruxtHeading[] = []
  const out = html.replace(HEADING, (element, level: string, attrs: string | undefined, content: string) => {
    const text = decodeEntities(stripTags(content)).replace(/\s+/g, ' ').trim()
    const own = ownId(attrs || '')
    if (own || !add) {
      if (own) headings.push({ id: own, text, level: Number(level), field })
      return element
    }
    const base = `${prefix}${headingSlug(text)}`
    let id = base
    for (let n = 1; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    headings.push({ id, text, level: Number(level), field })
    return `<h${level} id="${id}"${attrs || ''}>${content}</h${level}>`
  })
  return { html: out, headings }
}

/**
 * What `entityHeadings()` gives: the headings in order, and each text item's HTML with its ids, by field and delta.
 */
export interface DruxtEntityHeadings {
  headings: DruxtHeading[]
  markup: Record<string, Array<string | undefined>>
}

/**
 * Lists the headings in an entity's rendered text fields, in the display's order.
 *
 * It also gives each item's HTML with the ids, so the fields render the same ids the list names.
 *
 * Every heading's own id is claimed first, so an added id never repeats it.
 *
 * @param model - The entity.
 * @param schema - The view display's schema.
 * @param options - Whether to add ids, their prefix, and the site's formatter defaults.
 * @param options.add - Whether to add ids, `druxt.entity.headingIds`.
 * @param options.prefix - What each added id starts with.
 * @param options.formatters - The site's formatter defaults, which fill the display's settings.
 * @returns The headings and the HTML.
 */
export function entityHeadings(model: { attributes?: Record<string, unknown> } | undefined, schema: Pick<Schema, 'fields'> | undefined, { add = true, prefix = '', formatters, used = new Set<string>() }: { add?: boolean, prefix?: string, formatters?: DruxtFormatterDefaults, used?: Set<string> } = {}): DruxtEntityHeadings {
  const texts = textItems(model, schema, formatters)
  claimOwnIds(texts, used)
  return addIds(texts, used, add, prefix)
}

/** A text field's items as the formatter renders them, before any heading id. */
type TextItems = Array<[SchemaField, Array<string | undefined>]>

const textItems = (model: { attributes?: Record<string, unknown> } | undefined, schema: Pick<Schema, 'fields'> | undefined, formatters?: DruxtFormatterDefaults): TextItems => (schema?.fields || [])
  .filter((field) => !!field.type && TEXT_FORMATTERS.has(field.type))
  .map((field) => {
    const value = model?.attributes?.[field.id]
    const items = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]
    const settings = resolveFormatterSettings(field, formatters)
    return [field, items.map((item) => textMarkup(item, field.type, settings))]
  })

/** Claims every heading's own id first, so an added id never repeats one. */
const claimOwnIds = (texts: TextItems, used: Set<string>): void => {
  for (const [, items] of texts) {
    for (const html of items) for (const match of (html || '').matchAll(HEADING)) {
      const own = ownId(match[2] || '')
      if (own) used.add(own)
    }
  }
}

const addIds = (texts: TextItems, used: Set<string>, add: boolean, prefix: string, entity?: { type: string, id: string }): DruxtEntityHeadings => {
  const headings: DruxtHeading[] = []
  const markup: Record<string, Array<string | undefined>> = {}
  for (const [field, items] of texts) {
    markup[field.id] = items.map((html) => {
      if (html === undefined) return undefined
      const result = addHeadingIds(html, field.id, used, add, prefix)
      headings.push(...(entity ? result.headings.map((heading) => ({ ...heading, entity })) : result.headings))
      return result.html
    })
  }
  return { headings, markup }
}

/**
 * An entity in a heading subtree, in document order: the root, then each entity rendered inside it in a view mode.
 */
export interface DruxtHeadingEntry {
  type: string
  id: string
  /**
   * The id of the view display it renders through, as the schema store keys it. Empty for the root, whose display is
   * its own.
   */
  schema: string
}

/** A resource as the walk needs it: its type, id and relationships. */
interface Walked {
  type: string
  /** None for a new entity, which renders inside nothing. */
  id?: string
  relationships?: Record<string, { data?: unknown } | undefined>
}

/** How many levels of nested entities a subtree walk follows. */
const WALK_DEPTH = 6

/**
 * Lists the entities the root renders inside it, in document order.
 *
 * It goes through the root's fields in display order. A reference rendered in a view mode adds each target it can
 * find, then the targets of the target's own display, and so on. Such a reference is one rendered by
 * `entity_reference_entity_view`, or by a formatter Druxt does not know.
 *
 * A label or a file is not an entity rendered inside. An entity is listed once, the first time it is reached.
 *
 * @param root - The root entity.
 * @param schema - The root's view display.
 * @param options - How to find a target, in the document or the store, and how to read a target's display.
 * @returns The entries, the root first.
 */
export async function headingSubtree(root: Walked, schema: Pick<Schema, 'fields'> | undefined, { find, read }: { find: (type: string, id: string) => Walked | undefined, read: (type: string, mode: string) => Promise<Pick<Schema, 'fields'> | undefined> }): Promise<DruxtHeadingEntry[]> {
  const entries: DruxtHeadingEntry[] = [{ type: root.type, id: root.id || '', schema: '' }]
  const seen = new Set([`${root.type}:${root.id || ''}`])
  const visit = async (model: Walked, display: Pick<Schema, 'fields'> | undefined, level: number): Promise<void> => {
    if (!display || level > WALK_DEPTH) return
    for (const field of display.fields) {
      if (!field.type) continue
      const kind = kindOf(field)
      const types = targetTypes(field)
      if (kind !== 'reference' && !(kind === 'unknown' && types)) continue
      const data = (model.relationships?.[field.id] as { data?: unknown } | undefined)?.data
      const targets = (Array.isArray(data) ? data : data ? [data] : []) as Array<{ type?: string, id?: string }>
      const mode = (field.settings?.display?.view_mode as string | undefined) || 'default'
      for (const { type, id } of targets) {
        if (!type || !id || seen.has(`${type}:${id}`)) continue
        seen.add(`${type}:${id}`)
        const entity = find(type, id)
        if (!entity) continue
        const nested = await read(type, mode)
        if (!nested) continue
        entries.push({ type, id, schema: `${type}--${mode}--view` })
        await visit(entity, nested, level + 1)
      }
    }
  }
  await visit(root, schema, 1)
  return entries
}

/**
 * What `treeHeadings()` gives: the subtree's headings in order, each text item's HTML with its ids by entity and
 * field, and the prefix.
 */
export interface DruxtHeadingTree {
  prefix: string
  headings: DruxtHeading[]
  /** By `type:id`, then by field and delta. */
  markup: Record<string, Record<string, Array<string | undefined>>>
}

/**
 * Lists the headings across a subtree's entities.
 *
 * - The ids are deduplicated with one counter, in document order.
 * - Each heading names its entity.
 * - Every heading's own id across the subtree is claimed first.
 *
 * So the root lists the headings of the entities rendered inside it, and each entity renders the ids the list names.
 *
 * @param entries - The subtree's entities with their models and displays, in document order.
 * @param options - The prefix of each added id, the site's formatter defaults, and whether to add ids.
 */
export function treeHeadings(entries: Array<{ type: string, id: string, model: { attributes?: Record<string, unknown> }, schema: Pick<Schema, 'fields'> }>, { prefix = '', formatters, add = true }: { prefix?: string, formatters?: DruxtFormatterDefaults, add?: boolean } = {}): DruxtHeadingTree {
  const texts = entries.map((entry) => [entry, textItems(entry.model, entry.schema, formatters)] as const)
  const used = new Set<string>()
  for (const [, items] of texts) claimOwnIds(items, used)
  const headings: DruxtHeading[] = []
  const markup: Record<string, Record<string, Array<string | undefined>>> = {}
  for (const [entry, items] of texts) {
    const result = addIds(items, used, add, prefix, { type: entry.type, id: entry.id })
    headings.push(...result.headings)
    markup[`${entry.type}:${entry.id}`] = result.markup
  }
  return { prefix, headings, markup }
}
