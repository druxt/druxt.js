import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { namesBackend } from '../standalone/payload'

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

  it('reaches a backend whose DRUXT_BASE_URL is an IPv6 address', async ({ skip }) => {
    const backend = createHttpServer((_, response) => response.end('from Drupal'))
    const listens = await new Promise<boolean>((done) => backend.once('error', () => done(false)).listen(0, '::1', () => done(true)))
    skip(!listens, 'This machine has no IPv6.')
    vi.stubEnv('DRUXT_BASE_URL', `http://[::1]:${(backend.address() as AddressInfo).port}`)
    const { drupalFront } = await import('../standalone/drupal-front')
    const front = await drupalFront()
    try {
      const response = await fetch(`${front.origin}/jsonapi`)
      expect([response.status, await response.text()]).toEqual([200, 'from Drupal'])
    } finally {
      await front.close()
      await new Promise((done) => backend.close(done))
    }
  })

  it('ends an answer that Drupal stops part way, and does not leave the site waiting for the rest', async () => {
    const backend = createHttpServer((_, response) => {
      response.writeHead(200, { 'content-length': '100' })
      response.write('the first part', () => response.destroy())
    })
    await new Promise<void>((done) => backend.listen(0, '127.0.0.1', done))
    vi.stubEnv('DRUXT_BASE_URL', `http://127.0.0.1:${(backend.address() as AddressInfo).port}`)
    const { drupalFront } = await import('../standalone/drupal-front')
    const front = await drupalFront()
    const stop = new AbortController()
    try {
      const read = fetch(`${front.origin}/jsonapi`, { signal: stop.signal }).then((response) => response.text()).then(() => 'read whole', () => 'cut short')
      const waited = new Promise((done) => { setTimeout(done, 1000, 'still waiting') })
      expect(await Promise.race([read, waited])).toBe('cut short')
    } finally {
      stop.abort()
      await front.close()
      await new Promise((done) => backend.close(done))
    }
  })
})

// The standalone tests read a page with it, to find text that names the backend.
describe('namesBackend()', () => {
  it('finds the backend under each spelling of its host', () => {
    const isBackend = namesBackend(new URL('http://drupal.example.com:8888'))
    for (const host of ['drupal.example.com', 'localhost', '127.0.0.1', '[::1]']) {
      expect(isBackend(`http://${host}:8888`)).toBe(true)
      expect(isBackend(`<a href="http://${host}:8888/en">`)).toBe(true)
    }
    expect(isBackend('/en/recipes')).toBe(false)
  })

  it('passes over a port that only starts with the backend\'s', () => {
    const isBackend = namesBackend(new URL('http://127.0.0.1:8888'))
    expect(isBackend('http://127.0.0.1:88880/en')).toBe(false)
    expect(isBackend('http://127.0.0.1:88880/en http://127.0.0.1:8888/en')).toBe(true)
  })
})
