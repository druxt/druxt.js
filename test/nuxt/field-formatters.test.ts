// cspell:ignore español
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { computed, defineComponent, h, provide } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, createError, useNuxtApp, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtFieldSchema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { renderItem } from '../../packages/entity/src/runtime/render'
import { DRUXT_FIELD_ENTITY } from '../../packages/entity/src/runtime/contract'
import { BASE_URL, drupal, FILE_UUID, index, individual, PAGE_UUID, requested, USER_UUID, userResource } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle, withoutAnchors } from './helpers'

enableAutoUnmount(afterEach)

// A file with a size, and the page the fields belong to.
const file = {
  type: 'file--file',
  id: FILE_UUID,
  links: { self: { href: `${BASE_URL}/jsonapi/file/file/${FILE_UUID}` } },
  attributes: { filename: 'druxt.pdf', filesize: 1536, uri: { value: 'public://druxt.pdf', url: '/sites/default/files/druxt.pdf' } },
}
const page = { type: 'node--page', id: PAGE_UUID, attributes: { title: 'About Druxt', drupal_internal__nid: 1, path: { alias: '/about-druxt' } }, relationships: {} }

const DATE_FORMATS = [
  { type: 'date_format--date_format', id: 'f1', attributes: { drupal_internal__id: 'medium', label: 'Default medium date', pattern: 'D, m/d/Y - H:i' } },
  { type: 'date_format--date_format', id: 'f2', attributes: { drupal_internal__id: 'long', label: 'Default long date', pattern: 'l, F j, Y - H:i' } },
]

