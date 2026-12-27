// cspell:ignore octubre días hace Adak Kiritimati Kolkata AEDT (Spanish test content, and time zone names)
import { describe, expect, it } from 'vitest'
import { dateOutput, formatInterval, formatNamedDate, formatPhpDate, HTML_DATE_FORMATS, parseDate, timeAgo } from '../../packages/entity/src/runtime/date-output'

// A Monday: 11:48:44 in Sydney (UTC+11 in October), and 17:48:44 on the Sunday before in Los Angeles (UTC-7).
const date = new Date('2021-10-25T00:48:44Z')
const sydney = { timeZone: 'Australia/Sydney' }
const losAngeles = { timeZone: 'America/Los_Angeles' }

describe('formatPhpDate()', () => {
  it.each([
    ['d', '25', '24'],
    ['D', 'Mon', 'Sun'],
    ['j', '25', '24'],
    ['l', 'Monday', 'Sunday'],
    ['N', '1', '7'],
    ['S', 'th', 'th'],
    ['w', '1', '0'],
    ['z', '297', '296'],
    ['W', '43', '42'],
    ['F', 'October', 'October'],
    ['m', '10', '10'],
    ['M', 'Oct', 'Oct'],
    ['n', '10', '10'],
    ['t', '31', '31'],
    ['L', '0', '0'],
    ['o', '2021', '2021'],
    ['Y', '2021', '2021'],
    ['y', '21', '21'],
    ['a', 'am', 'pm'],
    ['A', 'AM', 'PM'],
    ['g', '11', '5'],
    ['G', '11', '17'],
    ['h', '11', '05'],
    ['H', '11', '17'],
    ['i', '48', '48'],
    ['s', '44', '44'],
    ['e', 'Australia/Sydney', 'America/Los_Angeles'],
    ['T', '+11', 'PDT'],
    ['P', '+11:00', '-07:00'],
    ['O', '+1100', '-0700'],
    ['Z', '39600', '-25200'],
    ['c', '2021-10-25T11:48:44+11:00', '2021-10-24T17:48:44-07:00'],
    ['r', 'Mon, 25 Oct 2021 11:48:44 +1100', 'Sun, 24 Oct 2021 17:48:44 -0700'],
    ['U', '1635122924', '1635122924'],
  ])('writes %s as %s in Sydney and %s in Los Angeles', (letter, inSydney, inLosAngeles) => {
    expect(formatPhpDate(date, letter, sydney)).toBe(inSydney)
    expect(formatPhpDate(date, letter, losAngeles)).toBe(inLosAngeles)
  })

  it('names months and days in the language, and keeps S, a, A and r in English', () => {
    expect(formatPhpDate(date, 'D l F M', { ...sydney, lang: 'es' })).toBe('lun lunes octubre oct')
    expect(formatPhpDate(date, 'jS a A', { ...sydney, lang: 'es' })).toBe('25th am AM')
    // A language whose default calendar is another names the Gregorian month, as the day and the year are Gregorian.
    expect(formatPhpDate(date, 'F M', { ...sydney, lang: 'fa' })).toBe(`${new Intl.DateTimeFormat('fa', { month: 'long', timeZone: 'UTC', calendar: 'gregory' }).format(Date.UTC(2001, 9, 1))} ${new Intl.DateTimeFormat('fa', { month: 'short', timeZone: 'UTC', calendar: 'gregory' }).format(Date.UTC(2001, 9, 1))}`)
    expect(formatPhpDate(date, 'r', { ...sydney, lang: 'es' })).toBe('Mon, 25 Oct 2021 11:48:44 +1100')
  })

  it('writes core\'s default formats', () => {
    expect(formatPhpDate(date, 'm/d/Y - H:i', sydney)).toBe('10/25/2021 - 11:48')
    expect(formatPhpDate(date, 'D, m/d/Y - H:i', sydney)).toBe('Mon, 10/25/2021 - 11:48')
    expect(formatPhpDate(date, 'l, F j, Y - H:i', sydney)).toBe('Monday, October 25, 2021 - 11:48')
    expect(formatPhpDate(date, 'l, j \\d\\e F \\d\\e Y - H:i', { ...sydney, lang: 'es' })).toBe('lunes, 25 de octubre de 2021 - 11:48')
  })

  it('writes an escaped letter as itself, and any other character as it is', () => {
    expect(formatPhpDate(date, 'l \\t\\h\\e jS, Y!', sydney)).toBe('Monday the 25th, 2021!')
  })

  it('is UTC without a time zone, or with one Intl does not know, and English without a language Intl knows', () => {
    expect(formatPhpDate(date, 'Y-m-d H:i:s e T P', {})).toBe('2021-10-25 00:48:44 UTC UTC +00:00')
    expect(formatPhpDate(date, 'H:i e', { timeZone: 'Not/AZone' })).toBe('00:48 UTC')
    expect(formatPhpDate(date, 'F', { lang: 'not a language' })).toBe('October')
  })

  it('reads neither the host\'s time zone nor its locale', () => {
    const before = process.env.TZ
    const pattern = 'D, d M Y H:i:s P l F jS a e'
    const expected = formatPhpDate(date, pattern, sydney)
    try {
      for (const zone of ['Pacific/Kiritimati', 'America/Adak', 'UTC']) {
        process.env.TZ = zone
        expect(formatPhpDate(date, pattern, sydney)).toBe(expected)
        expect(formatNamedDate(date, 'medium', sydney)).toBe('Oct 25, 2021, 11:48 AM')
        expect(formatNamedDate(parseDate('2021-10-25').date!, 'medium', { dateOnly: true })).toBe('Oct 25, 2021')
      }
    } finally {
      if (before === undefined) delete process.env.TZ
      else process.env.TZ = before
    }
  })

  it('gives st, nd and rd, and th for the teens', () => {
    const days = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map((day) => formatPhpDate(new Date(Date.UTC(2021, 0, day)), 'jS'))
    expect(days).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st'])
  })

  it('counts the ISO week and its year across a new year, and a leap year', () => {
    expect(formatPhpDate(new Date('2021-01-01T00:00:00Z'), 'o-W N z L')).toBe('2020-53 5 0 0')
    expect(formatPhpDate(new Date('2024-12-30T00:00:00Z'), 'o-W t L')).toBe('2025-01 31 1')
    expect(formatPhpDate(new Date('2024-02-10T00:00:00Z'), 't')).toBe('29')
  })

  it('writes 12 midnight and 12 noon on a 12-hour clock', () => {
    expect(formatPhpDate(new Date('2021-10-25T00:05:00Z'), 'g h a')).toBe('12 12 am')
    expect(formatPhpDate(new Date('2021-10-25T12:05:00Z'), 'g h A')).toBe('12 12 PM')
  })

  // PHP's own output for each. A year below 100 is that year, never one of the 1900s.
  it('formats a year below 100 as that year', () => {
    expect(formatPhpDate(new Date('0099-01-01T00:00:00Z'), 'Y-m-d H:i O D N z t L W o')).toBe('0099-01-01 00:00 +0000 Thu 4 0 31 0 01 99')
    expect(formatPhpDate(new Date('0004-02-29T12:00:00Z'), 'Y-m-d D t L z')).toBe('0004-02-29 Sun 29 1 59')
  })

  // PHP's own output for each. The year before 1 is 0, and the ones before it are negative.
  it('formats a year before 1 as PHP counts it', () => {
    const pattern = 'Y|y|o|W|c|r|D|z|L'
    expect(formatPhpDate(new Date('0000-01-01T00:00:00Z'), pattern)).toBe('0000|00|-1|52|0000-01-01T00:00:00+00:00|Sat, 01 Jan 0000 00:00:00 +0000|Sat|0|1')
    expect(formatPhpDate(new Date('-000043-03-15T10:20:30Z'), pattern)).toBe('-0043|-43|-43|11|-043-03-15T10:20:30+00:00|Fri, 15 Mar -043 10:20:30 +0000|Fri|73|0')
  })

  // T is the offset where Intl's English has no abbreviation, as for Sydney above: PHP's own names (AEDT, IST) are not in Intl.
  it('writes a half-hour offset', () => {
    expect(formatPhpDate(date, 'H:i P O T', { timeZone: 'Asia/Kolkata' })).toBe('06:18 +05:30 +0530 +0530')
  })
})

