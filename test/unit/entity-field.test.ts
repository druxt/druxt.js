import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Schema } from '@druxt/schema/types'
import { INHERITED_KEYS } from '../inherited'
import { classesFor, isMultiple, itemsFor, kindOf, labelFor, labelKeyFor } from '../../packages/entity/src/runtime/field'
import { booleanLabel, decodeEntities, entityClasses, entityLabel, formatDate, isDateOnly, itemClasses, labelClasses, listClasses, listLabel, localPath, numberAffixes, splitOffset, stripTags, toDrupalDate, toNumber, trimHtml } from '../../packages/entity/src/runtime/utils/items'
import { linkTarget } from '../../packages/entity/src/runtime/link'

const page = JSON.parse(readFileSync(new URL('../__fixtures__/schemas/node--page--default--view.json', import.meta.url), 'utf8')) as Schema
const card = JSON.parse(readFileSync(new URL('../__fixtures__/schemas/node--article--card--view.json', import.meta.url), 'utf8')) as Schema

describe('classesFor()', () => {
  it('is undefined without a schema', () => {
    expect(classesFor()).toBeUndefined()
  })

  it('lists the id, resource type, entity type, bundle, mode and schema type', () => {
    expect(classesFor(page)).toBe('node--page--default--view node--page node page default view')
  })

  it('leaves out a missing bundle', () => {
    expect(classesFor({ ...page, config: { ...page.config, bundle: null } })).toBe('node--page--default--view node--page node default view')
  })
})

describe('itemsFor()', () => {
  const field = page.fields[0]!
  const withMode = { settings: { ...field.settings, display: { view_mode: 'teaser' } } }

  it.each([undefined, null])('is empty for %s', (value) => {
    expect(itemsFor(value, false, field)).toEqual([])
    expect(itemsFor(value, true, field)).toEqual([])
  })

  it('wraps a scalar', () => {
    expect(itemsFor('a', false, field)).toEqual(['a'])
  })

  it('copies an array', () => {
    const value = ['a', 'b']
    const items = itemsFor(value, false, field)
    expect(items).toEqual(['a', 'b'])
    expect(items).not.toBe(value)
  })

  it('maps a relationship, in the default mode', () => {
    expect(itemsFor({ data: [{ type: 'user--user', id: 'a' }, { type: 'user--user', id: 'b' }] }, true, field))
      .toEqual([{ type: 'user--user', uuid: 'a', mode: 'default' }, { type: 'user--user', uuid: 'b', mode: 'default' }])
  })

  it('maps a single relationship, in the schema\'s view mode', () => {
    expect(itemsFor({ data: { type: 'user--user', id: 'a' } }, true, withMode)).toEqual([{ type: 'user--user', uuid: 'a', mode: 'teaser' }])
  })

  it('keeps a relationship\'s meta', () => {
    expect(itemsFor({ data: { type: 'file--file', id: 'a', meta: { alt: 'Alt' } } }, true, field)).toEqual([{ type: 'file--file', uuid: 'a', mode: 'default', meta: { alt: 'Alt' } }])
  })

  it('is empty for a relationship with no data', () => {
    expect(itemsFor({ data: null }, true, field)).toEqual([])
  })
})

