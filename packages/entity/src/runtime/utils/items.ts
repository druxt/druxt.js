import { druxtClassNames } from '@druxt/core/classes'
import { isFilePath } from '@druxt/core/files'
import { ownValue } from '@druxt/core/routes'
import type { SchemaField } from '@druxt/schema/types'
import { labelKeyFor } from '../field'

// The decisions behind DruxtField's default item output. They are kept apart from the render functions, so they can
// be tested without Vue or Nuxt.

/** The field schema parts the item helpers read. */
type FieldSettings = Pick<SchemaField, 'settings'> & { type?: string | null }

/** The display (formatter or widget) settings of a field. */
const display = (schema: FieldSettings): Record<string, unknown> => schema.settings?.display || {}
/** The field's own settings. */
const config = (schema: FieldSettings): Record<string, unknown> => schema.settings?.config || {}

/** The trim length `text_trimmed` and `text_summary_or_trimmed` use when the formatter sets none, as Drupal does. */
export const DEFAULT_TRIM_LENGTH = 600

/**
 * Puts a path under the URL's language prefix: `/<lang><path>`.
 *
 * The path is returned as it is without a language, or when it already carries the prefix.
 *
 * @param path - A path starting with `/`.
 * @param lang - The URL's language prefix.
 * @returns The prefixed path.
 *
 * @example @lang js
 * localPath('/about', 'es') // '/es/about'
 */
export function localPath(path: string, lang?: string): string {
  if (!lang || path === `/${lang}` || path.startsWith(`/${lang}/`)) return path
  return `/${lang}${path === '/' ? '' : path}`
}

/** Where a link item points: a route for a path on the site, or an `href` for anything else. */
export type DruxtLinkTarget = { to: string } | { href: string }

/**
 * Finds where a link field's URI points.
 *
 * - `internal:`, `entity:` and `base:` URIs and plain paths are routes on the site, under the URL's language prefix.
 * - A fragment or a query alone, such as `internal:#details`, is a route on the current page.
 * - A path to a Drupal file is an `href`, under no prefix: Drupal serves it, never the site's router.
 * - `http`, `https`, `ftp`, `mailto` and `tel` URIs, and protocol-relative ones, are `href`s.
 * - Anything else, such as `route:<nolink>` or a `javascript:` URI, points nowhere.
 *
 * The site's own rule is asked first, for a path and for an absolute URL. `useDruxtSiteLink()` gives it: it knows
 * where the site serves Drupal's files, and which hosts are the site's.
 *
 * @param uri - The link item's `uri`.
 * @param lang - The URL's language prefix.
 * @param site - The site's rule for a URL, or none.
 * @returns The target, or `undefined` for none.
 */
