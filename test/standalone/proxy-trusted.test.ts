import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup, url } from '@nuxt/test-utils/e2e'
import { backend, buildBackend } from './proxy-backends'

const build = await buildBackend()
// Drupal, which answers every request.
const runtime = await backend(() => ({ body: { backend: 'runtime' } }))
process.env.DRUXT_PROXY_BUILD_URL = build.origin

afterAll(async () => {
  await Promise.all([build.close(), runtime.close()])
})

describe('the proxy behind a front proxy the deployment trusts', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/proxy', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
    // Set after the build, as a deployment sets it.
    env: { NUXT_PUBLIC_DRUXT_BASE_URL: runtime.origin, NUXT_DRUXT_PROXY_TRUST_FORWARDED: 'true' },
  })

  it('adds the client to the inbound X-Forwarded-For chain, and passes the inbound host and protocol on', async () => {
    await fetch('/jsonapi/node/trusted', {
      headers: { 'x-forwarded-for': '203.0.113.7', 'x-forwarded-host': 'www.site.test', 'x-forwarded-proto': 'https', forwarded: 'for=203.0.113.7' },
    })
    const request = runtime.received.find((received) => received.url === '/jsonapi/node/trusted')
    expect(request).toBeDefined()
    const chain = String(request!.headers['x-forwarded-for']).split(',').map((part) => part.trim())
    expect(chain[0]).toBe('203.0.113.7')
    expect(chain).toHaveLength(2)
    expect(chain[1]).toMatch(/127\.0\.0\.1|::1/)
    expect(request!.headers['x-forwarded-host']).toBe('www.site.test')
    expect(request!.headers['x-forwarded-proto']).toBe('https')
    expect(request!.headers.forwarded).toBeUndefined()
  })

  it('sets the site\'s own view when the front proxy sends none', async () => {
    await fetch('/jsonapi/node/direct')
    const request = runtime.received.find((received) => received.url === '/jsonapi/node/direct')
    expect(request!.headers['x-forwarded-for']).toMatch(/^(?:::ffff:)?127\.0\.0\.1$|^::1$/)
    expect(request!.headers['x-forwarded-host']).toBe(new URL(url('/')).host)
    expect(request!.headers['x-forwarded-proto']).toBe('http')
  })
})
