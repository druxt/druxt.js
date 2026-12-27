import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

// The standalone tests' front is a helper of theirs. It takes `DRUXT_BASE_URL` as the module loads.
describe('drupalFront()', () => {
  it.each([['https', 0x16], ['http', 'G'.charCodeAt(0)]])('speaks %s to a backend whose DRUXT_BASE_URL is that', async (protocol, expected) => {
    // A bare TCP server: a TLS client's first byte is 0x16, and a plain HTTP client's is the method's first letter.
    const first: number[] = []
    const backend = createServer((socket) => socket.once('data', (data) => { first.push(data[0]!); socket.destroy() }))
    await new Promise<void>((done) => backend.listen(0, '127.0.0.1', done))
    vi.stubEnv('DRUXT_BASE_URL', `${protocol}://127.0.0.1:${(backend.address() as AddressInfo).port}`)
    const { drupalFront } = await import('../standalone/drupal-front')
    const front = await drupalFront()
    try {
      // The backend hangs up, so the front answers that it could not be reached.
      expect((await fetch(`${front.origin}/jsonapi`)).status).toBe(502)
      expect(first).toEqual([expected])
    } finally {
      await front.close()
      await new Promise((done) => backend.close(done))
    }
  })
})
