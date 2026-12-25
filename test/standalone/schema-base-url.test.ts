import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'

const ID = 'node--recipe--default--view'
// The backend the build read, and the same backend under another name, as a container names its Drupal: the schemas
// the build bundled were read from a URL the server no longer has.
//
// A backend on this machine answers to both loopback names. For any other, `DRUXT_BASE_URL_ALIAS` gives its second URL.
const built = process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888'
const alias = (): string => {
  if (process.env.DRUXT_BASE_URL_ALIAS) return process.env.DRUXT_BASE_URL_ALIAS
  const url = new URL(built)
  const other = ({ 'localhost': '127.0.0.1', '127.0.0.1': 'localhost' } as Record<string, string>)[url.hostname]
  if (!other) throw new Error(`Set DRUXT_BASE_URL_ALIAS to a second URL of the backend at ${built}, so the server can start with another base URL than the build.`)
  url.hostname = other
  // The whole URL, so a backend in a subdirectory keeps its path.
  return url.href.replace(/\/+$/, '')
}

describe('the schema server started with another base URL than the build', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/schema', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
    // Set after the build, as a deployment sets it.
    env: { NUXT_PUBLIC_DRUXT_BASE_URL: alias() },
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
