import { fileURLToPath } from 'node:url'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { backend } from './proxy-backends'

/** A view's configuration entity: a fields row that renders the title, and the display options a test gives it. */
const config = (id: string, options: Record<string, unknown>) => ({
  type: 'view--view',
  id: `c3b2c1a0-0000-4000-8000-${id.padEnd(12, '0').slice(0, 12)}`,
  attributes: {
    drupal_internal__id: id,
    display: {
      default: { id: 'default', display_plugin: 'default', display_options: { row: { type: 'fields' }, fields: { title: { id: 'title', field: 'title', label: '' } }, ...options } },
      block_1: { id: 'block_1', display_plugin: 'block', display_options: {} },
    },
  },
})

const views: Record<string, ReturnType<typeof config>> = {
  plain: config('plain', { pager: { type: 'some', options: { items_per_page: 5 } } }),
  second: config('second', { pager: { type: 'full', options: { id: 1, items_per_page: 5 } } }),
  listing: config('listing', {
    pager: { type: 'full', options: { items_per_page: 5 } },
    filters: { title: { id: 'title', exposed: true, expose: { identifier: 'title' } } },
    sorts: { created: { id: 'created', exposed: true, expose: { label: 'Newest' } } },
  }),
}

// A fake Drupal with the three views: each answers one row, titled for the view and for the query it was asked with.
const drupal = await backend(({ method, url }, origin) => {
  if (method !== 'GET') return undefined
  const { pathname, searchParams } = new URL(url, origin)
  if (pathname === '/jsonapi') return { body: { links: { 'self': { href: `${origin}/jsonapi` }, 'view--view': { href: `${origin}/jsonapi/view/view` } } } }
  if (pathname === '/jsonapi/view/view') {
    const view = views[searchParams.get('filter[drupal_internal__id]') || '']
    return { body: { data: view ? [view] : [] } }
  }
  const [, id] = /^\/jsonapi\/views\/([^/]+)\/block_1$/.exec(pathname) || []
  if (!id || !views[id]) return undefined
  const asked = decodeURIComponent(searchParams.toString()) || 'no query'
  return { body: { data: [{ type: 'node--article', id: `a0a0a0a0-0000-4000-8000-${id.padEnd(12, '0').slice(0, 12)}`, attributes: { title: `${id} rows for ${asked}` } }], meta: { count: 1 }, links: {} } }
})
process.env.DRUXT_VIEWS_URL = drupal.origin

afterAll(() => drupal.close())

/** The results requests the fake Drupal received since the test began, decoded. */
const asked = () => drupal.received.map(({ url }) => decodeURIComponent(url)).filter((url) => url.startsWith('/jsonapi/views/'))

/** The query of each results request the fake Drupal received for a view, whole. */
const queries = (id: string) => asked().filter((url) => url.startsWith(`/jsonapi/views/${id}/`)).map((url) => url.split('?').slice(1).join('?') || 'no query')

describe('@druxt/views, installed alone: views placed on a page', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/views', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  beforeEach(() => {
    drupal.received.length = 0
  })

  /** The server's markup for one of the page's views, with an ampersand as it was written. */
  const section = (html: string, id: string): string => (new RegExp(`<section id="${id}">([\\s\\S]*?)</section>`).exec(html)?.[1] || '').replaceAll('&amp;', '&')

  it('renders each view on the server', async () => {
    const html = await $fetch<string>('/')
    for (const id of ['plain', 'second', 'listing']) expect(section(html, id)).toContain(`${id} rows for no query`)
  })

  it('renders each view at the state the URL holds for it', async () => {
    const html = await $fetch<string>('/?filter[title]=soup&sort=created&page=0,3')
    expect(section(html, 'listing')).toContain('listing rows for views-filter[title]=soup&views-sort[sort_by]=created')
    expect(section(html, 'second')).toContain('second rows for page=0,3')
    expect(section(html, 'plain')).toContain('plain rows for no query')
    expect(queries('listing')).toEqual(['views-filter[title]=soup&views-sort[sort_by]=created'])
    expect(queries('second')).toEqual(['page=0,3'])
    expect(queries('plain')).toEqual(['no query'])
  })

  // A page's URL holds the state of every view on it, and keys that are nobody's. A view takes what is its own, and
  // the server renders it whatever else the URL holds.
  it.each([
    ['another pager\'s page, for a view with no pager', '/?page=2', 'plain', 'plain rows for no query'],
    ['a page in the first pager\'s place, for a view whose pager has another ID', '/?page=2', 'second', 'second rows for no query'],
    ['its page in its own pager\'s place', '/?page=0,2', 'second', 'second rows for page=0,2'],
    ['another view\'s filter', '/?filter[difficulty]=easy', 'listing', 'listing rows for no query'],
    ['a sort it does not expose', '/?sort=changed', 'listing', 'listing rows for no query'],
  ])('renders a view on the server when the URL holds %s', async (_, path, id, expected) => {
    const html = await $fetch<string>(path)
    expect(section(html, id)).toContain(expected)
    // Drupal was asked once for the view, for what the view owns of the URL and nothing more.
    expect(queries(id)).toEqual([expected.replace(`${id} rows for `, '')])
  })
})
