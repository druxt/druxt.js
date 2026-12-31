import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { configGet, drush, hasDrush } from './drush'
import { testEditor } from './editor'

const BASE_URL = process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888'
const RUN = randomUUID()
const TITLE = `Druxt cache test ${RUN}`
const SAVED = `Druxt cache test saved ${RUN}`

// The editor and a published page of its own, so the save changes nothing the examples share.
const editor = testEditor({ client: 'druxt-cache-test', scope: 'druxt_cache_test', editor: 'druxt-cache-editor', title: TITLE, published: true, titles: [SAVED] })

/** The requests the server made to Drupal since the last call. */
const requests = async (): Promise<string[]> => (await $fetch<{ requests: string[] }>('/api/requests')).requests
/** The site's page for the test's node: Drupal's system path, as the page has no alias. */
const pagePath = async (uuid: string): Promise<string> => {
  const document = await (await globalThis.fetch(`${BASE_URL}/jsonapi/node/page/${uuid}`)).json() as { data: { attributes: { drupal_internal__nid: number } } }
  return `/node/${document.data.attributes.drupal_internal__nid}`
}

// The server keeps a response for as long as Drupal's page cache maximum age allows: the examples ship with 0.
describe.skipIf(!hasDrush)('@druxt/core, the server cache with cache.content', async () => {
  let uuid = ''
  let token = ''
  let path = ''
  // Drupal's own value, once it is read. Until then there is nothing to put back.
  let maxAge: string | undefined
  beforeAll(async () => {
    maxAge = configGet('system.performance', 'cache.page.max_age')
    drush(['config:set', '-y', 'system.performance', 'cache.page.max_age', '300'])
    drush(['cache:rebuild'])
    ;({ uuid, token } = await editor.prepare())
    path = await pagePath(uuid)
  }, 180_000)
  afterAll(() => {
    try {
      editor.tearDown()
    } finally {
      if (maxAge !== undefined) {
        drush(['config:set', '-y', 'system.performance', 'cache.page.max_age', maxAge])
        drush(['cache:rebuild'])
      }
    }
  })

  await setup({ rootDir: fileURLToPath(new URL('./fixtures/cache', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  it('answers a warm anonymous render with no request to Drupal', async () => {
    await requests()
    const first = await $fetch<string>(path)
    expect(first).toContain(TITLE)
    expect((await requests()).length).toBeGreaterThan(0)
    const second = await $fetch<string>(path)
    expect(second).toContain(TITLE)
    expect(await requests()).toEqual([])
  })

  it('reads Drupal for a signed-in render, whose token cookie is a credential', async () => {
    await requests()
    const response = await fetch(path, { headers: { accept: 'text/html', cookie: `druxt.auth.access_token=${encodeURIComponent(token)}; druxt.auth.session=on` } })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain(TITLE)
    expect((await requests()).length).toBeGreaterThan(0)
  })

  it('shows an editor\'s save through the proxy on the next anonymous render', async () => {
    const saved = await fetch(`/jsonapi/node/page/${uuid}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/vnd.api+json', 'accept': 'application/vnd.api+json', 'cookie': `druxt.auth.access_token=${encodeURIComponent(token)}; druxt.auth.session=on` },
      body: JSON.stringify({ data: { type: 'node--page', id: uuid, attributes: { title: SAVED } } }),
    })
    expect(saved.status).toBe(200)
    await requests()
    const html = await $fetch<string>(path)
    expect(html).toContain(SAVED)
    // Only what the save made stale is read again: the page's own documents, its type's collections and the route
    // lookup. Nothing else leaves the cache.
    const after = await requests()
    expect(after.length).toBeGreaterThan(0)
    expect(after.filter((url) => !/\/router\/translate-path|\/jsonapi\/node\/page(?:\/|\?|$)/.test(url)), after.join('\n')).toEqual([])
  })
})