let calls: Call[]
const site = (types: string[], routes: Parameters<typeof drupal>[0] = {}) => {
  const fake = drupal({
    'GET /jsonapi': index('', types),
    'GET /es/jsonapi': index('/es', types),
    [`GET /jsonapi/file/file/${FILE_UUID}`]: individual(file as never),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

const fromDrupal = () => useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))

beforeAll(() => {
  registerEndpoint('/api/_druxt/date-formats/-', () => {
    siteRequests.push('/api/_druxt/date-formats/-')
    if (!routes.has('/api/_druxt/date-formats/-')) throw createError({ statusCode: 404 })
    return routes.get('/api/_druxt/date-formats/-')
  })
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

// The site's own server routes, answered in place of a Nitro server, and the paths the browser asked for.
const routes = new Map<string, unknown>()
let siteRequests: string[] = []

beforeEach(() => {
  routes.clear()
  siteRequests = []
  // Each test's field renders afresh: fields with the same formatter and id share their data, as they do on a page.
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  site(['file--file'])
})

afterEach(() => {
  fromDrupal().value = {}
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** A field's schema for a formatter, with its display settings and the field's own. */
const schemaFor = (type: string, display: Record<string, unknown> = {}, more: Record<string, unknown> = {}): DruxtFieldSchema => ({
  id: 'field_test',
  description: '',
  label: { text: null, position: null },
  required: false,
  type,
  weight: 0,
  thirdPartySettings: {},
  settings: { config: {}, display },
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view', filter: [], href: '' },
  ...more,
} as unknown as DruxtFieldSchema)

/** The field's markup, inside the page it belongs to, once its output has rendered. */
const render = async (schema: DruxtFieldSchema, value: unknown, { relationship = false, langcode, until = '.druxt-field__item' }: { relationship?: boolean, langcode?: string, until?: string } = {}) => {
  const wrapper = await mountSuspended(defineComponent({
    setup: () => {
      provide(DRUXT_FIELD_ENTITY, computed(() => page as never))
      return () => h('main', [h(DruxtFieldComponent as Component, { schema, relationship, langcode, modelValue: value })])
    },
  }))
  await settle(() => expect(wrapper.find(until).exists()).toBe(true))
  return withoutAnchors(wrapper.find('main').element.innerHTML)
}

const classes = (kind: string, formatter: string) => [...new Set(['druxt-field__item', `druxt-field__item--${kind}`, `druxt-field__item--${formatter}`, 'druxt-field__item--field-test'])].join(' ')

describe('DruxtField formatter settings', () => {
  it('string: link_to_entity links the text to the entity\'s path under the URL\'s language', async () => {
    expect(await render(schemaFor('string', { link_to_entity: true }), 'About Druxt', { langcode: 'es' }))
      .toBe(`<div class="${classes('string', 'string')}"><a href="/es/about-druxt">About Druxt</a></div>`)
    expect(await render(schemaFor('string', { link_to_entity: false }), 'About Druxt'))
      .toBe(`<div class="${classes('string', 'string')}">About Druxt</div>`)
  })

  it('language: native_language names the language in itself', async () => {
    expect(await render(schemaFor('language', { native_language: true, link_to_entity: false }), 'es'))
      .toBe(`<div class="${classes('string', 'language')}">español</div>`)
    expect(await render(schemaFor('language', { native_language: false }), 'es'))
      .toBe(`<div class="${classes('string', 'language')}">Spanish</div>`)
  })

  it('basic_string: line breaks become br elements, the text staying text', async () => {
    expect(await render(schemaFor('basic_string'), 'Line one\nLine <b>two</b>\r\nThree'))
      .toBe(`<div class="${classes('string', 'basic-string')}">Line one<br>Line &lt;b&gt;two&lt;/b&gt;<br>Three</div>`)
  })

  it('number_integer and number_decimal: the thousand and decimal separators and the scale, with the prefix and suffix', async () => {
    expect(await render(schemaFor('number_integer', { thousand_separator: ',', prefix_suffix: true }, { settings: { config: { suffix: ' serve| serves' }, display: { thousand_separator: ',', prefix_suffix: true } } }), 12345))
      .toBe(`<div class="${classes('number', 'number-integer')}">12,345 serves</div>`)
    expect(await render(schemaFor('number_decimal', { thousand_separator: '.', decimal_separator: ',', scale: 2, prefix_suffix: true }, { settings: { config: { prefix: '€' }, display: { thousand_separator: '.', decimal_separator: ',', scale: 2, prefix_suffix: true } } }), '1234567.891'))
      .toBe(`<div class="${classes('number', 'number-decimal')}">€1.234.567,89</div>`)
  })

  describe('dates', () => {
    const value = '2021-10-25T00:48:44+00:00'

    it('timestamp: a custom format in the formatter\'s time zone, with a tooltip', async () => {
      expect(await render(schemaFor('timestamp', { date_format: 'custom', custom_date_format: 'Y-m-d H:i P', timezone: 'Australia/Sydney', tooltip: { date_format: 'html_date', custom_date_format: '' } }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp')}"><time datetime="${value}" title="2021-10-25">2021-10-25 11:48 +11:00</time></div>`)
    })

    it('timestamp: a named format falls back to its Intl style when Drupal does not list the formats, requesting none', async () => {
      expect(await render(schemaFor('timestamp', { date_format: 'medium', custom_date_format: '', timezone: '', tooltip: { date_format: '', custom_date_format: '' } }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp')}"><time datetime="${value}">Oct 25, 2021, 12:48 AM</time></div>`)
      expect(calls.map((c) => c.url).filter((url) => url.includes('date_format'))).toEqual([])
    })

    it('timestamp: a named format uses Drupal\'s pattern from the formats the store holds, as the payload carries them', async () => {
      site(['file--file', 'date_format--date_format'], { 'GET /jsonapi/date_format/date_format': { data: DATE_FORMATS } })
      for (const data of DATE_FORMATS) useDruxtStore().addResource({ resource: { data: data as never } })
      expect(await render(schemaFor('timestamp', { date_format: 'medium', timezone: 'Australia/Sydney', tooltip: { date_format: 'long' } }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp')}"><time datetime="${value}" title="Monday, October 25, 2021 - 11:48">Mon, 10/25/2021 - 11:48</time></div>`)
    })

    it('timestamp: the browser reads the formats from the site\'s route, never from Drupal', async () => {
      site(['file--file', 'date_format--date_format'], { 'GET /jsonapi/date_format/date_format': { data: DATE_FORMATS } })
      routes.set('/api/_druxt/date-formats/-', DATE_FORMATS)
      expect(await render(schemaFor('timestamp', { date_format: 'long', timezone: 'Australia/Sydney' }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp')}"><time datetime="${value}">Monday, October 25, 2021 - 11:48</time></div>`)
      expect(siteRequests).toEqual(['/api/_druxt/date-formats/-'])
      expect(calls.map((c) => c.url).filter((url) => url.includes('date_format'))).toEqual([])
      // A second field reads them from the store.
      clearNuxtData()
      await render(schemaFor('timestamp', { date_format: 'medium', timezone: 'Australia/Sydney' }), value)
      expect(siteRequests).toEqual(['/api/_druxt/date-formats/-'])
    })

    it('timestamp: falls back to the Intl style when the site\'s route fails, as on a static host', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await render(schemaFor('timestamp', { date_format: 'long', timezone: 'Australia/Sydney' }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp')}"><time datetime="${value}">Monday, October 25, 2021 at 11:48 AM</time></div>`)
      expect(siteRequests).toEqual(['/api/_druxt/date-formats/-'])
    })

    it('datetime_default, datetime_custom and datetime_plain: the named format, the pattern, and the storage format', async () => {
      expect(await render(schemaFor('datetime_default', { format_type: 'html_datetime', timezone_override: 'America/Los_Angeles' }), '2021-10-25T00:48:44'))
        .toBe(`<div class="${classes('datetime', 'datetime-default')}"><time datetime="2021-10-25T00:48:44">2021-10-24T17:48:44-0700</time></div>`)
      expect(await render(schemaFor('datetime_custom', { date_format: 'l jS \\o\\f F Y', timezone_override: '' }), '2021-10-25T00:48:44'))
        .toBe(`<div class="${classes('datetime', 'datetime-custom')}"><time datetime="2021-10-25T00:48:44">Monday 25th of October 2021</time></div>`)
      expect(await render(schemaFor('datetime_plain', { timezone_override: 'Australia/Sydney' }), '2021-10-25T00:48:44'))
        .toBe(`<div class="${classes('datetime', 'datetime-plain')}"><time datetime="2021-10-25T00:48:44">2021-10-25T11:48:44</time></div>`)
      expect(await render(schemaFor('datetime_plain', { timezone_override: 'America/Los_Angeles' }), '2021-10-25'))
        .toBe(`<div class="${classes('datetime', 'datetime-plain')}"><time datetime="2021-10-25">2021-10-25</time></div>`)
    })

    it('daterange_*: both ends with the separator, one end by from_to, and one date for equal ends', async () => {
      const range = { value: '2021-10-25', end_value: '2021-10-27' }
      expect(await render(schemaFor('daterange_custom', { date_format: 'M j', separator: 'to', from_to: 'both' }), range))
        .toBe(`<div class="${classes('datetime', 'daterange-custom')}"><time datetime="2021-10-25">Oct 25</time> to <time datetime="2021-10-27">Oct 27</time></div>`)
      expect(await render(schemaFor('daterange_plain', { separator: '-', from_to: 'end_date' }), range))
        .toBe(`<div class="${classes('datetime', 'daterange-plain')}"><time datetime="2021-10-27">2021-10-27</time></div>`)
      expect(await render(schemaFor('daterange_default', { format_type: 'html_date', separator: '-', from_to: 'both' }), { value: '2021-10-25', end_value: '2021-10-25' }))
        .toBe(`<div class="${classes('datetime', 'daterange-default')}"><time datetime="2021-10-25">2021-10-25</time></div>`)
    })

    it('daterange_*: one item holding a time for each end, an en dash between them when the formatter sets no separator', async () => {
      const html = await render(schemaFor('daterange_default', { format_type: 'html_date', from_to: 'both' }), { value: '2021-10-25', end_value: '2021-10-27' })
      expect(html).toBe(`<div class="${classes('datetime', 'daterange-default')}"><time datetime="2021-10-25">2021-10-25</time> \u2013 <time datetime="2021-10-27">2021-10-27</time></div>`)
      expect(html.match(/<time /g)).toHaveLength(2)
      // RFC 3339, as Drupal gives it.
      expect(await render(schemaFor('daterange_plain', { from_to: 'both' }), { value: '2021-10-25T09:00:00+00:00', end_value: '2021-10-25T17:00:00+00:00' }))
        .toMatch(/^<div class="[^"]+"><time datetime="2021-10-25T09:00:00\+00:00">[^<]+<\/time> \u2013 <time datetime="2021-10-25T17:00:00\+00:00">[^<]+<\/time><\/div>$/)
    })

    it('timestamp_ago and datetime_time_ago: the interval with the past or future format and the granularity', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2021-10-28T03:00:00Z'))
      expect(await render(schemaFor('timestamp_ago', { future_format: '@interval hence', past_format: '@interval ago', granularity: 2 }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp-ago')}"><time datetime="${value}">3 days 2 hours ago</time></div>`)
      expect(await render(schemaFor('datetime_time_ago', { future_format: 'in @interval', past_format: '@interval ago', granularity: 1 }), '2021-11-04T03:00:00'))
        .toBe(`<div class="${classes('datetime', 'datetime-time-ago')}"><time datetime="2021-11-04T03:00:00">in 1 week</time></div>`)
    })

    it('timestamp: time_diff writes the interval, the tooltip keeping its own format', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2021-10-25T01:00:00Z'))
      expect(await render(schemaFor('timestamp', { date_format: 'html_date', timezone: 'UTC', tooltip: { date_format: 'html_time' }, time_diff: { enabled: true, past_format: '@interval ago', granularity: 1 } }), value))
        .toBe(`<div class="${classes('datetime', 'timestamp')}"><time datetime="${value}" title="00:48:44">11 minutes ago</time></div>`)
    })
  })

  describe('links', () => {
    const item = { uri: 'https://druxtjs.org/modules/entity', title: 'The Druxt entity module' }

    it('link: trim_length, rel and target, with noopener for a new window', async () => {
      expect(await render(schemaFor('link', { trim_length: 10, url_only: false, url_plain: false, rel: 'nofollow', target: '_blank' }), item))
        .toBe(`<div class="${classes('link', 'link')}"><a target="_blank" rel="nofollow noopener" href="https://druxtjs.org/modules/entity">The Druxt…</a></div>`)
    })

    it('link: url_only shows the URL, and url_plain writes it as text', async () => {
      expect(await render(schemaFor('link', { trim_length: 80, url_only: true, url_plain: false, rel: '', target: '' }), item))
        .toBe(`<div class="${classes('link', 'link')}"><a href="https://druxtjs.org/modules/entity">https://druxtjs.org/modules/entity</a></div>`)
      expect(await render(schemaFor('link', { url_only: true, url_plain: true }), item))
        .toBe(`<div class="${classes('link', 'link')}">https://druxtjs.org/modules/entity</div>`)
    })

    it('link_separate: the title, then the URL as the link', async () => {
      expect(await render(schemaFor('link_separate', { trim_length: 25, rel: 'nofollow', target: '' }), item))
        .toBe(`<div class="${classes('link', 'link-separate')}"><span class="druxt-field__link-title">The Druxt entity module</span> <a rel="nofollow" href="https://druxtjs.org/modules/entity" class="druxt-field__link-url">https://druxtjs.org/modu…</a></div>`)
    })

    it('email_mailto and telephone_link: a mailto link, and a tel link with the formatter\'s title', async () => {
      expect(await render(schemaFor('email_mailto'), 'hello@druxtjs.org'))
        .toBe(`<div class="${classes('email', 'email-mailto')}"><a href="mailto:hello@druxtjs.org">hello@druxtjs.org</a></div>`)
      expect(await render(schemaFor('telephone_link', { title: 'Call us' }), '+61 2 1234 5678'))
        .toBe(`<div class="${classes('telephone', 'telephone-link')}"><a href="tel:%2B61212345678">Call us</a></div>`)
      expect(await render(schemaFor('telephone_link', { title: '' }), '1234'))
        .toBe(`<div class="${classes('telephone', 'telephone-link')}"><a href="tel:1234">1234</a></div>`)
    })
  })

  describe('files and references', () => {
    const related = (meta: Record<string, unknown> = {}) => ({ data: { type: 'file--file', id: FILE_UUID, meta } })

    it('image: image_link to the content or the file, and image_loading', async () => {
      const options = { relationship: true, until: 'img' }
      expect(await render(schemaFor('image', { image_style: '', image_link: 'content', image_loading: { attribute: 'lazy' } }), related({ alt: 'Logo' }), options))
        .toBe(`<div class="${classes('image', 'image')}"><a href="/about-druxt"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="Logo" loading="lazy"></a></div>`)
      expect(await render(schemaFor('image', { image_link: 'file', image_loading: { attribute: 'eager' } }), related({ alt: 'Logo' }), options))
        .toBe(`<div class="${classes('image', 'image')}"><a href="https://drupal.test/sites/default/files/druxt.pdf"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="Logo" loading="eager"></a></div>`)
      expect(await render(schemaFor('image', { image_link: '' }), related({ alt: 'Logo', width: 10, height: 20 }), options))
        .toBe(`<div class="${classes('image', 'image')}"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="Logo" width="10" height="20" loading="lazy"></div>`)
      // The title written in Drupal reaches the image. An empty one, which Drupal sends for a field with none, is left out.
      expect(await render(schemaFor('image', { image_link: '' }), related({ alt: 'Logo', title: 'The Druxt logo' }), options))
        .toBe(`<div class="${classes('image', 'image')}"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="Logo" title="The Druxt logo" loading="lazy"></div>`)
      expect(await render(schemaFor('image', { image_link: '' }), related({ alt: 'Logo', title: '' }), options))
        .toBe(`<div class="${classes('image', 'image')}"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="Logo" loading="lazy"></div>`)
    })

    it('file_default: use_description_as_link_text, and file_url_plain', async () => {
      const options = { relationship: true }
      expect(await render(schemaFor('file_default', { use_description_as_link_text: true }), related({ description: 'The brochure' }), options))
        .toBe(`<div class="${classes('file', 'file-default')}"><a href="https://drupal.test/sites/default/files/druxt.pdf">The brochure</a></div>`)
      expect(await render(schemaFor('file_default', { use_description_as_link_text: false }), related({ description: 'The brochure' }), options))
        .toBe(`<div class="${classes('file', 'file-default')}"><a href="https://drupal.test/sites/default/files/druxt.pdf">druxt.pdf</a></div>`)
      expect(await render(schemaFor('file_url_plain'), related(), options))
        .toBe(`<div class="${classes('file', 'file-url-plain')}">https://drupal.test/sites/default/files/druxt.pdf</div>`)
    })

    it('file_table: a table of each file\'s name and size', async () => {
      expect(await render(schemaFor('file_table', { use_description_as_link_text: true }), related(), { relationship: true, until: 'tr.druxt-field__item' }))
        .toBe(`<table class="druxt-field__table"><thead><tr><th>Attachment</th><th>Size</th></tr></thead><tbody><tr class="${classes('file', 'file-table')}"><td><a class="druxt-field__file" href="https://drupal.test/sites/default/files/druxt.pdf">druxt.pdf</a></td><td>1.5 KB</td></tr></tbody></table>`)
    })

    it('entity_reference_label: link on links to the entity, off writes its label', async () => {
      const options = { relationship: true }
      expect(await render(schemaFor('entity_reference_label', { link: true }), related(), options))
        .toBe(`<div class="${classes('reference-label', 'entity-reference-label')}">druxt.pdf</div>`)
    })

    it('author: the user\'s name, linked to the user', async () => {
      site(['file--file', 'user--user'], { [`GET /jsonapi/user/user/${USER_UUID}`]: individual({ ...userResource, attributes: { ...userResource.attributes, drupal_internal__uid: 3 } }) })
      expect(await render(schemaFor('author'), { data: { type: 'user--user', id: USER_UUID } }, { relationship: true, until: 'a' }))
        .toBe(`<div class="${classes('reference-label', 'author')}"><a href="/user/3">Druxt</a></div>`)
    })

    it('media_thumbnail: the media item\'s thumbnail, through the media item', async () => {
      const MEDIA_UUID = 'b0b0b0b0-0000-4000-8000-000000000030'
      const media = { type: 'media--image', id: MEDIA_UUID, links: { self: { href: `${BASE_URL}/jsonapi/media/image/${MEDIA_UUID}` } }, attributes: { name: 'Logo' }, relationships: { thumbnail: { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'The logo', width: 10, height: 20 } } } } }
      site(['file--file', 'media--image'], { [`GET /jsonapi/media/image/${MEDIA_UUID}`]: individual(media as never, [file as never]) })
      expect(await render(schemaFor('media_thumbnail', { image_link: '' }), { data: { type: 'media--image', id: MEDIA_UUID } }, { relationship: true, until: 'img' }))
        .toBe(`<div class="${classes('image', 'media-thumbnail')}"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="The logo" width="10" height="20" loading="lazy"></div>`)
    })

    it('a feed\'s formatter renders nothing, its label included', async () => {
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: schemaFor('file_rss_enclosure', {}, { label: { text: 'File', position: 'above' } }), relationship: true, modelValue: related() })]),
      }))
      // The field's placeholder goes once its run has settled.
      await settle(() => expect(withoutAnchors(wrapper.find('main').element.innerHTML)).toBe(''))
      await settle()
      expect(withoutAnchors(wrapper.find('main').element.innerHTML)).toBe('')
      expect(requested(calls).filter((call) => call.includes('/file/'))).toEqual([])
    })

    it('entity_reference_entity_id: the target\'s id', async () => {
      expect(await render(schemaFor('entity_reference_entity_id'), { data: { type: 'node--page', id: PAGE_UUID, meta: { drupal_internal__target_id: 7 } } }, { relationship: true }))
        .toBe(`<div class="${classes('reference-id', 'entity-reference-entity-id')}">7</div>`)
    })
  })

  describe('label positions', () => {
    // The shape of Umami's media image display: Drupal renders a visually hidden label for screen readers.
    const media = (position: string) => schemaFor('image', { image_link: '', image_style: 'medium_8_7', image_loading: { attribute: 'lazy' } }, {
      id: 'field_media_image',
      label: { text: 'Image', position },
      required: true,
      weight: 1,
      settings: { config: { alt_field: true, alt_field_required: true }, display: { image_link: '', image_style: 'medium_8_7', image_loading: { attribute: 'lazy' } } },
    })

    it('visually_hidden: the label stays in the markup, marked hidden, before the value', async () => {
      const html = await render(media('visually_hidden'), { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'Druxt' } } }, { relationship: true, until: 'img' })
      // The label hides itself, as production loads no Druxt CSS.
      const style = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;'
      expect(html).toBe(`<span class="druxt-field__label druxt-field__label--hidden druxt-field__label--field-media-image" style="${style}">Image</span>`
        + '<div class="druxt-field__item druxt-field__item--image druxt-field__item--field-media-image"><img src="https://drupal.test/sites/default/files/druxt.pdf" alt="Druxt" loading="lazy"></div>')
    })

    it('hidden: no label at all', async () => {
      const html = await render(media('hidden'), { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'Druxt' } } }, { relationship: true, until: 'img' })
      expect(html).not.toContain('druxt-field__label')
      expect(html).not.toContain('Image<')
    })
  })

  describe('a field that allows several values', () => {
    const listed = (kind: string, formatter: string) => `${classes(kind, formatter)} druxt-field__item--multiple`
    const ul = '<ul class="druxt-field__items druxt-field__items--field-test">'

    it('renders a list, one list item per item, each carrying the item\'s classes', async () => {
      const html = await render(schemaFor('string', {}, { cardinality: -1 }), ['Pastry', 'Egg', 'Flour'])
      expect(html).toBe(`${ul}<li class="${listed('string', 'string')}">Pastry</li><li class="${listed('string', 'string')}">Egg</li><li class="${listed('string', 'string')}">Flour</li></ul>`)
      expect(html.match(/<li /g)).toHaveLength(3)
    })

    it('renders a list for a field whose cardinality allows several values while it holds one', async () => {
      expect(await render(schemaFor('string', {}, { cardinality: 3 }), 'Pastry'))
        .toBe(`${ul}<li class="${listed('string', 'string')}">Pastry</li></ul>`)
    })

    it('renders a single-value field as before, with no list', async () => {
      expect(await render(schemaFor('string', {}, { cardinality: 1 }), 'Pastry'))
        .toBe(`<div class="${classes('string', 'string')}">Pastry</div>`)
    })

    it('decides by the value\'s shape without a cardinality in the schema', async () => {
      expect(await render(schemaFor('string'), ['Pastry', 'Egg'])).toMatch(/^<ul class="druxt-field__items druxt-field__items--field-test"><li [^>]+>Pastry<\/li><li [^>]+>Egg<\/li><\/ul>$/)
      expect(await render(schemaFor('string'), 'Pastry')).toBe(`<div class="${classes('string', 'string')}">Pastry</div>`)
    })

    it('keeps the label before the list, and an element item inside its list item without the classes', async () => {
      const html = await render(schemaFor('link', {}, { cardinality: -1, label: { text: 'Links', position: 'inline' } }), [{ uri: 'https://druxtjs.org', title: 'Druxt' }, { uri: 'https://www.drupal.org', title: 'Drupal' }])
      expect(html).toBe(`<span class="druxt-field__label druxt-field__label--inline druxt-field__label--field-test">Links</span>${ul}`
        + `<li class="${listed('link', 'link')}"><a href="https://druxtjs.org">Druxt</a></li>`
        + `<li class="${listed('link', 'link')}"><a href="https://www.drupal.org">Drupal</a></li></ul>`)
    })

    it('renders a date range list item with its two times', async () => {
      const html = await render(schemaFor('daterange_default', { format_type: 'html_date', from_to: 'both' }, { cardinality: -1 }), [{ value: '2021-10-25', end_value: '2021-10-27' }])
      expect(html).toBe(`${ul}<li class="${listed('datetime', 'daterange-default')}"><time datetime="2021-10-25">2021-10-25</time> \u2013 <time datetime="2021-10-27">2021-10-27</time></li></ul>`)
    })
  })

  describe('site defaults', () => {
    it('fill what the display lacks from druxt.entity.formatters, and Drupal\'s own settings, empty ones included, win', async () => {
      fromDrupal().value = { entity: { formatters: { link: { target: '_blank', rel: 'nofollow' }, number_integer: { thousand_separator: ' ' } } } }
      expect(await render(schemaFor('link', { trim_length: 80 }), { uri: 'https://druxtjs.org', title: 'Druxt' }))
        .toBe(`<div class="${classes('link', 'link')}"><a target="_blank" rel="nofollow noopener" href="https://druxtjs.org">Druxt</a></div>`)
      expect(await render(schemaFor('link', { rel: '', target: '_self' }), { uri: 'https://druxtjs.org', title: 'Druxt' }))
        .toBe(`<div class="${classes('link', 'link')}"><a target="_self" href="https://druxtjs.org">Druxt</a></div>`)
      expect(await render(schemaFor('number_integer', { thousand_separator: '' }), 12345))
        .toBe(`<div class="${classes('number', 'number-integer')}">12345</div>`)
      expect(await render(schemaFor('number_integer', {}), 12345))
        .toBe(`<div class="${classes('number', 'number-integer')}">12 345</div>`)
    })
  })

  describe('a referenced entity in the full view mode', () => {
    it('renders no title of its own, so the page has one h1', async () => {
      const RELATED = 'b0b0b0b0-0000-4000-8000-000000000020'
      const node = (id: string, title: string, related?: string) => ({
        type: 'node--page',
        id,
        links: { self: { href: `${BASE_URL}/jsonapi/node/page/${id}` } },
        attributes: { title, body: { value: `${title} body`, processed: `<p>${title} body</p>` } },
        relationships: { field_related: { data: related ? { type: 'node--page', id: related } : null } },
      })
      site(['node--page'], {
        [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(node(PAGE_UUID, 'The page', RELATED) as never),
        [`GET /jsonapi/node/page/${RELATED}`]: individual(node(RELATED, 'The related page') as never),
      })
      const display = {
        id: 'node--page--full--view',
        resourceType: 'node--page',
        groups: [],
        config: { entityType: 'node', bundle: 'page', mode: 'full', schemaType: 'view', filter: [] },
        fields: [
          { ...schemaFor('text_default'), id: 'body', config: undefined },
          { ...schemaFor('entity_reference_entity_view', { view_mode: 'full' }), id: 'field_related', config: undefined },
        ],
      }
      vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async () => display as never)
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID, mode: 'full' })]),
      }))
      await settle(() => expect(wrapper.text()).toContain('The related page body'))
      expect(wrapper.findAll('h1').map((node) => node.text())).toEqual(['The page'])
    })
  })

  describe('item attributes', () => {
    it('leaves an empty style off the item, and keeps one that sets something', async () => {
      const item = (style: unknown) => renderItem('unknown', { processed: '<p>Druxt</p>' }, { schema: schemaFor('layout_text'), schemaType: 'view', attrs: { style } })
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [item(''), item({}), item([]), item('color: red')]) }))
      expect(wrapper.find('main').element.innerHTML).toBe([
        ...Array(3).fill(`<div class="${classes('unknown', 'layout-text')}"><p>Druxt</p></div>`),
        `<div style="color: red;" class="${classes('unknown', 'layout-text')}"><p>Druxt</p></div>`,
      ].join(''))
    })
  })

  // A wrapper with a list of its own renders each item as DruxtField's own list does.
  describe('a list item', () => {
    it('comes from the runtime entry as renderListItem(): an <li> with the item\'s classes, and none for no output', async () => {
      const { renderListItem } = await import('../../packages/entity/src/runtime')
      const item = (value: string) => renderListItem('email', value, { schema: schemaFor('email_mailto'), schemaType: 'view' })
      expect(item('')).toBeUndefined()
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('ol', [item('a@example.com')]) }))
      expect(wrapper.find('ol').element.innerHTML).toBe(`<li class="${classes('email', 'email-mailto')}"><a href="mailto:a@example.com">a@example.com</a></li>`)
    })
  })
})