describe('labelFor()', () => {
  it('uses the schema\'s text and position', () => {
    expect(labelFor(page.fields[0]!, 'view')).toEqual({ text: 'Body', position: 'hidden' })
    expect(labelFor({ id: 'a', label: { text: 'A', position: 'inline' } }, 'view')).toEqual({ text: 'A', position: 'inline' })
  })

  it('defaults the position to above', () => {
    expect(labelFor(card.fields[0]!, 'view')).toEqual({ text: 'Media Image', position: 'hidden' })
    expect(labelFor({ id: 'a', label: { text: 'A', position: null } }, 'view')).toEqual({ text: 'A', position: 'above' })
  })

  it('falls back to the capitalized id in a form', () => {
    expect(labelFor({ id: 'title', label: { text: null, position: null } }, 'form')).toEqual({ text: 'Title', position: 'above' })
  })

  it('keeps Drupal\'s visually_hidden label for screen readers, as a hidden label', () => {
    expect(labelFor({ id: 'field_media_image', label: { text: 'Image', position: 'visually_hidden' } }, 'view')).toEqual({ text: 'Image', position: 'hidden', visuallyHidden: true })
    expect(labelFor({ id: 'field_media_image', label: { text: 'Image', position: 'hidden' } }, 'view')).toEqual({ text: 'Image', position: 'hidden' })
  })

  it('hides a view label without text', () => {
    expect(labelFor({ id: 'field_extra', label: { text: null, position: 'above' } }, 'view')).toEqual({ position: 'hidden' })
  })

  it('labels a core base field as Drupal does, and any other form field by its id as words', () => {
    expect(labelFor({ id: 'uid', label: { text: null, position: 'above' } }, 'view')).toEqual({ text: 'Authored by', position: 'above' })
    expect(labelFor({ id: 'created', label: { text: null, position: 'above' } }, 'form')).toEqual({ text: 'Authored on', position: 'above' })
    expect(labelFor({ id: 'langcode', label: { text: null, position: null } }, 'form').text).toBe('Language')
    expect(labelFor({ id: 'revision_log', label: { text: null, position: null } }, 'form').text).toBe('Revision log')
    // Drupal's label for the entity type, where it differs.
    expect(labelFor({ id: 'status', label: { text: null, position: null } }, 'form', { entityType: 'user' }).text).toBe('User status')
    expect(labelFor({ id: 'status', label: { text: null, position: null } }, 'form', { entityType: 'node' }).text).toBe('Published')
    expect(labelFor({ id: 'created', label: { text: null, position: null } }, 'form', { entityType: 'user' }).text).toBe('Created')
    // A view on a page in another language shows no English base label, until 2.1.0 reads Drupal's translations.
    expect(labelFor({ id: 'uid', label: { text: null, position: 'above' } }, 'view', { langcode: 'es' })).toEqual({ position: 'hidden' })
    expect(labelFor({ id: 'uid', label: { text: null, position: 'above' } }, 'view', { langcode: 'en' }).text).toBe('Authored by')
    // Drupal's own label wins.
    expect(labelFor({ id: 'uid', label: { text: 'Chef', position: 'above' } }, 'form').text).toBe('Chef')
  })
})

describe('kindOf()', () => {
  it.each([
    ['text_default', 'text'],
    ['text_textarea_with_summary', 'text'],
    ['string_textfield', 'string'],
    ['string', 'string'],
    ['basic_string', 'string'],
    ['string_long', 'string'],
    ['language', 'string'],
    ['language_select', 'string'],
    ['boolean_checkbox', 'boolean'],
    ['boolean', 'boolean'],
    ['datetime_timestamp', 'datetime'],
    ['datetime_default', 'datetime'],
    ['timestamp', 'datetime'],
    ['daterange_default', 'datetime'],
    ['date_plain', 'datetime'],
    ['file_default', 'file'],
    ['image', 'image'],
    ['image_image', 'image'],
    ['link', 'link'],
    ['number_integer', 'number'],
    ['list_default', 'list'],
    ['entity_reference_entity_view', 'reference'],
    ['entity_reference_autocomplete', 'reference'],
    ['entity_reference_label', 'reference_label'],
    ['entity_reference_entity_id', 'reference_id'],
    ['email_mailto', 'email'],
    ['telephone_link', 'telephone'],
    ['file_table', 'file'],
    ['timestamp_ago', 'datetime'],
    ['datetime_time_ago', 'datetime'],
    ['daterange_custom', 'datetime'],
    ['link_separate', 'link'],
    ['number_decimal', 'number'],
    ['entity_reference_revisions_entity_view', 'reference'],
    ['layout_paragraphs', 'reference'],
    ['path', 'unknown'],
    [null, 'unknown'],
  ] as const)('maps %s to %s', (type, kind) => {
    expect(kindOf({ type })).toBe(kind)
  })
})