describe('formatNamedDate()', () => {
  it('formats by the site\'s pattern for a name', () => {
    expect(formatNamedDate(date, 'medium', { ...sydney, patterns: { medium: 'D, m/d/Y - H:i' } })).toBe('Mon, 10/25/2021 - 11:48')
  })

  it('formats the locked html_* formats by their own patterns, with no patterns given', () => {
    expect(HTML_DATE_FORMATS.html_date).toBe('Y-m-d')
    expect(formatNamedDate(date, 'html_date', sydney)).toBe('2021-10-25')
    expect(formatNamedDate(date, 'html_datetime', sydney)).toBe('2021-10-25T11:48:44+1100')
    expect(formatNamedDate(date, 'html_month', sydney)).toBe('2021-10')
    expect(formatNamedDate(date, 'html_time', sydney)).toBe('11:48:44')
    expect(formatNamedDate(date, 'html_week', sydney)).toBe('2021-W43')
    expect(formatNamedDate(date, 'html_year', sydney)).toBe('2021')
    expect(formatNamedDate(date, 'html_yearless_date', sydney)).toBe('10-25')
  })

  it('falls back to the name\'s Intl style without its pattern, in the language and time zone', () => {
    const intl = (lang: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang, { ...options, timeZone: 'Australia/Sydney' }).format(date)
    expect(formatNamedDate(date, 'short', sydney)).toBe(intl('en', { dateStyle: 'short', timeStyle: 'short' }))
    expect(formatNamedDate(date, 'medium', sydney)).toBe(intl('en', { dateStyle: 'medium', timeStyle: 'short' }))
    expect(formatNamedDate(date, 'long', { ...sydney, lang: 'es' })).toBe(intl('es', { dateStyle: 'full', timeStyle: 'short' }))
    expect(formatNamedDate(date, 'umami_dates', sydney)).toBe(intl('en', { dateStyle: 'medium', timeStyle: 'short' }))
    expect(formatNamedDate(date, 'medium', sydney)).toBe('Oct 25, 2021, 11:48 AM')
  })

  // A format's machine name can be any word, such as one an object inherits.
  it('falls back to the medium Intl style for a name an object inherits, such as constructor', () => {
    const medium = formatNamedDate(date, 'medium', sydney)
    expect(formatNamedDate(date, 'constructor', sydney)).toBe(medium)
    expect(formatNamedDate(date, 'toString', { ...sydney, patterns: {} })).toBe(medium)
    expect(formatNamedDate(date, 'constructor', { ...sydney, patterns: { constructor: 'Y' } })).toBe('2021')
  })

  it('formats a date only in UTC, and drops an Intl style\'s time', () => {
    const { date: day, dateOnly } = parseDate('2021-10-25')
    expect(dateOnly).toBe(true)
    expect(formatNamedDate(day!, 'medium', { timeZone: 'America/Los_Angeles', dateOnly })).toBe('Oct 25, 2021')
    expect(formatNamedDate(day!, 'medium', { timeZone: 'America/Los_Angeles', dateOnly, patterns: { medium: 'D, m/d/Y - H:i' } })).toBe('Mon, 10/25/2021 - 12:00')
  })
})

