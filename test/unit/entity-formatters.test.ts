// cspell:ignore Bmore (a percent-encoded plus before a word)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { SchemaField } from '@druxt/schema/types'
import { DruxtClient } from '../../packages/client/src'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import { DATE_FORMAT_TYPE, heldDateFormats, loadDateFormats, namedFormats } from '../../packages/entity/src/runtime/utils/date-formats'
import { applyDisplay, resolveFormatterSettings } from '../../packages/entity/src/runtime/formatters'
import { entityPath, formatNumber, formatSize, trimText } from '../../packages/entity/src/runtime/utils/items'
import { BASE_URL, drupal, index } from './fake-drupal'

const field = (type: string, display: unknown): Pick<SchemaField, 'type' | 'settings'> => ({ type, settings: { config: {}, display: display as Record<string, unknown> } })

describe('resolveFormatterSettings()', () => {
  it('reads Drupal\'s display settings', () => {
    expect(resolveFormatterSettings(field('link', { target: '_blank', rel: '' }))).toEqual({ target: '_blank', rel: '' })
  })

  it('fills the settings the display leaves missing or null from the site\'s defaults for the formatter', () => {
    const defaults = { link: { target: '_blank', rel: 'nofollow', trim_length: 40 }, string: { link_to_entity: true } }
    expect(resolveFormatterSettings(field('link', { rel: null, url_only: false }), defaults)).toEqual({ target: '_blank', rel: 'nofollow', url_only: false, trim_length: 40 })
  })

  it('keeps an empty display setting, a value meaning none, over the site\'s default', () => {
    const defaults = { number_decimal: { thousand_separator: ',' }, link: { target: '_blank' } }
    expect(resolveFormatterSettings(field('number_decimal', { thousand_separator: '' }), defaults)).toEqual({ thousand_separator: '' })
    expect(resolveFormatterSettings(field('link', { target: '' }), defaults)).toEqual({ target: '' })
  })

  it('fills a contrib formatter\'s settings, which no core display carries', () => {
    expect(resolveFormatterSettings(field('smart_trim', { trim_length: 600 }), { smart_trim: { trim_length: 300, more_link: true } })).toEqual({ trim_length: 600, more_link: true })
  })

  it('keeps an explicit display setting over the site\'s default, false and 0 included', () => {
    const defaults = { number_decimal: { thousand_separator: ',', scale: 3 }, link: { url_only: true } }
    expect(resolveFormatterSettings(field('number_decimal', { thousand_separator: ' ', scale: 0 }), defaults)).toEqual({ thousand_separator: ' ', scale: 0 })
    expect(resolveFormatterSettings(field('link', { url_only: false }), defaults)).toEqual({ url_only: false })
  })

  it('reads an empty settings list, as PHP serializes one, as no settings', () => {
    expect(resolveFormatterSettings(field('string', []), { string: { link_to_entity: true } })).toEqual({ link_to_entity: true })
  })

  it('lets a given display win over both, and a display naming another formatter drop the schema\'s settings', () => {
    const defaults = { link: { target: '_blank', rel: 'nofollow' }, link_separate: { trim_length: 20 } }
    expect(resolveFormatterSettings(field('link', { target: '_self', rel: 'nofollow' }), defaults, { settings: { target: '' } })).toEqual({ target: '', rel: 'nofollow' })
    expect(resolveFormatterSettings(field('link', { target: '_self', rel: 'nofollow' }), defaults, { settings: {} })).toEqual({ target: '_blank', rel: 'nofollow' })
    expect(resolveFormatterSettings(field('link', { target: '_self', rel: 'external' }), defaults, { settings: { target: '_parent' } })).toEqual({ target: '_parent', rel: 'nofollow' })
    expect(resolveFormatterSettings(field('link', { target: '_self' }), defaults, { type: 'link_separate' })).toEqual({ trim_length: 20 })
    expect(resolveFormatterSettings(field('link', { target: '_self' }), defaults, { type: 'link' })).toEqual({ target: '_self', rel: 'nofollow' })
  })
})

describe('formatNumber()', () => {
  it.each([
    ['1234567', { thousandSeparator: ',' }, '1,234,567'],
    ['1234567.891', { scale: 2, decimalSeparator: ',', thousandSeparator: '.' }, '1.234.567,89'],
    ['2.005', { scale: 2 }, '2.01'],
    ['-2.005', { scale: 2 }, '-2.01'],
    ['0.004', { scale: 2 }, '0.00'],
    ['-0.004', { scale: 2 }, '0.00'],
    ['9.999', { scale: 2 }, '10.00'],
    ['12', { scale: 2 }, '12.00'],
    ['12.5', { scale: 0 }, '13'],
    [1234.5, { thousandSeparator: ' ' }, '1 234.5'],
    ['12345678901234567890.5', { thousandSeparator: ',', scale: 0 }, '12,345,678,901,234,567,891'],
    ['007', {}, '7'],
    ['1e5', { thousandSeparator: ',' }, '1e5'],
    ['', {}, ''],
  ] as const)('formats %s with %o as %s', (value, format, expected) => {
    expect(formatNumber(value, format)).toBe(expected)
  })
})

