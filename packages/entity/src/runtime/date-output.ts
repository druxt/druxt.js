// cspell:ignore AEDT (an Australian time zone's abbreviation)
import type { SchemaField } from '@druxt/schema/types'
import { formatDate, isDateOnly } from './utils/items'

// Drupal's date output, without Vue or Nuxt: PHP date() patterns, named formats, and "time ago" text.
//
// Every function takes its time zone and language. None reads the host's time zone or locale, so the server and the
// browser give the same text.

/** The language and time zone a date is formatted in. */
export interface DateLocale {
  /** The language for month and day names, such as `en` or `es`. `en` when not set. */
  lang?: string
  /** The IANA time zone, such as `Australia/Sydney`. `UTC` when not set. */
  timeZone?: string
}

/**
 * The patterns of core's locked named formats.
 *
 * No site can change them, so they are never loaded from Drupal.
 */
export const HTML_DATE_FORMATS: Readonly<Record<string, string>> = {
  html_date: 'Y-m-d',
  html_datetime: 'Y-m-d\\TH:i:sO',
  html_month: 'Y-m',
  html_time: 'H:i:s',
  html_week: 'Y-\\WW',
  html_year: 'Y',
  html_yearless_date: 'm-d',
}

/**
 * The `Intl` styles a named format falls back to when Drupal's patterns cannot be read.
 *
 * - `short` is a short date and time.
 * - `long` is a full date and a short time.
 * - `medium`, `fallback` and any other name are a medium date and a short time.
 *
 * A date without a time drops the time.
 */
export const INTL_DATE_STYLES: Readonly<Record<string, Intl.DateTimeFormatOptions>> = {
  short: { dateStyle: 'short', timeStyle: 'short' },
  medium: { dateStyle: 'medium', timeStyle: 'short' },
  long: { dateStyle: 'full', timeStyle: 'short' },
}

/** A date's wall-clock parts in a time zone, and the zone's offset from UTC in minutes. */
interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  offset: number
}

/** A time zone Intl knows, else `UTC`. */
const zoneOf = (timeZone?: string): string => {
  if (!timeZone) return 'UTC'
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return timeZone
  } catch {
    return 'UTC'
  }
}

/** A language Intl knows, else `en`. */
const langOf = (lang?: string): string => {
  if (!lang) return 'en'
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([lang]).length ? lang : 'en'
  } catch {
    return 'en'
  }
}

/**
 * The time of a UTC date, as `Date.UTC()` gives it, for any year.
 *
 * `Date.UTC()` reads a year from 0 to 99 as one of the 1900s. This keeps the year as given.
 */
const utcTime = (year: number, month: number, day = 1, hour = 0, minute = 0, second = 0): number => {
  if (year < 0 || year > 99) return Date.UTC(year, month, day, hour, minute, second)
  // 400 years later, the calendar repeats, with the same leap years and weekdays. The date then moves back by them.
  const date = new Date(Date.UTC(year + 400, month, day, hour, minute, second))
  date.setUTCFullYear(date.getUTCFullYear() - 400)
  return date.getTime()
}

const wallClock = (date: Date, timeZone: string): WallClock => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(date).map((part) => [part.type, part.value]))
  const clock = {
    // Intl counts the years before 1 back from 1 BC. PHP, as JavaScript, counts them on as 0, -1 and so on.
    year: parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  }
  const utc = utcTime(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second)
  return { ...clock, offset: Math.round((utc - Math.floor(date.getTime() / 1000) * 1000) / 60000) }
}

const pad = (value: number, length = 2): string => String(Math.abs(value)).padStart(length, '0')
// A number as PHP's `%0<length>d` writes it: the sign of a negative one is part of the length.
const signed = (value: number, length: number): string => (value < 0 ? `-${pad(value, length - 1)}` : pad(value, length))
const offsetText = (minutes: number, colon: boolean): string =>
  `${minutes < 0 ? '-' : '+'}${pad(Math.trunc(Math.abs(minutes) / 60))}${colon ? ':' : ''}${pad(Math.abs(minutes) % 60)}`

