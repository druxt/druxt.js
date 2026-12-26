import { getRequestURL } from 'h3'
import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveSiteLink } from '../../packages/core/src/files'

const state = vi.hoisted(() => ({
  headers: {} as Record<string, string>,
  config: { private: undefined as unknown },
  server: true,
  // Whether the private config was read.
  readPrivate: false,
}))

vi.mock('#imports', () => ({
  useRuntimeConfig: () => ({
    get druxt() {
      state.readPrivate = true
      return state.config.private
    },
  }),
  // As Nuxt's own: the request's URL on the server, the page's in the browser.
  useRequestURL: (options: Parameters<typeof getRequestURL>[1]) => state.server
    ? getRequestURL({ path: '/en', node: { req: { headers: state.headers, connection: {} } } } as unknown as H3Event, options)
    : new URL('https://www.site.test/en'),
}))

const { siteHosts } = await import('../../packages/core/src/runtime/utils/site-hosts')

// A site behind a front proxy: the server is asked at an inner host, and the proxy names the public one.
const proxied = { 'host': 'inner.test:3000', 'x-forwarded-host': 'www.site.test' }

describe('siteHosts()', () => {
  beforeEach(() => {
    state.headers = { ...proxied }
    state.config = { private: undefined }
    state.server = true
    state.readPrivate = false
  })

  it('names the host the page was asked for at, whatever forwarded host the client sent', () => {
    expect(siteHosts(true)).toEqual(['inner.test:3000'])
  })

  // 1.x read `X-Forwarded-Host` first. Any client can send it, so the deployment says when a front proxy sets it.
  it('names the forwarded host on the server, with druxt.proxy.trustForwarded', () => {
    state.config.private = { proxy: { trustForwarded: true } }
    expect(siteHosts(true)).toEqual(['www.site.test'])
  })

  it('names the host of druxt.siteUrl first, as the router does for the canonical link', () => {
    expect(siteHosts(true, 'https://www.site.test/')).toEqual(['www.site.test', 'inner.test:3000'])
    expect(siteHosts(true, 'not a URL')).toEqual(['inner.test:3000'])
  })

  it('names the page\'s own host in the browser, and never reads the private config there', () => {
    state.server = false
    state.config.private = { proxy: { trustForwarded: true } }
    expect(siteHosts(false)).toEqual(['www.site.test'])
    expect(state.readPrivate).toBe(false)
  })

  it('tells a link to the site\'s public host as a route on both sides, behind a front proxy the deployment trusts', () => {
    state.config.private = { proxy: { trustForwarded: true } }
    const link = 'https://www.site.test/about?tab=1'
    expect(resolveSiteLink(link, { hosts: siteHosts(true) })).toEqual({ to: '/about?tab=1' })
    state.server = false
    expect(resolveSiteLink(link, { hosts: siteHosts(false) })).toEqual({ to: '/about?tab=1' })
  })
})
