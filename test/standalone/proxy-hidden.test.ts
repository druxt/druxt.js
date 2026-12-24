import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'

const HOST = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').host

describe('a server site that proxies the API and the files, with no sign-in', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/proxy-hidden', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  it('renders Drupal\'s content, and writes Drupal\'s address into no part of the page', async () => {
    const html = await (await fetch('/en/recipes/borscht-with-pork-ribs', { headers: { accept: 'text/html' } })).text()
    expect(html).toContain('Borscht with pork ribs</title>')
    expect(html).toMatch(/baseUrlHidden:true/)
    expect(html).not.toContain(HOST)
  })

  it('answers the browser\'s JSON:API requests on the site\'s own origin', async () => {
    const response = await fetch('/jsonapi/node/recipe?page[limit]=1')
    expect(response.status).toBe(200)
  })
})