// Month and day names by language and style, as Intl gives them. Each name is read from a fixed UTC date, so no zone
// changes it. The calendar is the Gregorian one, as PHP's are and as the day and the year are, whatever the language's
// own calendar is, such as Persian for `fa`.
const names = (lang: string, kind: 'month' | 'weekday', style: 'long' | 'short', index: number): string => {
  // 2001-01-01 was a Monday. Weekday index 0 is Sunday, as in PHP's `w`.
  const date = kind === 'month' ? Date.UTC(2001, index, 1) : Date.UTC(2001, 0, index === 0 ? 7 : index)
  return new Intl.DateTimeFormat(lang, { [kind]: style, timeZone: 'UTC', calendar: 'gregory' }).format(date)
}

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
const daysIn = (year: number, month: number): number => new Date(utcTime(year, month, 0)).getUTCDate()
const dayOfYear = (year: number, month: number, day: number): number => (utcTime(year, month - 1, day) - utcTime(year, 0, 1)) / 86400000
const weekday = (year: number, month: number, day: number): number => new Date(utcTime(year, month - 1, day)).getUTCDay()

/** The ISO 8601 week number and its year. */
const isoWeek = (year: number, month: number, day: number): { week: number, year: number } => {
  const date = new Date(utcTime(year, month - 1, day))
  // The Thursday of this week decides the year.
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7))
  const weekYear = date.getUTCFullYear()
  return { week: Math.ceil(((date.getTime() - utcTime(weekYear, 0, 1)) / 86400000 + 1) / 7), year: weekYear }
}

/**
 * The zone's abbreviation, as PHP's `T` writes it.
 *
 * It is `UTC`, or a name such as `PST` when Intl has one, or else the offset, such as `+10`.
 */
const abbreviation = (date: Date, timeZone: string, offset: number): string => {
  if (timeZone === 'UTC') return 'UTC'
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(date).find((part) => part.type === 'timeZoneName')?.value || ''
  if (/^[A-Z]{2,5}$/.test(name) && !name.startsWith('GMT')) return name
  return offset % 60 ? offsetText(offset, false) : `${offset < 0 ? '-' : '+'}${pad(Math.trunc(Math.abs(offset) / 60))}`
}

const ENGLISH_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ENGLISH_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Formats a date by a PHP `date()` pattern, as Drupal's named and custom formats are written.
 *
 * It covers the letters core's formats use: `d D j l N S w z W F m M n t L o Y y a A g G h H i s e T P O Z c r U`.
 *
 * - A backslash escapes the next character. Any other character is written as it is.
 * - Month and day names (`D`, `l`, `F`, `M`) come from `Intl` in the language.
 * - `S`, `a`, `A` and `r` are English, as PHP writes them.
 * - `T` is the zone's English abbreviation where `Intl` has one, such as `PDT`. Else it is the zone's offset, such as
 *   `+11`, where PHP may write `AEDT`.
 *
 * @param date - The date.
 * @param pattern - The PHP pattern, such as `D, m/d/Y - H:i`.
 * @param locale - The language and the time zone.
 * @returns The formatted date.
 *
 * @example @lang js
 * formatPhpDate(new Date('2021-10-25T00:48:44Z'), 'D, m/d/Y - H:i', { timeZone: 'Australia/Sydney' })
 * // 'Mon, 10/25/2021 - 11:48'
 */