describe('isMultiple()', () => {
  it('follows the cardinality when present', () => {
    expect(isMultiple({ cardinality: 1 }, ['a', 'b'])).toBe(false)
    expect(isMultiple({ cardinality: -1 }, 'a')).toBe(true)
    expect(isMultiple({ cardinality: 3 }, 'a')).toBe(true)
  })

  it('follows the value without a cardinality', () => {
    expect(isMultiple({ cardinality: null }, ['a'])).toBe(true)
    expect(isMultiple({}, { data: [] })).toBe(true)
    expect(isMultiple({}, { data: { id: 'a' } })).toBe(false)
    expect(isMultiple(undefined, 'a')).toBe(false)
    expect(isMultiple({}, undefined)).toBe(false)
  })
})

describe('localPath()', () => {
  it('prefixes a path with the language', () => {
    expect(localPath('/about', 'es')).toBe('/es/about')
    expect(localPath('/', 'es')).toBe('/es')
  })

  it('leaves a path without a language, or already prefixed', () => {
    expect(localPath('/about')).toBe('/about')
    expect(localPath('/es/about', 'es')).toBe('/es/about')
    expect(localPath('/es', 'es')).toBe('/es')
  })

  // 1.x compared a path's first segment with the prefix decoded, so a path Drupal wrote under it was left alone.
  it('leaves a path already under a prefix that is not the langcode, or that a URL percent-encodes', () => {
    expect(localPath('/spanish/acerca-de-umami', 'spanish')).toBe('/spanish/acerca-de-umami')
    expect(localPath('/fran%C3%A7ais/x', 'français')).toBe('/fran%C3%A7ais/x')
    expect(localPath('/spanish-food', 'spanish')).toBe('/spanish/spanish-food')
    expect(linkTarget('/spanish/acerca-de-umami', 'spanish')).toEqual({ to: '/spanish/acerca-de-umami' })
  })
})

describe('linkTarget()', () => {
  it.each([
    ['https://druxtjs.org', undefined, { href: 'https://druxtjs.org' }],
    ['//druxtjs.org', undefined, { href: '//druxtjs.org' }],
    ['mailto:druxt@example.com', undefined, { href: 'mailto:druxt@example.com' }],
    ['internal:/path', 'es', { to: '/es/path' }],
    ['entity:node/1', undefined, { to: '/node/1' }],
    ['/path', undefined, { to: '/path' }],
    ['route:<front>', 'es', { to: '/es' }],
  ])('points %s under %s to %j', (uri, lang, target) => {
    expect(linkTarget(uri, lang)).toEqual(target)
  })

  // The rest of 0.26.0's link rules (#1165).
  it.each(['internal:#details', 'internal:?tab=2', '#details', '?tab=2'])('keeps %s on the current page, under no prefix', (uri) => {
    expect(linkTarget(uri, 'es')).toEqual({ to: uri.replace('internal:', '') })
  })

  it('links a Drupal file as an href, under no language prefix', () => {
    expect(linkTarget('/sites/default/files/guide.pdf', 'es')).toEqual({ href: '/sites/default/files/guide.pdf' })
    expect(linkTarget('base:sites/default/files/guide.pdf', 'es')).toEqual({ href: '/sites/default/files/guide.pdf' })
    expect(linkTarget('internal:/system/files/private.pdf', 'es')).toEqual({ href: '/system/files/private.pdf' })
  })

  it('reads a base: URI as a path on the site', () => {
    expect(linkTarget('base:recipes', 'es')).toEqual({ to: '/es/recipes' })
    expect(linkTarget('base:/recipes')).toEqual({ to: '/recipes' })
  })

  it('asks the site\'s rule first, for a path and for an absolute URL', () => {
    const site = (url: string) => (url === '/sites/default/files/guide.pdf' ? { href: 'https://drupal.test/sites/default/files/guide.pdf' } : url === 'https://drupal.test/recipes?tag=12' ? { to: '/recipes?tag=12' } : undefined)
    expect(linkTarget('/sites/default/files/guide.pdf', 'es', site)).toEqual({ href: 'https://drupal.test/sites/default/files/guide.pdf' })
    expect(linkTarget('https://drupal.test/recipes?tag=12', 'es', site)).toEqual({ to: '/recipes?tag=12' })
    expect(linkTarget('https://druxtjs.org', 'es', site)).toEqual({ href: 'https://druxtjs.org' })
    expect(linkTarget('/about', 'es', site)).toEqual({ to: '/es/about' })
  })

  it.each(['javascript:alert(1)', 'route:<nolink>', 'internal://evil.example', '', undefined])('points %s nowhere', (uri) => {
    expect(linkTarget(uri)).toBeUndefined()
  })
})

