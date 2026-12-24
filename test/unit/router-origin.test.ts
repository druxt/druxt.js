import { getRequestURL } from 'h3'
import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  headers: {} as Record<string, string>,
  config: {} as Record<string, unknown>,
  server: true,
  // Whether the private config was read.
  readPrivate: false,
}))

vi.mock('#imports', () => ({
  useRuntimeConfig: () => ({
    public: {},
    get druxt() {
      state.readPrivate = true
      return state.config.druxt
    },
  }),
  // As Nuxt's own: the request's URL on the server, the page's in the browser.
  useRequestURL: (options: Parameters<typeof getRequestURL>[1]) => state.server
    ? getRequestURL({ path: '/en', node: { req: { headers: state.headers, connection: {} } } } as unknown as H3Event, options)
    : new URL('https://browser.test/en'),
}))

const { requestOrigin } = await import('../../packages/router/src/runtime/utils/origin')

const spoofed = { 'host': 'site.test', 'x-forwarded-host': 'evil.test', 'x-forwarded-proto': 'https' }

describe('requestOrigin()', () => {
  beforeEach(() => {
    state.headers = { ...spoofed }
    state.config = {}
    state.server = true
    state.readPrivate = false
  })

  it('names the request\'s own host and protocol, whatever forwarded host and protocol the client sent', () => {
    expect(requestOrigin(true)).toBe('http://site.test')
    state.config = { druxt: { proxy: { trustForwarded: false } } }
    expect(requestOrigin(true)).toBe('http://site.test')
  })

  it('takes the forwarded host and protocol with proxy.trustForwarded, for a front proxy that sets them', () => {
    state.config = { druxt: { proxy: { trustForwarded: true } } }
    state.headers = { 'host': 'internal:3000', 'x-forwarded-host': 'www.site.test', 'x-forwarded-proto': 'https' }
    expect(requestOrigin(true)).toBe('https://www.site.test')
  })

  it('reads no private config in the browser, and names the page\'s origin', () => {
    state.server = false
    state.config = { druxt: { proxy: { trustForwarded: true } } }
    expect(requestOrigin(false)).toBe('https://browser.test')
    expect(state.readPrivate).toBe(false)
  })
})