export function formatPhpDate(date: Date, pattern: string, locale: DateLocale = {}): string {
  const timeZone = zoneOf(locale.timeZone)
  const lang = langOf(locale.lang)
  const c = wallClock(date, timeZone)
  const hour12 = c.hour % 12 || 12
  const unix = Math.floor(date.getTime() / 1000)
  const letters: Record<string, () => string> = {
    d: () => pad(c.day),
    D: () => names(lang, 'weekday', 'short', weekday(c.year, c.month, c.day)),
    j: () => String(c.day),
    l: () => names(lang, 'weekday', 'long', weekday(c.year, c.month, c.day)),
    N: () => String(weekday(c.year, c.month, c.day) || 7),
    S: () => {
      if (c.day >= 11 && c.day <= 13) return 'th'
      return ['th', 'st', 'nd', 'rd'][c.day % 10] || 'th'
    },
    w: () => String(weekday(c.year, c.month, c.day)),
    z: () => String(dayOfYear(c.year, c.month, c.day)),
    W: () => pad(isoWeek(c.year, c.month, c.day).week),
    F: () => names(lang, 'month', 'long', c.month - 1),
    m: () => pad(c.month),
    M: () => names(lang, 'month', 'short', c.month - 1),
    n: () => String(c.month),
    t: () => String(daysIn(c.year, c.month)),
    L: () => (isLeap(c.year) ? '1' : '0'),
    o: () => String(isoWeek(c.year, c.month, c.day).year),
    Y: () => `${c.year < 0 ? '-' : ''}${pad(c.year, 4)}`,
    y: () => signed(c.year % 100, 2),
    a: () => (c.hour < 12 ? 'am' : 'pm'),
    A: () => (c.hour < 12 ? 'AM' : 'PM'),
    g: () => String(hour12),
    G: () => String(c.hour),
    h: () => pad(hour12),
    H: () => pad(c.hour),
    i: () => pad(c.minute),
    s: () => pad(c.second),
    e: () => timeZone,
    T: () => abbreviation(date, timeZone, c.offset),
    P: () => offsetText(c.offset, true),
    O: () => offsetText(c.offset, false),
    Z: () => String(c.offset * 60),
    c: () => `${signed(c.year, 4)}-${pad(c.month)}-${pad(c.day)}T${pad(c.hour)}:${pad(c.minute)}:${pad(c.second)}${offsetText(c.offset, true)}`,
    r: () => `${ENGLISH_DAYS[weekday(c.year, c.month, c.day)]}, ${pad(c.day)} ${ENGLISH_MONTHS[c.month - 1]} ${signed(c.year, 4)} ${pad(c.hour)}:${pad(c.minute)}:${pad(c.second)} ${offsetText(c.offset, false)}`,
    U: () => String(unix),
  }

  let out = ''
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]!
    if (char === '\\') {
      out += pattern[++i] ?? ''
      continue
    }
    out += letters[char]?.() ?? char
  }
  return out
}

/**
 * Reads a date item's value as a `Date`.
 *
 * The value is an ISO 8601 date or date and time, or a timestamp in seconds.
 *
 * - A date and time with no offset is UTC, as Drupal stores it.
 * - A date only is noon UTC, as Drupal formats one.
 *
 * @param value - The value.
 * @returns The date, whether it holds a date only, and its raw text. `date` is undefined when the value is not a date.
 */
export function parseDate(value: unknown): { date?: Date, dateOnly: boolean, raw: string } {
  // A number that no Date can hold, such as NaN, has no ISO text. It is no date, and stays as it is.
  const stamp = typeof value === 'number' ? new Date(value * 1000) : undefined
  if (stamp && Number.isNaN(stamp.getTime())) return { date: undefined, dateOnly: false, raw: String(value) }
  const raw = stamp ? stamp.toISOString() : String(value ?? '')
  const dateOnly = /^\d{4}-\d\d-\d\d$/.test(raw)
  const timed = /T|\d:\d/.test(raw)
  const text = dateOnly ? `${raw}T12:00:00Z` : timed && !/(?:[+-]\d\d:?\d\d|Z)$/i.test(raw) ? `${raw}Z` : raw
  const date = new Date(text)
  return { date: raw && !Number.isNaN(date.getTime()) ? date : undefined, dateOnly, raw }
}

/** What `formatNamedDate()` takes. */
export interface NamedDateOptions extends DateLocale {
  /** The site's named formats, as PHP patterns by id. A name missing from it falls back to its `Intl` style. */
  patterns?: Record<string, string>
  /** Whether the value is a date only. An `Intl` style then drops the time. */
  dateOnly?: boolean
}

/**
 * Formats a date in a named format.
 *
 * The format is the first of these:
 *
 * 1. The name's pattern from Drupal, when given.
 * 2. A locked `html_*` pattern.
 * 3. The name's `Intl` style, from `INTL_DATE_STYLES`.
 *
 * @param date - The date.
 * @param name - The named format, such as `medium`.
 * @param options - The patterns, the language, the time zone, and whether the value is a date only.
 * @returns The formatted date.
 */