describe('formatSize()', () => {
  it.each([[0, '0 bytes'], [1, '1 byte'], [1023, '1023 bytes'], [1536, '1.5 KB'], [1048576, '1 MB'], [5_000_000, '4.77 MB'], ['2048', '2 KB']] as const)('writes %s as %s', (bytes, expected) => {
    expect(formatSize(bytes)).toBe(expected)
  })

  it('is undefined for a size that is not a number', () => {
    expect(formatSize(undefined)).toBeUndefined()
    expect(formatSize('big')).toBeUndefined()
  })
})

describe('trimText()', () => {
  it('trims to the length, the ellipsis counting toward it, and leaves shorter text and no length alone', () => {
    expect(trimText('https://druxtjs.org/modules/entity', 20)).toBe('https://druxtjs.org…')
    expect(trimText('Druxt', 20)).toBe('Druxt')
    expect(trimText('Druxt renders Drupal', '')).toBe('Druxt renders Drupal')
    expect(trimText('Druxt renders Drupal', 0)).toBe('Druxt renders Drupal')
  })
})

describe('entityPath()', () => {
  it('is the alias, else core\'s path for a node, term, user or media item', () => {
    expect(entityPath({ type: 'node--page', attributes: { path: { alias: '/about' }, drupal_internal__nid: 1 } })).toBe('/about')
    expect(entityPath({ type: 'node--page', attributes: { path: { alias: null }, drupal_internal__nid: 1 } })).toBe('/node/1')
    expect(entityPath({ type: 'taxonomy_term--tags', attributes: { drupal_internal__tid: 5 } })).toBe('/taxonomy/term/5')
    expect(entityPath({ type: 'user--user', attributes: { drupal_internal__uid: 2 } })).toBe('/user/2')
    expect(entityPath({ type: 'media--image', attributes: { drupal_internal__mid: 3 } })).toBe('/media/3')
    expect(entityPath({ type: 'paragraph--text', attributes: { drupal_internal__id: 4 } })).toBeUndefined()
    expect(entityPath(undefined)).toBeUndefined()
  })

  // Drupal gives an alias as text. In a link it is a path, where a `?` or a `#` would end it and Drupal reads a `+`
  // as a space.
  it('gives an alias as a URL writes it, each segment percent-encoded', () => {
    const aliased = (alias: string) => entityPath({ type: 'node--page', attributes: { path: { alias }, drupal_internal__nid: 1 } })
    expect(aliased('/research&development+more')).toBe('/research%26development%2Bmore')
    expect(aliased('/what? why/a#b')).toBe('/what%3F%20why/a%23b')
    expect(aliased('/café/100%')).toBe('/caf%C3%A9/100%25')
    expect(aliased('/recipes/deep-mediterranean_quiche.html')).toBe('/recipes/deep-mediterranean_quiche.html')
  })
})

