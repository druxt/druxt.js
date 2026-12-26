import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { languagesBackend } from './proxy-backends'

// A Drupal that serves French under a prefix outside ASCII, and three languages under a prefix with a character a
// URL reserves or cannot hold as it is. The site is built against it and served against it.
const drupal = await languagesBackend({ en: '', fr: 'français', de: 'a%23b', it: '50%', pt: 'a%3Fb' })
process.env.DRUXT_PROXY_BUILD_URL = drupal.origin

afterAll(async () => {
  await drupal.close()
})

describe('the proxy, for a language prefix a URL percent-encodes', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/proxy', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  // Each path as a browser sends it: percent-encoded, whatever spelling Drupal's settings have.
  it.each([
    '/fran%C3%A7ais/jsonapi/node/page?page[limit]=1',
    '/fran%C3%A7ais/jsonapi',
    '/a%23b/jsonapi/node/page',
    '/50%25/jsonapi/node/page',
    '/a%3Fb/jsonapi/node/page?page[limit]=1',
    '/fran%C3%A7ais/router/translate-path?path=/fran%C3%A7ais/node/1',
  ])('sends %s on to Drupal, with the path it came with', async (path) => {
    const before = drupal.received.length
    const response = await fetch(path)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ backend: 'languages' })
    expect(drupal.received.slice(before).map((request) => request.url)).toEqual([path])
  })

  it('leaves a path that only starts like a prefix to the site, without proxying it', async () => {
    const before = drupal.received.length
    for (const path of ['/fran%C3%A7ais-plus/jsonapi/node/page', '/a%3Fb/jsonapi-more/node/page']) {
      await fetch(path)
      expect(drupal.received.slice(before).filter((request) => request.url === path), path).toEqual([])
    }
  })
})