export function formatNamedDate(date: Date, name: string, options: NamedDateOptions = {}): string {
  // Only a name of the table's own: a name such as `constructor` is not one an object inherits.
  const own = <T>(table: Readonly<Record<string, T>> | undefined): T | undefined => (table && Object.hasOwn(table, name) ? table[name] : undefined)
  const pattern = own(options.patterns) || own(HTML_DATE_FORMATS)
  // A date only is formatted in UTC, as Drupal formats it, whatever the time zone setting.
  if (pattern) return formatPhpDate(date, pattern, options.dateOnly ? { ...options, timeZone: 'UTC' } : options)
  const { timeStyle, ...dateOnly } = own(INTL_DATE_STYLES) || INTL_DATE_STYLES.medium!
  const style = options.dateOnly ? dateOnly : { ...dateOnly, timeStyle }
  return new Intl.DateTimeFormat(langOf(options.lang), { ...style, timeZone: options.dateOnly ? 'UTC' : zoneOf(options.timeZone) }).format(date)
}

// The calendar units, largest first, as Drupal's formatDiff() counts them.
const UNITS = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'] as const

/**
 * Gets the calendar difference between two dates, in UTC, as PHP's `DateTime::diff()` gives it.
 *
 * It is in years, months, days, hours, minutes and seconds. Each borrows from the next larger unit until it is not
 * negative.
 *
 * @param from - The earlier date.
 * @param to - The later date.
 */
const calendarDiff = (from: Date, to: Date) => {
  const a = [from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), from.getUTCHours(), from.getUTCMinutes(), from.getUTCSeconds()]
  const b = [to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate(), to.getUTCHours(), to.getUTCMinutes(), to.getUTCSeconds()]
  const diff = b.map((value, i) => value - a[i]!)
  const limits = [0, 12, 0, 24, 60, 60]
  for (let i = 5; i > 0; i--) {
    // Days borrow the length of the month before the later date's, then of the month before that, until they are not
    // negative, as PHP does. A short month can leave them negative after one borrow.
    for (let back = 0; diff[i]! < 0; back++) {
      diff[i]! += i === 2 ? daysIn(b[0]!, b[1]! - back) : limits[i]!
      diff[i - 1]! -= 1
    }
  }
  return { year: diff[0]!, month: diff[1]!, day: diff[2]!, hour: diff[3]!, minute: diff[4]!, second: diff[5]! }
}

/**
 * Writes the time between two dates as Drupal's `formatDiff()` writes it, such as `2 hours 5 minutes`.
 *
 * It writes the largest units, up to the granularity. Weeks are counted from the days. Unit names come from `Intl` in
 * the language.
 *
 * @param from - One date.
 * @param to - The other date.
 * @param options - The granularity, `2` when not set, and the language.
 * @param options.granularity - How many units to write.
 * @param options.lang - The language.
 * @returns The interval, `0 seconds` for none.
 */
export function formatInterval(from: Date, to: Date, { granularity = 2, lang }: { granularity?: number, lang?: string } = {}): string {
  const [earlier, later] = from <= to ? [from, to] : [to, from]
  const { day, ...rest } = calendarDiff(earlier, later)
  const counts: Record<(typeof UNITS)[number], number> = { ...rest, week: Math.floor(day / 7), day: day % 7 }
  const unit = (name: string, count: number) => new Intl.NumberFormat(langOf(lang), { style: 'unit', unit: name, unitDisplay: 'long' }).format(count)
  const parts: string[] = []
  let left = Math.max(1, Math.trunc(Number(granularity)) || 2)
  for (const name of UNITS) {
    const count = counts[name]
    if (count > 0) {
      parts.push(unit(name, count))
      left--
    } else if (parts.length) {
      // No unit is skipped. Drupal never writes `1 year 2 seconds`.
      break
    }
    if (left <= 0) break
  }
  return parts.length ? parts.join(' ') : unit('second', 0)
}

/**
 * Writes "time ago" text, as Drupal's `timestamp_ago` and `datetime_time_ago` formatters write it.
 *
 * It is the interval between the date and `now`, in the formatter's past or future format.
 *
 * @param date - The date.
 * @param now - The time it is measured from. It is the server's, sent in the payload, so hydration gives the same text.
 * @param settings - The formatter's `past_format`, `future_format` and `granularity`.
 * @param lang - The language.
 * @returns The text, such as `3 days ago`.
 */