describe('named date formats', () => {
  afterEach(() => vi.restoreAllMocks())

  it('names the formats a formatter reads, less custom and the locked html_* formats', () => {
    expect(namedFormats('timestamp', { date_format: 'medium', tooltip: { date_format: 'long' } })).toEqual(['medium', 'long'])
    expect(namedFormats('timestamp', { date_format: 'custom', tooltip: { date_format: '' } })).toEqual([])
    expect(namedFormats('datetime_default', {})).toEqual(['medium'])
    expect(namedFormats('daterange_default', { format_type: 'html_date' })).toEqual([])
    expect(namedFormats('datetime_custom', { date_format: 'Y' })).toEqual([])
  })

  // A format's machine name can be any word, such as one an object inherits.
  it('names a format whose name an object inherits, such as constructor', () => {
    expect(namedFormats('datetime_default', { format_type: 'constructor' })).toEqual(['constructor'])
    expect(namedFormats('timestamp', { date_format: 'toString' })).toEqual(['toString'])
  })

  /** A store holding resources by type, and a server reader answering with the given formats. */
  const fake = (formats: Array<Record<string, unknown>> | Error) => {
    const held: Record<string, unknown>[] = []
    const store = {
      peekResources: vi.fn(({ type }: { type: string }) => (type === DATE_FORMAT_TYPE ? held : [])),
      // The store's exact read: one resource under the prefix asked for, with no other language's copy in its place.
      peekResource: vi.fn(({ type, id }: { type: string, id: string }) => (type === DATE_FORMAT_TYPE ? held.find((format) => format.id === id) : undefined)),
      addResource: vi.fn(({ resource }: { resource: { data: Record<string, unknown> } }) => { held.push(resource.data) }),
    }
    const read = vi.fn(async () => {
      if (formats instanceof Error) throw formats
      return formats.map((attributes, i) => ({ type: DATE_FORMAT_TYPE, id: `f${i}`, attributes }))
    })
    return { store, read, load: () => loadDateFormats(store as never, 'en', read as never) }
  }

  it('seeds the store from the server\'s reader once, and reads the patterns from the store', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { store, read, load } = fake([{ drupal_internal__id: 'medium', pattern: 'D, m/d/Y - H:i' }, { drupal_internal__id: 'short', pattern: 'm/d/Y - H:i' }])
    await load()
    await load()
    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith('en')
    expect(store.addResource).toHaveBeenCalledWith({ prefix: 'en', resource: { data: expect.objectContaining({ id: 'f0' }) } })
    expect(heldDateFormats(store as never, 'en')).toEqual({ medium: 'D, m/d/Y - H:i', short: 'm/d/Y - H:i' })
    expect(warn).not.toHaveBeenCalled()
  })

  it('reads nothing without a reader, as in the browser', async () => {
    const { store, read } = fake([{ drupal_internal__id: 'medium', pattern: 'Y' }])
    await loadDateFormats(store as never, 'en')
    expect(read).not.toHaveBeenCalled()
    expect(heldDateFormats(store as never, 'en')).toEqual({})
  })

  it('holds no patterns when Drupal serves the formats with only their labels', async () => {
    const { store, load } = fake([{ label: 'Default medium date' }])
    await load()
    expect(heldDateFormats(store as never, 'en')).toEqual({})
  })

  it('swallows a failed read', async () => {
    const { store, load } = fake(new Error('403'))
    await expect(load()).resolves.toBeUndefined()
    expect(heldDateFormats(store as never, 'en')).toEqual({})
  })

  /** The druxt store on a client whose Drupal answers only its index. */
  const sparseStore = () => {
    const { fetch } = drupal({ 'GET /jsonapi': index('', ['node--page']) })
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(new DruxtClient(BASE_URL, { fetch })) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return useDruxtStore()
  }

  it('holds a date page\'s formats in one shape, read on the server with Drupal\'s links or through the site\'s route without', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-20T00:00:00Z') })
    try {
      const attributes = { drupal_internal__id: 'medium', label: 'Default medium date', pattern: 'D, m/d/Y - H:i' }
      // The server's read: the resource as Drupal sends it, with its admin URLs.
      const server = { type: DATE_FORMAT_TYPE, id: 'f1', links: { self: { href: `${BASE_URL}/jsonapi/date_format/date_format/f1` }, 'delete-form': { href: `${BASE_URL}/admin/config/regional/date-time/formats/manage/medium/delete` } }, attributes }
      // The route's answer, which a client navigation reads.
      const route = { type: DATE_FORMAT_TYPE, id: 'f1', attributes }
      const direct = sparseStore()
      await loadDateFormats(direct as never, 'en', async () => [server] as never)
      const navigated = sparseStore()
      await loadDateFormats(navigated as never, 'en', async () => [route] as never)
      expect(JSON.stringify(direct.$state)).toBe(JSON.stringify(navigated.$state))
      expect(JSON.stringify(direct.$state)).not.toContain('/admin/')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('applyDisplay()', () => {
  const title = { id: 'title', type: 'string', label: { text: 'Title', position: 'inline' } }

  it('is the schema itself without a display', () => {
    expect(applyDisplay(title)).toBe(title)
  })

  it('replaces the formatter, and keeps the rest of the schema', () => {
    expect(applyDisplay({ ...title, cardinality: 1 }, { type: 'string_link' })).toEqual({ ...title, cardinality: 1, type: 'string_link' })
  })

  it('replaces the label text where the display puts it, or above when it hides it, and hides it for false', () => {
    expect(applyDisplay(title, { label: 'Recipe' }).label).toEqual({ text: 'Recipe', position: 'inline' })
    expect(applyDisplay({ ...title, label: { text: 'Title', position: 'hidden' } }, { label: 'Recipe' }).label).toEqual({ text: 'Recipe', position: 'above' })
    expect(applyDisplay(title, { label: false }).label).toEqual({ text: null, position: 'hidden' })
  })
})