export function linkTarget(uri: unknown, lang?: string, site?: (url: string) => DruxtLinkTarget | undefined): DruxtLinkTarget | undefined {
  if (typeof uri !== 'string' || !uri) return undefined
  if (/^(?:(?:https?|ftp):)?\/\//i.test(uri)) return site?.(uri) ?? { href: uri }
  if (/^(?:mailto|tel):/i.test(uri)) return { href: uri }
  if (uri === 'route:<front>') return { to: localPath('/', lang) }
  const path = uri.startsWith('internal:')
    ? uri.slice('internal:'.length)
    : uri.startsWith('entity:')
      ? `/${uri.slice('entity:'.length)}`
      : uri.startsWith('base:') ? `/${uri.slice('base:'.length).replace(/^\/+/, '')}` : uri
  // A fragment or a query alone is on the current page, so the router resolves it against the current route.
  if (/^[?#]/.test(path)) return { to: path }
  // A path on the site, never one that starts another scheme.
  if (!path.startsWith('/') || path.startsWith('//')) return undefined
  const own = site?.(path)
  if (own) return own
  return isFilePath(path.split(/[?#]/)[0]!) ? { href: path } : { to: localPath(path, lang) }
}

/**
 * Makes the scan that finds the `>` ending the tag a `<` starts: the first one outside a quoted attribute value.
 *
 * A quote that never closes leaves the first `>`, and so does a tag with no `>` outside its quoted values. The scan
 * gives -1 when no `>` follows.
 *
 * One scan serves one text. A tag that ends at its first `>` is read past that `>` first, and a tag can be asked for
 * inside one already read. The scan keeps what such a reading found at each place it read, and a later reading that
 * comes to one of those places takes it. So splitting a text into its tags takes time in proportion to its length,
 * whatever the text.
 *
 * @param html - The text.
 * @returns The scan: given the place of a `<`, it gives the place of the `>` that ends its tag.
 */
export function tagEnds(html: string): (open: number) => number {
  // What a reading found, for each place it read outside a quoted value: the place after the `>`, or -1 for none.
  let known: Int32Array | undefined
  // Where the readings that kept nothing have read to.
  let read = 0
  // Gives the place after the first `>` outside a quoted value, or -1. With `keep`, that is kept at each place read.
  const scan = (from: number, keep?: number): number => {
    for (let at = from; at < html.length; at++) {
      if (known?.[at]) return known[at]!
      if (keep) known![at] = keep
      const char = html[at]
      if (char === '>') return at + 1
      if (char !== '=') continue
      let value = at + 1
      while (value < html.length && /\s/.test(html[value]!)) value++
      const quote = html[value]
      if (quote !== '"' && quote !== "'") continue
      const closed = html.indexOf(quote, value + 1)
      if (closed < 0) return -1
      at = closed
    }
    return -1
  }
  return (open) => {
    const first = html.indexOf('>', open)
    if (first < 0) return -1
    const after = scan(open + 1)
    if (after < 0 || open < read) {
      // The tag ends at its first `>`, or starts in a part already read. The same reading again keeps what it found.
      known ??= new Int32Array(html.length)
      scan(open + 1, after)
    } else {
      read = after
    }
    return after < 0 ? first : after - 1
  }
}

/** Splits HTML into its tags and the text between them, in one pass. A `<` that no `>` follows is text. */
function splitTags(html: string): Array<{ tag: boolean, text: string }> {
  const parts: Array<{ tag: boolean, text: string }> = []
  const tagEnd = tagEnds(html)
  let at = 0
  while (at < html.length) {
    const open = html.indexOf('<', at)
    const close = open < 0 ? -1 : tagEnd(open)
    if (close < 0) {
      parts.push({ tag: false, text: html.slice(at) })
      break
    }
    if (open > at) parts.push({ tag: false, text: html.slice(at, open) })
    parts.push({ tag: true, text: html.slice(open, close + 1) })
    at = close + 1
  }
  return parts
}

/**
 * Removes the HTML tags from text, for output as text, never as HTML.
 *
 * A tag that never closes is removed to the end of the text.
 *
 * @param html - The text.
 * @returns The text with every tag removed.
 */
export function stripTags(html: string): string {
  const text = splitTags(html).filter((part) => !part.tag).map((part) => part.text).join('')
  return text.split('<', 1)[0]!
}

// Elements with no closing tag.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/**
 * Trims HTML to a number of text characters, and closes its open elements.
 *
 * - It cuts only in text, at the last space before the length when there is one.
 * - It counts an entity as one character.
 * - It splits no word.
 *
 * Given HTML Drupal has already filtered, the result is a part of it, so it is as safe as the whole.
 *
 * @param html - Filtered HTML, such as a text field's `processed` value.
 * @param length - The number of text characters to keep.
 * @returns The trimmed HTML.
 *
 * @example @lang js
 * trimHtml('<p>Druxt renders Drupal.</p>', 15) // '<p>Druxt renders</p>'
 */
export function trimHtml(html: string, length: number): string {
  const open: string[] = []
  let out = ''
  let left = length
  for (const { tag: isTag, text: token } of splitTags(html)) {
    if (isTag) {
      const tag = /^<(\/)?([a-z][a-z0-9-]*)/i.exec(token)
      if (tag) {
        const name = tag[2]!.toLowerCase()
        if (tag[1]) {
          const at = open.lastIndexOf(name)
          if (at !== -1) open.splice(at)
        } else if (!VOID.has(name) && !token.endsWith('/>')) {
          open.push(name)
        }
      }
      out += token
      continue
    }
    // The text's characters. An entity counts as one.
    const chars = token.match(/&[a-z0-9#]+;|[\s\S]/gi) || []
    if (chars.length <= left) {
      out += token
      left -= chars.length
      continue
    }
    // The cut goes at a word's end. That is the cut itself when a space follows it, else the last space before it.
    // With no space in this text, nothing of it is kept when text came before, so a word is never split.
    let end = left
    if (!/\s/.test(chars[left]!)) {
      const space = chars.slice(0, left).findLastIndex((char) => /\s/.test(char))
      end = space >= 0 ? space : left < length ? 0 : left
    }
    out += chars.slice(0, end).join('').trimEnd()
    return out + open.reverse().map((name) => `</${name}>`).join('')
  }
  return out
}

/**
 * Gets a `list_*` item's output.
 *
 * It is the allowed value's label when the schema carries the allowed values, else the key. `list_key` always renders
 * the key.
 *
 * Drupal stores allowed values as a map of keys to labels, or as a list of `{ value, label }`. Both are read.
 *
 * @param schema - The field's schema.
 * @param key - The item, the stored key.
 * @returns The text to render.
 */
export function listLabel(schema: FieldSettings, key: unknown): string {
  const text = String(key ?? '')
  if (schema.type === 'list_key') return text
  const settings = schema.settings as (FieldSettings['settings'] & { allowed_values?: unknown }) | undefined
  const allowed = settings?.allowed_values ?? settings?.storage?.allowed_values
  if (Array.isArray(allowed)) {
    const found = (allowed as Array<{ value?: unknown, label?: unknown }>).find((option) => String(option?.value) === text)
    return found?.label !== undefined ? String(found.label) : text
  }
  if (allowed && typeof allowed === 'object') {
    // The field's own values alone, so a key such as `constructor` never reads what every object has.
    const label = Object.hasOwn(allowed, text) ? (allowed as Record<string, unknown>)[text] : undefined
    return label !== undefined && label !== null ? String(label) : text
  }
  return text
}

/**
 * Gets a number item's prefix and suffix, from the field's settings.
 *
 * They are given only when the formatter's `prefix_suffix` setting shows them. A `singular|plural` pair gives the
 * singular for one.
 *
 * @param schema - The field's schema.
 * @param value - The item.
 * @returns The prefix and suffix, each empty when not shown.
 */
export function numberAffixes(schema: FieldSettings, value: unknown): { prefix: string, suffix: string } {
  if (!display(schema).prefix_suffix) return { prefix: '', suffix: '' }
  const pick = (affix: unknown) => {
    if (typeof affix !== 'string' || !affix) return ''
    const [singular, plural] = affix.split('|')
    return plural !== undefined && Number(value) !== 1 ? plural : singular!
  }
  return { prefix: pick(config(schema).prefix), suffix: pick(config(schema).suffix) }
}

// The boolean formatter's formats, as Drupal names them.
const BOOLEAN_FORMATS: Record<string, [string, string]> = {
  'yes-no': ['Yes', 'No'],
  'true-false': ['True', 'False'],
  'on-off': ['On', 'Off'],
  'enabled-disabled': ['Enabled', 'Disabled'],
  '1-0': ['1', '0'],
  'unicode-yes-no': ['✔', '✖'],
}

/**
 * Gets a boolean item's output: the formatter's on or off label.
 *
 * - The `default` format uses the field's `on_label` and `off_label`.
 * - The `custom` format uses the formatter's own labels.
 * - The other formats use their fixed pair.
 *
 * @param schema - The field's schema.
 * @param value - The item.
 * @returns The label.
 */
export function booleanLabel(schema: FieldSettings, value: unknown): string {
  const format = display(schema).format as string | undefined
  const pair: [unknown, unknown] = format === 'custom'
    ? [display(schema).format_custom_true, display(schema).format_custom_false]
    : ownValue(BOOLEAN_FORMATS, format || '') || [config(schema).on_label || 'On', config(schema).off_label || 'Off']
  return String((value ? pair[0] : pair[1]) ?? '')
}

/**
 * Gets a date item's machine-readable value and its text.
 *
 * The text uses the language's medium date, and the short time when the value has one. It is in the formatter's time
 * zone, or UTC. So the server and the browser render the same text.
 *
 * A date and time with no offset is UTC. A value that is not a date is its own text.
 *
 * @param value - An ISO 8601 date, date and time, or timestamp in seconds.
 * @param options - The language, and the time zone.
 * @param options.lang - The language for the text.
 * @param options.timezone - The time zone, `UTC` when not set.
 * @returns `datetime` for the `<time>` element's attribute, and the text.
 */
export function formatDate(value: unknown, { lang, timezone }: { lang?: string, timezone?: string } = {}): { datetime: string, text: string } {
  const raw = typeof value === 'number' ? new Date(value * 1000).toISOString() : String(value ?? '')
  const timed = /T|\d:\d/.test(raw)
  // A date and time with no offset is read as UTC, as Drupal stores it. It is not read in the reader's time zone.
  const date = new Date(timed && !/(?:[+-]\d\d:?\d\d|Z)$/i.test(raw) ? `${raw}Z` : raw)
  if (!raw || Number.isNaN(date.getTime())) return { datetime: raw, text: raw }
  const options: Intl.DateTimeFormatOptions = timed
    ? { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone || 'UTC' }
    : { dateStyle: 'medium', timeZone: 'UTC' }
  let text: string
  try {
    text = new Intl.DateTimeFormat(lang || 'en', options).format(date)
  } catch {
    // An unknown language or time zone.
    text = new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(date)
  }
  return { datetime: raw, text }
}

/**
 * Splits a date and time item's value into the part for a `datetime-local` input, and its offset.
 *
 * @param value - An ISO 8601 date and time, such as `2021-10-25T00:48:44+00:00`.
 * @returns The local part, and the offset (`+00:00`, `Z`) or an empty string.
 */
export function splitOffset(value: unknown): { local: string, offset: string } {
  const match = /^(.*?)([+-]\d\d:\d\d|Z)?$/.exec(typeof value === 'string' ? value : '')
  return { local: match?.[1] || '', offset: match?.[2] || '' }
}

/**
 * Whether a date field holds a date only.
 *
 * It does when its storage's `datetime_type` is `date`, or when its value has no time.
 *
 * @param schema - The field's schema.
 * @param value - The item.
 * @returns `true` for a date-only field.
 */
export function isDateOnly(schema: FieldSettings, value: unknown): boolean {
  const type = schema.settings?.storage?.datetime_type ?? config(schema).datetime_type
  return type === 'date' || (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value))
}

/**
 * Turns a date or date and time input's value into the value Drupal's JSON:API accepts.
 *
 * That is `Y-m-d` for a date only, else RFC 3339 with seconds and an offset.
 *
 * @param input - The input's value: `Y-m-d`, or `Y-m-dTH:i` or `Y-m-dTH:i:s` from a `datetime-local` input.
 * @param offset - The original value's offset, `+00:00` when it had none.
 * @param dateOnly - Whether the field holds a date only.
 * @returns The value to write, or `undefined` for an empty input.
 *
 * @example @lang js
 * toDrupalDate('2021-07-03T16:20', '+10:00') // '2021-07-03T16:20:00+10:00'
 */
export function toDrupalDate(input: string, offset = '', dateOnly = false): string | undefined {
  if (!input) return undefined
  if (dateOnly) return input.slice(0, 10)
  const local = /T\d\d:\d\d$/.test(input) ? `${input}:00` : input
  return `${local}${offset || '+00:00'}`
}

/**
 * Reads a number input's value, in the type the field's value has.
 *
 * - A string stays a string. JSON:API gives decimals as strings, so the scale is kept.
 * - Any other value becomes a number.
 * - A new value is a string when the field's storage, or else its config, has a scale, as a decimal's does.
 *
 * @param input - The input's value.
 * @param item - The value before the edit.
 * @param schema - The field's schema.
 * @returns The value to write, or `undefined` for an empty input.
 */
export function toNumber(input: string, item: unknown, schema: FieldSettings): string | number | undefined {
  if (input === '') return undefined
  const scale = schema.settings?.storage?.scale ?? config(schema).scale
  const string = typeof item === 'string' || ((item === undefined || item === null) && scale !== undefined && scale !== null)
  return string ? input : Number(input)
}

// Common named entities. Numeric entities are decoded by their code point.
// cspell:ignore hellip ldquo lsquo ndash rdquo rsquo (HTML entity names)
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201C', rdquo: '\u201D', copy: '\u00A9', reg: '\u00AE' }

/**
 * Decodes the HTML entities in text, for output as text.
 *
 * Named entities outside a common set are left as they are.
 *
 * @param value - The text.
 * @returns The decoded text.
 *
 * @example @lang js
 * decodeEntities('Fish &amp; chips') // 'Fish & chips'
 */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name[0] === '#') {
      const code = name[1]?.toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
      return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : entity
    }
    // Only a name of the table's own, never one every object inherits, such as `constructor`.
    const key = name.toLowerCase()
    return Object.hasOwn(ENTITIES, key) ? ENTITIES[key]! : entity
  })
}

/**
 * Gets a default item's classes.
 *
 * They are `druxt-field__item`, with modifiers for the kind, the formatter or widget, the field id, and a multiple
 * field. A class is listed once.
 *
 * The naming rules are those of `druxtClassNames()`, from `@druxt/core/classes`, before any policy.
 *
 * @param kind - The field's kind.
 * @param schema - The field's schema.
 * @param schema.id - The field id.
 * @param schema.type - The formatter or widget.
 * @param multiple - Whether the field holds several values.
 * @returns The classes.
 *
 * @example @lang js
 * itemClasses('image', { id: 'field_image', type: 'image' }, false)
 * // ['druxt-field__item', 'druxt-field__item--image', 'druxt-field__item--field-image']
 */
export function itemClasses(kind: string, schema: { id: string, type?: string | null }, multiple = false): string[] {
  return druxtClassNames({ element: 'item', kind, formatter: schema.type || undefined, field: schema.id, multiple })
}

/**
 * Gets a multi-value field's list classes: `druxt-field__items`, with a modifier for the field id.
 *
 * @param id - The field id.
 * @returns The classes.
 *
 * @example @lang js
 * listClasses('field_tags') // ['druxt-field__items', 'druxt-field__items--field-tags']
 */
export function listClasses(id: string): string[] {
  return druxtClassNames({ element: 'items', field: id })
}

/**
 * Gets a DruxtEntity root's classes.
 *
 * They are `druxt-entity`, with modifiers for the display mode and the resource type. Each is in kebab case, and the
 * resource type keeps its `--`.
 *
 * @param type - The JSON:API resource type, such as `node--recipe`.
 * @param mode - The display mode, such as `teaser`.
 * @returns The classes.
 *
 * @example @lang js
 * entityClasses('taxonomy_term--tags', 'full')
 * // ['druxt-entity', 'druxt-entity--full', 'druxt-entity--taxonomy-term--tags']
 */
export function entityClasses(type: string, mode: string): string[] {
  return druxtClassNames({ element: 'entity', type: type || undefined, mode: mode || undefined })
}

/**
 * Gets a default label's classes: `druxt-field__label`, with modifiers for its position and the field id.
 *
 * @param position - `above`, `inline` or `hidden`.
 * @param id - The field id.
 * @returns The classes.
 */
export function labelClasses(position: string, id: string): string[] {
  return druxtClassNames({ element: 'label', position, field: id })
}

/**
 * Gets an entity's label, from the attribute Drupal labels it by.
 *
 * @param resource - A JSON:API resource.
 * @param resource.type - Its type, which names its label key, such as a file's `filename`.
 * @param resource.attributes - Its attributes.
 * @returns A user's `display_name`, else the entity type's label key, else `title`, `label` or `name`, or `undefined`.
 */
export function entityLabel(resource?: { type?: string, attributes?: Record<string, unknown> }): string | undefined {
  const attributes = resource?.attributes || {}
  // The type's own label key comes first. For a user, that is the display name before the account name.
  //
  // One key is read at a time, and the first that answers ends the search. In development, a read of a field the
  // request did not fetch is a warning, so a term reads its name and nothing else.
  //
  // A resource with no type still tries display_name first.
  const keys = resource?.type ? [labelKeyFor(resource.type), 'title', 'label', 'name'] : ['display_name', 'title', 'label', 'name']
  for (const key of keys) {
    const value = attributes[key]
    if (typeof value === 'string' && value) return value
  }
  return undefined
}

/** What `formatNumber()` takes: the number formatters' settings. */
export interface NumberFormat {
  /** The digits after the decimal point. The value's own when not set. */
  scale?: number
  /** The decimal separator, `.` when not set. */
  decimalSeparator?: string
  /** The thousands separator, none when not set. */
  thousandSeparator?: string
}

/**
 * Formats a number as Drupal's `number_integer` and `number_decimal` formatters write it.
 *
 * That is as PHP's `number_format()` does:
 *
 * - It rounds half away from zero to the scale, and adds the separators.
 * - It works on the value's digits, so a decimal that JSON:API gives as a string keeps every digit.
 * - A value that is not a plain number is its own text.
 *
 * @param value - The number, or a decimal's string.
 * @param format - The scale and the separators.
 * @returns The formatted number.
 *
 * @example @lang js
 * formatNumber('1234567.891', { scale: 2, decimalSeparator: ',', thousandSeparator: '.' }) // '1.234.567,89'
 */
export function formatNumber(value: unknown, { scale, decimalSeparator = '.', thousandSeparator = '' }: NumberFormat = {}): string {
  const text = String(value ?? '').trim()
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text)
  if (!match || (!match[2] && !match[3])) return text
  const negative = match[1] === '-'
  let integer = match[2] || '0'
  let fraction = match[3] || ''
  if (scale !== undefined && Number.isInteger(scale) && scale >= 0) {
    const digits = BigInt(`${integer}${fraction.padEnd(scale, '0').slice(0, scale)}` || '0')
    const rounded = (fraction[scale] ?? '0') >= '5' ? digits + BigInt(1) : digits
    const all = rounded.toString().padStart(scale + 1, '0')
    integer = all.slice(0, all.length - scale)
    fraction = all.slice(all.length - scale)
  }
  integer = integer.replace(/^0+(?=\d)/, '')
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, thousandSeparator)
  const zero = /^0*$/.test(integer + fraction)
  return `${negative && !zero ? '-' : ''}${grouped}${fraction ? `${decimalSeparator}${fraction}` : ''}`
}

/**
 * Formats a file size as Drupal's `format_size()` writes it.
 *
 * It is in bytes below 1 KB, else in KB, MB, GB, TB or PB, rounded to two decimals.
 *
 * @param bytes - The size in bytes.
 * @returns The size, such as `1.5 KB`, or `undefined` when it is not a number.
 */
export function formatSize(bytes: unknown): string | undefined {
  const size = Number(bytes)
  if (bytes === undefined || bytes === null || bytes === '' || !Number.isFinite(size)) return undefined
  if (size < 1024) return size === 1 ? '1 byte' : `${size} bytes`
  let value = size / 1024
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${Math.round(value * 100) / 100} ${units[unit]}`
}

/**
 * Trims text to a length, as Drupal's link formatter trims a link's text.
 *
 * An ellipsis ends the text when it was cut. The ellipsis counts toward the length.
 *
 * @param text - The text.
 * @param length - The length, or nothing for no trim.
 * @returns The text.
 */
export function trimText(text: string, length?: unknown): string {
  const max = Number(length)
  const chars = [...text]
  if (!max || max < 1 || chars.length <= max) return text
  return `${chars.slice(0, max - 1).join('').trimEnd()}…`
}

/**
 * Gets the path of an entity on the site: its alias, else core's path for a node, term, user or media item.
 *
 * Drupal gives an alias as text. It is returned as a URL writes it, with each segment percent-encoded, as Drupal's
 * own link to the entity has it. A `?` or a `#` in an alias would otherwise end the path, and Drupal reads a `+` in
 * a path as a space.
 *
 * @param resource - A JSON:API resource.
 * @param resource.type - Its type.
 * @param resource.attributes - Its attributes.
 * @returns The path, or `undefined` when there is none.
 */
export function entityPath(resource?: { type?: string, attributes?: Record<string, unknown> }): string | undefined {
  const attributes = resource?.attributes || {}
  const alias = (attributes.path as { alias?: unknown } | undefined)?.alias
  if (typeof alias === 'string' && alias) return alias.split('/').map(encodeURIComponent).join('/')
  const entityType = resource?.type?.split('--')[0]
  const paths: Record<string, [string, string]> = {
    node: ['/node/', 'drupal_internal__nid'],
    taxonomy_term: ['/taxonomy/term/', 'drupal_internal__tid'],
    user: ['/user/', 'drupal_internal__uid'],
    media: ['/media/', 'drupal_internal__mid'],
  }
  const known = entityType ? paths[entityType] : undefined
  const id = known ? attributes[known[1]] : undefined
  return known && (typeof id === 'number' || (typeof id === 'string' && id)) ? `${known[0]}${id}` : undefined
}

/**
 * Gets a language's name.
 *
 * With `native`, it is the language's name in itself, else the langcode. Without it, it is the first of these:
 *
 * 1. The label Drupal gives it.
 * 2. `Intl`'s name in the URL's language.
 * 3. The langcode.
 *
 * @param langcode - The langcode.
 * @param options - Whether to name it in itself, Drupal's label, and the URL's language.
 * @param options.native - Name the language in itself.
 * @param options.label - The label the store holds.
 * @param options.lang - The URL's language.
 * @returns The name.
 */
export function languageName(langcode: string, { native = false, label, lang }: { native?: boolean, label?: string, lang?: string } = {}): string {
  const name = (locale: string) => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language' }).of(langcode)
    } catch {
      return undefined
    }
  }
  if (native) return name(langcode) || langcode
  return label || name(lang || 'en') || langcode
}