describe('parseDate()', () => {
  it('reads an offset, UTC without one, and a timestamp in seconds', () => {
    expect(parseDate('2021-10-25T11:48:44+11:00').date?.toISOString()).toBe('2021-10-25T00:48:44.000Z')
    expect(parseDate('2021-10-25T00:48:44').date?.toISOString()).toBe('2021-10-25T00:48:44.000Z')
    expect(parseDate(1635122924).date?.toISOString()).toBe('2021-10-25T00:48:44.000Z')
    expect(parseDate('not a date')).toEqual({ date: undefined, dateOnly: false, raw: 'not a date' })
  })
})

describe('dateOutput()', () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY, 1e15])('writes %s, a number that is no date, as it is', (value) => {
    expect(dateOutput(value, { schema: { type: 'timestamp', settings: {} } as never, settings: {} })).toEqual({ datetime: String(value), text: String(value) })
  })
})

describe('formatInterval() and timeAgo()', () => {
  const at = (iso: string) => new Date(iso)

  it('writes the largest units to the granularity, as Drupal does', () => {
    expect(formatInterval(at('2021-10-25T00:00:00Z'), at('2021-10-25T02:05:30Z'))).toBe('2 hours 5 minutes')
    expect(formatInterval(at('2021-10-25T00:00:00Z'), at('2021-10-25T02:05:30Z'), { granularity: 3 })).toBe('2 hours 5 minutes 30 seconds')
    expect(formatInterval(at('2020-01-15T00:00:00Z'), at('2021-03-20T00:00:00Z'))).toBe('1 year 2 months')
    expect(formatInterval(at('2021-10-01T00:00:00Z'), at('2021-10-11T03:00:00Z'))).toBe('1 week 3 days')
  })

  it('skips no unit, so a gap ends it', () => {
    expect(formatInterval(at('2021-10-25T00:00:00Z'), at('2021-10-25T02:00:30Z'))).toBe('2 hours')
    expect(formatInterval(at('2021-09-01T00:00:00Z'), at('2021-10-04T00:00:00Z'))).toBe('1 month')
  })

  // PHP's DateTime::diff() for each: 0 months 29 days, 0 months 30 days, 1 month 29 days, and 1 month 0 days.
  it('borrows from as many months as a short month needs, as PHP does', () => {
    expect(formatInterval(at('2021-01-31T00:00:00Z'), at('2021-03-01T00:00:00Z'))).toBe('4 weeks 1 day')
    expect(formatInterval(at('2020-01-31T00:00:00Z'), at('2020-03-01T00:00:00Z'))).toBe('4 weeks 2 days')
    expect(formatInterval(at('2021-12-31T00:00:00Z'), at('2022-03-01T00:00:00Z'), { granularity: 3 })).toBe('1 month 4 weeks 1 day')
    expect(formatInterval(at('2021-03-31T00:00:00Z'), at('2021-05-01T00:00:00Z'))).toBe('1 month')
    expect(timeAgo(at('2021-01-31T00:00:00Z'), Date.parse('2021-03-01T00:00:00Z'))).toBe('4 weeks 1 day ago')
  })

  it('writes 0 seconds for no time, and the units in the language', () => {
    expect(formatInterval(date, date)).toBe('0 seconds')
    expect(formatInterval(at('2021-10-25T00:00:00Z'), at('2021-10-28T00:00:00Z'), { lang: 'es' })).toBe('3 días')
  })

  it('uses the past or future format with the interval', () => {
    const now = Date.parse('2021-10-28T00:00:00Z')
    expect(timeAgo(at('2021-10-25T00:00:00Z'), now)).toBe('3 days ago')
    expect(timeAgo(at('2021-10-30T00:00:00Z'), now)).toBe('2 days hence')
    expect(timeAgo(at('2021-10-25T00:00:00Z'), now, { past_format: 'hace @interval', granularity: 1 }, 'es')).toBe('hace 3 días')
  })
})