describe('stripTags()', () => {
  it('removes every tag', () => {
    expect(stripTags('<p>A <em>b</em></p><script')).toBe('A b')
    expect(stripTags('A <scr<script>ipt>b')).toBe('A ipt>b')
    expect(stripTags('No tags')).toBe('No tags')
  })

  it('ends a tag at the first > outside a quoted attribute value', () => {
    expect(stripTags('<h2><a title="x > y">Read</a></h2>')).toBe('Read')
    expect(stripTags("<a title='x > y' href=\"/a\">Read</a>")).toBe('Read')
    // An unclosed quote ends the tag at the first >, as before.
    expect(stripTags('<a title="x>Read')).toBe('Read')
    // So does a tag with no > outside its quoted values.
    expect(stripTags('<a b=">"'.repeat(3))).toBe('"""')
  })

  // Each such tag was once read to the end of the text for a `>` outside a quoted value, which took seconds here.
  it('reads the text once, however many tags end inside a quoted value', () => {
    const started = performance.now()
    expect(stripTags('<a b=">"'.repeat(25_000))).toBe('"'.repeat(25_000))
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('trimHtml()', () => {
  it('keeps HTML shorter than the length', () => {
    expect(trimHtml('<p>Druxt</p>', 10)).toBe('<p>Druxt</p>')
  })

  it('cuts at the last space, and closes the open elements', () => {
    expect(trimHtml('<p>Druxt renders Drupal.</p>', 15)).toBe('<p>Druxt renders</p>')
    expect(trimHtml('<div><p>Druxt <em>renders</em> Drupal</p></div>', 9)).toBe('<div><p>Druxt <em></em></p></div>')
  })

  // Drupal counts characters, not UTF-16 units. A character outside the Basic Multilingual Plane is one.
  it('counts a character such as an emoji as one, and never splits it', () => {
    expect(trimHtml('<h2>😀abc def</h2>', 1)).toBe('<h2>😀</h2>')
    expect(trimHtml('<p>😀😀 ab</p>', 2)).toBe('<p>😀😀</p>')
  })

  it('cuts at a word\'s end when a space follows it', () => {
    expect(trimHtml('<p>Druxt renders</p>', 5)).toBe('<p>Druxt</p>')
  })

  it('counts an entity as one character, and never closes a void element', () => {
    expect(trimHtml('<p>A&amp;B<br>C D</p>', 5)).toBe('<p>A&amp;B<br>C</p>')
  })

  it('cuts only in text, never inside a quoted attribute value', () => {
    expect(trimHtml('<p><a title="x > y">Read more here</a></p>', 9)).toBe('<p><a title="x > y">Read more</a></p>')
  })

  // Each `<` was once read to the end of the text for its `>`, which took seconds here.
  it('reads the text once, however many tags it leaves open', () => {
    const started = performance.now()
    expect(trimHtml('<'.repeat(200_000), 5).length).toBe(5)
    expect(trimHtml('<a b="'.repeat(100_000), 5)).toBe('<a')
    // A `>` in every quoted value and none outside one, so each tag ends at its first `>`.
    expect(trimHtml('<a b=">"'.repeat(25_000), 5)).toBe(`${'<a b=">"'.repeat(5)}<a b=">${'</a>'.repeat(6)}`)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('listLabel()', () => {
  it('gives the allowed value\'s label, from a map or a list', () => {
    expect(listLabel({ type: 'list_default', settings: { config: {}, display: {}, allowed_values: { veg: 'Vegetarian' } } as never }, 'veg')).toBe('Vegetarian')
    expect(listLabel({ type: 'list_default', settings: { config: {}, display: {}, storage: { allowed_values: [{ value: 1, label: 'One' }] } } }, 1)).toBe('One')
  })

  it('gives the key without the allowed values, for an unknown key, and for list_key', () => {
    expect(listLabel({ type: 'list_default', settings: { config: {}, display: {} } }, 'veg')).toBe('veg')
    expect(listLabel({ type: 'list_default', settings: { config: {}, display: {}, allowed_values: { a: 'A' } } as never }, 'veg')).toBe('veg')
    expect(listLabel({ type: 'list_key', settings: { config: {}, display: {}, allowed_values: { veg: 'Vegetarian' } } as never }, 'veg')).toBe('veg')
  })

  // Every object has a `constructor` and a `toString`. Neither is an allowed value unless the field lists it.
  it.each(['constructor', 'toString', '__proto__'])('gives the key for %s, a value named like an object property', (key) => {
    expect(listLabel({ type: 'list_default', settings: { config: {}, display: {}, allowed_values: { a: 'A' } } as never }, key)).toBe(key)
    expect(listLabel({ type: 'list_default', settings: { config: {}, display: {}, allowed_values: JSON.parse(`{"${key}":"Listed"}`) } as never }, key)).toBe('Listed')
  })
})

describe('numberAffixes()', () => {
  const settings = (display: Record<string, unknown>) => ({ settings: { config: { prefix: '$', suffix: ' serving| servings' }, display } })

  it('gives the prefix and suffix when the formatter shows them, singular for one', () => {
    expect(numberAffixes(settings({ prefix_suffix: true }), 1)).toEqual({ prefix: '$', suffix: ' serving' })
    expect(numberAffixes(settings({ prefix_suffix: true }), 4)).toEqual({ prefix: '$', suffix: ' servings' })
  })

  it('gives none when the formatter hides them', () => {
    expect(numberAffixes(settings({}), 4)).toEqual({ prefix: '', suffix: '' })
  })
})

describe('booleanLabel()', () => {
  const schema = (display: Record<string, unknown>, config: Record<string, unknown> = {}) => ({ settings: { config, display } })

  it('uses the field\'s on and off labels by default', () => {
    expect(booleanLabel(schema({}), true)).toBe('On')
    expect(booleanLabel(schema({ format: 'default' }, { on_label: 'Published', off_label: 'Draft' }), false)).toBe('Draft')
  })

  it('uses a named format, or the custom labels', () => {
    expect(booleanLabel(schema({ format: 'yes-no' }), true)).toBe('Yes')
    expect(booleanLabel(schema({ format: 'custom', format_custom_true: 'Si', format_custom_false: 'No' }), true)).toBe('Si')
  })
})

describe('formatDate()', () => {
  it('formats a date and time in UTC, keeping the value for the datetime attribute', () => {
    expect(formatDate('2021-10-25T00:48:44+00:00', { lang: 'en' })).toEqual({ datetime: '2021-10-25T00:48:44+00:00', text: new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date('2021-10-25T00:48:44Z')) })
  })

  it('formats a date without a time as a date', () => {
    expect(formatDate('2021-10-25', { lang: 'en' }).text).toBe('Oct 25, 2021')
  })

  it('reads a date and time with no offset as UTC, whatever the reader\'s time zone', () => {
    const tz = process.env.TZ
    process.env.TZ = 'Australia/Sydney'
    try {
      expect(formatDate('2021-10-25T23:30:00', { lang: 'en' }).text).toBe(formatDate('2021-10-25T23:30:00+00:00', { lang: 'en' }).text)
    } finally {
      process.env.TZ = tz
    }
  })

  it('reads a timestamp in seconds', () => {
    expect(formatDate(0).datetime).toBe('1970-01-01T00:00:00.000Z')
  })

  it('keeps a value that is not a date as its text, and survives an unknown language', () => {
    expect(formatDate('soon')).toEqual({ datetime: 'soon', text: 'soon' })
    expect(formatDate('2021-10-25', { lang: 'not a language' }).text).toBe('Oct 25, 2021')
  })
})

describe('splitOffset()', () => {
  it.each([
    ['2021-10-25T00:48:44+00:00', { local: '2021-10-25T00:48:44', offset: '+00:00' }],
    ['2021-10-25T00:48:44-05:00', { local: '2021-10-25T00:48:44', offset: '-05:00' }],
    ['2021-10-25T00:48:44Z', { local: '2021-10-25T00:48:44', offset: 'Z' }],
    ['2021-10-25T00:48', { local: '2021-10-25T00:48', offset: '' }],
    [undefined, { local: '', offset: '' }],
  ])('splits %s', (value, parts) => {
    expect(splitOffset(value)).toEqual(parts)
  })
})

describe('entityLabel()', () => {
  it('reads the title, label, display name or name', () => {
    expect(entityLabel({ attributes: { title: 'Page' } })).toBe('Page')
    expect(entityLabel({ attributes: { name: 'druxt', display_name: 'Druxt' } })).toBe('Druxt')
    expect(entityLabel({ attributes: {} })).toBeUndefined()
  })

  // A read of a field the request did not fetch warns in development, so the probe stops at the first answer.
  it('reads no candidate past the first that answers, so a term\'s name is read without its title or label', () => {
    const read: string[] = []
    const attributes = new Proxy({ name: 'Routing' } as Record<string, unknown>, { get: (target, key) => { read.push(String(key)); return target[String(key)] } })
    expect(entityLabel({ type: 'taxonomy_term--documentation_section', attributes })).toBe('Routing')
    expect(read).toEqual(['name'])
    // A user's display name still comes first, through its type's label key, and a resource with no type still tries it.
    expect(entityLabel({ type: 'user--user', attributes: { name: 'druxt', display_name: 'Druxt' } })).toBe('Druxt')
    expect(entityLabel({ attributes: { name: 'druxt', display_name: 'Druxt' } })).toBe('Druxt')
    expect(entityLabel()).toBeUndefined()
  })
})

describe('kindOf() for a responsive image', () => {
  it('is an image', () => {
    expect(kindOf({ type: 'responsive_image' })).toBe('image')
  })
})

describe('isDateOnly()', () => {
  it('reads the storage\'s datetime_type, else the value', () => {
    expect(isDateOnly({ settings: { config: {}, display: {}, storage: { datetime_type: 'date' } } }, '2021-10-25T00:00:00+00:00')).toBe(true)
    expect(isDateOnly({ settings: { config: {}, display: {} } }, '2021-10-25')).toBe(true)
    expect(isDateOnly({ settings: { config: {}, display: {} } }, '2021-10-25T00:00:00+00:00')).toBe(false)
  })
})

describe('toDrupalDate()', () => {
  it('writes RFC 3339 with seconds, keeping the offset or adding UTC', () => {
    expect(toDrupalDate('2021-07-03T16:20', '+10:00')).toBe('2021-07-03T16:20:00+10:00')
    expect(toDrupalDate('2021-07-03T16:20:15')).toBe('2021-07-03T16:20:15+00:00')
  })

  it('writes Y-m-d for a date only, and nothing for an empty input', () => {
    expect(toDrupalDate('2021-07-03', '', true)).toBe('2021-07-03')
    expect(toDrupalDate('')).toBeUndefined()
  })
})

describe('toNumber()', () => {
  const schema = (config: Record<string, unknown> = {}) => ({ settings: { config, display: {} } })

  it('keeps the value\'s type', () => {
    expect(toNumber('6', 5, schema())).toBe(6)
    expect(toNumber('13.50', '12.50', schema())).toBe('13.50')
    expect(toNumber('2.25', 1.5, schema())).toBe(2.25)
  })

  it('writes a new value as a string when the field has a scale, and nothing for an empty input', () => {
    expect(toNumber('1.10', undefined, schema({ scale: 2 }))).toBe('1.10')
    expect(toNumber('1.10', undefined, { settings: { config: {}, display: {}, storage: { precision: 10, scale: 2 } } })).toBe('1.10')
    expect(toNumber('3', undefined, schema())).toBe(3)
    expect(toNumber('', 5, schema())).toBeUndefined()
  })
})

describe('decodeEntities()', () => {
  it('decodes common named and numeric entities, and leaves others', () => {
    expect(decodeEntities('Fish &amp; chips &#33; &#x41; &lt;b&gt; &nbsp;&unknown;')).toBe('Fish & chips ! A <b> \u00A0&unknown;')
  })

  it('leaves a name every object inherits, such as constructor', () => {
    expect(decodeEntities('&constructor; &toString; &amp;')).toBe('&constructor; &toString; &')
  })
})

describe('itemClasses(), labelClasses(), listClasses() and entityClasses()', () => {
  it('names the kind, formatter and field, kebab-cased and once each, and a multiple field', () => {
    expect(itemClasses('reference_label', { id: 'field_tags', type: 'entity_reference_label' }, true))
      .toEqual(['druxt-field__item', 'druxt-field__item--reference-label', 'druxt-field__item--entity-reference-label', 'druxt-field__item--field-tags', 'druxt-field__item--multiple'])
    expect(itemClasses('image', { id: 'field_image', type: 'image' })).toEqual(['druxt-field__item', 'druxt-field__item--image', 'druxt-field__item--field-image'])
  })

  it('names the label\'s position and field', () => {
    expect(labelClasses('inline', 'field_tags')).toEqual(['druxt-field__label', 'druxt-field__label--inline', 'druxt-field__label--field-tags'])
  })

  it('names a multi-value field\'s list by its field', () => {
    expect(listClasses('field_tags')).toEqual(['druxt-field__items', 'druxt-field__items--field-tags'])
  })

  it('names an entity root\'s mode and resource type in kebab case, the resource type keeping its --', () => {
    expect(entityClasses('node--recipe', 'teaser')).toEqual(['druxt-entity', 'druxt-entity--teaser', 'druxt-entity--node--recipe'])
    expect(entityClasses('taxonomy_term--tags', 'medium_8_7')).toEqual(['druxt-entity', 'druxt-entity--medium-8-7', 'druxt-entity--taxonomy-term--tags'])
  })
})

describe('labelKeyFor()', () => {
  it.each([
    ['node--page', 'title'],
    ['taxonomy_term--tags', 'name'],
    ['user--user', 'display_name'],
    ['media--image', 'name'],
    ['block_content--basic', 'info'],
    ['paragraph--text', 'label'],
    ['config_pages--site', 'label'],
  ])('gives %s the key %s', (type, key) => {
    expect(labelKeyFor(type)).toBe(key)
  })

  it('reads the entity type from the schema, and the schema\'s own label key first', () => {
    expect(labelKeyFor('x', { config: { entityType: 'node', bundle: 'page', mode: 'full', schemaType: 'view', filter: [] } })).toBe('title')
    expect(labelKeyFor('node--page', { config: { entityType: 'node', bundle: 'page', mode: 'full', schemaType: 'view', filter: [], labelKey: 'headline' } })).toBe('headline')
  })
})

// An entity type, a field and a formatter setting are Drupal's own names. Any of them can be one every object
// inherits a member for, such as `constructor`.
describe.each(INHERITED_KEYS)('with the name %s', (name) => {
  it('labelKeyFor() gives an entity type of that name the label key of any type Druxt does not know', () => {
    expect(labelKeyFor(`${name}--thing`)).toBe('label')
    expect(labelKeyFor('node--page', { config: { ...page.config, entityType: name } })).toBe('label')
  })

  it('labelFor() gives a field of that name no built-in label, and an entity type of that name none either', () => {
    expect(labelFor({ id: name, label: { text: null, position: null } }, 'view')).toEqual({ position: 'hidden' })
    expect(labelFor({ id: name, label: { text: null, position: null } }, 'view', { entityType: 'user' })).toEqual({ position: 'hidden' })
    // `Object.name` and `Object.length` are members of what the entity type's own labels would read.
    for (const id of ['name', 'length', 'keys']) expect(labelFor({ id, label: { text: null, position: null } }, 'view', { entityType: name }).text, id).toBe(labelFor({ id, label: { text: null, position: null } }, 'view', { entityType: 'thing' }).text)
    expect(labelFor({ id: name, label: { text: 'Own', position: 'inline' } }, 'view')).toEqual({ text: 'Own', position: 'inline' })
  })

  it('booleanLabel() reads a format of that name as the field\'s own labels, as any format Druxt does not know', () => {
    const schema = (display: Record<string, unknown>, config: Record<string, unknown> = {}) => ({ settings: { config, display } })
    expect(booleanLabel(schema({ format: name }), true)).toBe('On')
    expect(booleanLabel(schema({ format: name }, { on_label: 'Published', off_label: 'Draft' }), false)).toBe('Draft')
  })
})