export function timeAgo(date: Date, now: number, settings: Record<string, unknown> = {}, lang?: string): string {
  const past = date.getTime() < now
  const format = String((past ? settings.past_format : settings.future_format) ?? (past ? '@interval ago' : '@interval hence'))
  const interval = formatInterval(date, new Date(now), { granularity: Number(settings.granularity) || 2, lang })
  return format.replace('@interval', interval)
}

/** A date item's `datetime` attribute, text and tooltip. */
export interface DateOutput {
  datetime: string
  text: string
  title?: string
}

/** What `dateOutput()` takes. */
export interface DateOutputOptions extends DateLocale {
  /** The field's schema: its formatter, and its storage for a date only. */
  schema: Pick<SchemaField, 'settings'> & { type?: string | null }
  /** The formatter's resolved settings. */
  settings: Record<string, unknown>
  /** The site's named formats, as PHP patterns by id. */
  dateFormats?: Record<string, string>
  /** The time "time ago" text is measured from, in milliseconds. Now when not given. */
  now?: number
}

/** The formatters that write "time ago" text. */
const AGO = new Set(['timestamp_ago', 'datetime_time_ago'])

/**
 * Gets a date's output as its formatter's settings give it.
 *
 * It is the named or custom format, with the time zone and the tooltip, or "time ago" text measured from `now`.
 *
 * @param value - The date.
 * @param options - The schema, the settings, the language, the time zone, the named formats and the time.
 * @returns The `datetime` attribute, the text and the tooltip.
 */
export function dateOutput(value: unknown, { schema, settings, lang, timeZone, dateFormats, now = Date.now() }: DateOutputOptions): DateOutput {
  const { date, raw } = parseDate(value)
  if (!date) return { datetime: raw, text: raw }
  const locale = { lang, timeZone }
  const type = schema.type || ''
  const dateOnly = isDateOnly(schema, value)
  const named = (name: unknown, custom?: unknown) => {
    if (name === 'custom' && typeof custom === 'string' && custom) return formatPhpDate(date, custom, locale)
    return formatNamedDate(date, typeof name === 'string' && name && name !== 'custom' ? name : 'medium', { ...locale, patterns: dateFormats, dateOnly })
  }
  if (AGO.has(type)) return { datetime: raw, text: timeAgo(date, now, settings, lang) }
  if (type === 'timestamp') {
    const tooltip = settings.tooltip as { date_format?: unknown, custom_date_format?: unknown } | undefined
    const title = tooltip?.date_format ? named(tooltip.date_format, tooltip.custom_date_format) : undefined
    const diff = settings.time_diff as Record<string, unknown> | undefined
    // With time_diff, the interval is the text. The tooltip keeps its format, as Drupal writes it.
    if (diff?.enabled) return { datetime: raw, text: timeAgo(date, now, diff, lang), ...(title ? { title } : {}) }
    return { datetime: raw, text: named(settings.date_format, settings.custom_date_format), ...(title ? { title } : {}) }
  }
  if (type === 'datetime_default' || type === 'daterange_default') return { datetime: raw, text: named(settings.format_type) }
  if ((type === 'datetime_custom' || type === 'daterange_custom') && typeof settings.date_format === 'string' && settings.date_format) {
    return { datetime: raw, text: formatPhpDate(date, settings.date_format, dateOnly ? { ...locale, timeZone: 'UTC' } : locale) }
  }
  if (type === 'datetime_plain' || type === 'daterange_plain') {
    return { datetime: raw, text: formatPhpDate(date, dateOnly ? 'Y-m-d' : 'Y-m-d\\TH:i:s', dateOnly ? { timeZone: 'UTC' } : locale) }
  }
  return formatDate(value, { lang, timezone: timeZone })
}

/**
 * The key a carried text is held under: its kind and its value.
 *
 * @param kind - `date` or `language`.
 * @param value - The value.
 */
export const textKey = (kind: string, value: unknown): string => `${kind}:${JSON.stringify(value ?? null)}`
