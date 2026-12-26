import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { withoutComments } from '../html'
import { page } from './payload'

/** The keys of the payload's `data`, the entries useAsyncData sent. Devalue stores each value in a flat array, and an object holds indexes. */
const payloadKeys = (html: string): string[] => {
  const data = JSON.parse(/<script type="application\/json" data-nuxt-data[^>]*>(.*?)<\/script>/s.exec(html)![1]!) as unknown[]
  // A reactive value is written as ["ShallowReactive", index] or ["Reactive", index].
  const at = (index: number): unknown => {
    const value = data[index]
    return Array.isArray(value) && typeof value[0] === 'string' && value[0].endsWith('Reactive') ? at(value[1] as number) : value
  }
  const root = at(0) as Record<string, number>
  return Object.keys(at(root.data!) as Record<string, number>)
}

/** Each `<ul class="shared">`'s items, in document order. */
const lists = (html: string): string[][] =>
  [...html.matchAll(/<ul class="shared"[^>]*>(.*?)<\/ul>/gs)].map(([, list]) => [...list!.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map(([, item]) => item!.trim()))

/**
 * Instances of one module with the same inputs share one entry, and each renders all of it in the server render. A
 * server render runs no watcher after setup, so an instance that did not run the pipeline must restore the entry itself.
 */
describe('useDruxtModule(), instances sharing data in a server render', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/shared', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  it('renders the full data in two instances with the same inputs, from one entry and one fetch', async () => {
    await $fetch('/api/fetches')
    const html = await $fetch<string>('/two-instances')
    expect(lists(html)).toEqual([['First', 'Second', 'Third'], ['First', 'Second', 'Third']])
    expect(payloadKeys(html).filter((key) => key.startsWith('druxt:DruxtShared'))).toHaveLength(1)
    expect(await $fetch('/api/fetches')).toMatchObject({ fetches: 1 })
  })

  it('renders the full data in three instances with the same inputs, beside one with its own', async () => {
    await $fetch('/api/fetches')
    const html = await $fetch<string>('/three-instances')
    const full = ['First', 'Second', 'Third']
    expect(lists(html)).toEqual([full, full, full, ['First', 'Second']])
    expect(payloadKeys(html).filter((key) => key.startsWith('druxt:DruxtShared'))).toHaveLength(2)
    expect(await $fetch('/api/fetches')).toMatchObject({ fetches: 2 })
  })

  it('renders the route in two DruxtRouters for the same path, from one entry', async () => {
    await $fetch('/api/fetches')
    const html = await $fetch<string>('/two-routers')
    const labels = [...html.matchAll(/<h2 class="route"[^>]*>([^<]*)<\/h2>/g)].map(([, label]) => label!.trim())
    expect(labels).toEqual(['Borscht with pork ribs', 'Borscht with pork ribs'])
    expect(payloadKeys(html).filter((key) => key.startsWith('druxt:DruxtRouter:'))).toHaveLength(1)
    const { requests } = await $fetch<{ requests: string[] }>('/api/fetches')
    expect(requests.filter((url) => url.includes('/router/translate-path'))).toHaveLength(1)
  })

  it('renders the entity in two DruxtEntity instances for the same uuid, from one entry', async () => {
    await $fetch('/api/fetches')
    const html = await $fetch<string>('/two-entities')
    // The site's wrapper receives the entity's root classes with its own.
    const titles = [...html.matchAll(/<h3 class="entity druxt-entity druxt-entity--default druxt-entity--node--recipe"[^>]*>([^<]*)<\/h3>/g)].map(([, title]) => title!.trim())
    expect(titles).toEqual(['Borscht with pork ribs', 'Borscht with pork ribs'])
    expect(payloadKeys(html).filter((key) => key.startsWith('druxt:DruxtEntity:'))).toHaveLength(1)
    const { requests } = await $fetch<{ requests: string[] }>('/api/fetches')
    expect(requests.filter((url) => /\/jsonapi\/node\/recipe\/[\w-]+/.test(url))).toHaveLength(1)
  })

  // A production build: a denied or missing file renders nothing, never DruxtDebug's error panel.
  it('renders an image Drupal doesn\'t have quietly, with no list item and no error panel', async () => {
    const html = await $fetch<string>('/denied-files')
    const section = (name: string) => html.match(new RegExp(`<section class="${name}">([\\s\\S]*?)</section>`))![1]!
    expect(html).not.toContain('druxt-debug')
    expect(html).not.toContain('<details')
    // Every reference denied: the list is empty, a known limit, as the field renders before its references load.
    expect(withoutComments(section('many'))).toBe('<ul class="druxt-field__items druxt-field__items--field-image"></ul>')
    expect(withoutComments(section('one')).trim()).toBe('')
  })

  // A production build: a reference rendered through its display, or through a formatter Druxt does not know, renders
  // nothing for an entity Drupal refuses, never DruxtDebug's error panel.
  it('renders a refused entity reference quietly, with no error panel', async () => {
    const html = await $fetch<string>('/denied-references')
    const section = (name: string) => html.match(new RegExp(`<section class="${name}">([\\s\\S]*?)</section>`))![1]!
    expect(html).not.toContain('druxt-debug')
    expect(html).not.toContain('<details')
    for (const name of ['rendered', 'unknown']) {
      // Both render the entity through its display, which has no item for an entity that renders nothing.
      expect(section(name)).not.toContain('druxt-field__item')
      expect(section(name)).not.toMatch(/Not Found|Forbidden/)
    }
  })

  // A production build, with no Druxt CSS: each single value is a block element of its own, so two never run together.
  it('renders consecutive single-value fields as separate block elements', async () => {
    const html = await $fetch<string>('/single-values')
    const main = withoutComments(html.match(/<main>([\s\S]*?)<\/main>/)![1]!)
    expect(main).toBe('<div class="druxt-field__item druxt-field__item--number druxt-field__item--number-integer druxt-field__item--field-cooking-time">30</div>'
      + '<div class="druxt-field__item druxt-field__item--list druxt-field__item--list-default druxt-field__item--field-difficulty">medium</div>')
  })

  // A production build, with no Druxt CSS: a visually hidden label, as Umami's media images have, hides itself.
  it('renders a visually hidden label that hides itself with an inline style', async () => {
    const html = await $fetch<string>('/single-values')
    const aside = withoutComments(html.match(/<aside>([\s\S]*?)<\/aside>/)![1]!)
    expect(aside).toBe('<span class="druxt-field__label druxt-field__label--hidden druxt-field__label--field-caption" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;">Caption</span>'
      + '<div class="druxt-field__item druxt-field__item--string druxt-field__item--field-caption">A quiche</div>')
  })

  it('renders a full page\'s title above its fields, from the default output', async () => {
    const html = await $fetch<string>('/full-entity')
    expect(html).toMatch(/<h1 class="druxt-entity__label">Borscht with pork ribs<\/h1>.*druxt-field__item/s)
    expect(html.match(/<h1\b/g)).toHaveLength(1)
  })

  it('renders no title on a full page when Drupal publishes the title setting off, over the module\'s default', async () => {
    const html = await $fetch<string>('/full-entity-drupal-off')
    expect(html).toContain('druxt-field__item')
    expect(html.match(/<h1\b/g)).toBeNull()
  })

  it('renders a named date format with the pattern the server read, held for the process until a cache clear', async () => {
    const formatRequests = async () => (await $fetch<{ requests: string[] }>('/api/fetches')).requests.filter((url) => url.includes('/date_format/date_format'))
    await formatRequests()
    const time = '<div class="druxt-field__item druxt-field__item--datetime druxt-field__item--timestamp druxt-field__item--created"><time datetime="2021-10-25T00:48:44+00:00" title="Monday, October 25, 2021 - 11:48">Mon, 10/25/2021 - 11:48</time></div>'
    const first = await $fetch<string>('/date-formats')
    expect(first).toContain(time)
    // The payload carries the formats and the text, so the browser requests neither.
    expect(first).toContain(String.raw`"medium","D, m\u002Fd\u002FY - H:i"`)
    expect(await $fetch<string>('/date-formats')).toContain(time)
    // The browser's route serves the same hold, for a page reached by client navigation: each format's type, id and
    // attributes only, so no backend URL reaches the browser.
    const response = await fetch('/api/_druxt/date-formats/-')
    const served = await response.json() as Array<Record<string, unknown> & { attributes: Record<string, unknown> }>
    expect(served.find((format) => format.attributes.drupal_internal__id === 'medium')?.attributes.pattern).toBe('D, m/d/Y - H:i')
    expect(served.every((format) => Object.keys(format).sort().join() === 'attributes,id,type')).toBe(true)
    expect(JSON.stringify(served)).not.toContain('links')
    // Revalidated by its ETag each time, so a clear shows at once.
    expect(response.headers.get('cache-control')).toBe('no-cache')
    const etag = response.headers.get('etag')!
    expect(etag).toMatch(/^"[\w-]+"$/)
    expect((await fetch('/api/_druxt/date-formats/-', { headers: { 'If-None-Match': etag } })).status).toBe(304)
    expect(await formatRequests()).toHaveLength(1)
    // A prefix the site has no language for is not found, and Drupal is not read for it.
    expect((await fetch('/api/_druxt/date-formats/xx')).status).toBe(404)
    expect((await fetch('/api/_druxt/date-formats/not%20a%20prefix')).status).toBe(404)
    expect(await formatRequests()).toHaveLength(0)
    // A language the site has is read once, under its prefix.
    expect((await fetch('/api/_druxt/date-formats/es')).status).toBe(200)
    expect(await formatRequests()).toHaveLength(1)

    expect((await fetch('/api/_druxt/cache/clear', { method: 'POST', headers: { 'X-Druxt-Secret': 'standalone-secret' } })).status).toBe(204)
    expect(await $fetch<string>('/date-formats')).toContain(time)
    expect(await formatRequests()).toHaveLength(1)
  })

  it('runs a module whose fetchData reads Drupal through ctx.client after an await', async () => {
    // Read from the list itself. The payload holds the titles too, in the module's state.
    const titles = [...page(await $fetch<string>('/after-await')).querySelectorAll('ol.after-await li')].map((item) => item.textContent?.trim())
    expect(titles).toContain('Borscht with pork ribs')
  })

  it('renders nothing in production for an unknown module name', async () => {
    const html = await $fetch<string>('/unknown-module')
    expect(html).toMatch(/<main class="unknown"[^>]*>(<!--[^>]*-->)*<\/main>/)
  })
})
