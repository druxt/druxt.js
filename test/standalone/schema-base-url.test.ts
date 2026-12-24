import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'

const ID = 'node--recipe--default--view'
// The backend the build read, and the same backend under another name, as a container names its Drupal: the schemas
// the build bundled were read from a URL the server no longer has.
const built = new URL(process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888')
const runtime = new URL(built.href)
runtime.hostname = built.hostname === 'localhost' ? '127.0.0.1' : 'localhost'

describe('the schema server started with another base URL than the build', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/schema', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
    // Set after the build, as a deployment sets it.
    env: { NUXT_PUBLIC_DRUXT_BASE_URL: runtime.origin },
  })

  it('regenerates the schemas at start, with no cache clear, and serves them', async () => {
    const res = await fetch(`/api/_druxt/schema/${ID}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const schema = await res.json() as { fields: Array<{ id: string }> }
    expect(schema.fields.some((field) => field.id === 'field_ingredients')).toBe(true)
    // The page tells the browser this build has been cleared, so it asks the route from now on.
    const html = await $fetch<string>('/')
    expect(html).toContain('field_ingredients:')
    expect(html).toMatch(/druxt:schema:epoch/)
  })
})
