import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DruxtClient, memoryStorage } from '../../packages/client/src'

const runtime = vi.hoisted(() => ({ config: {} as Record<string, unknown> }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => runtime.config }))
vi.mock('#druxt/proxy-routes', () => ({ default: ['/jsonapi/**'] }))
afterEach(() => { vi.unstubAllGlobals() })

// Drupal asks a write that brings its session cookie for a CSRF token, and answers 403 without one. The client sends none.
describe('a save with auth.exposeToken and auth.passwordSession', () => {
  it('reaches Drupal with the token alone', async () => {
    const auth = { clientId: 'site', exposeToken: true, passwordSession: true, session: false }
    runtime.config = { app: { baseURL: '/' }, public: { druxt: { baseUrl: 'http://drupal.test', endpoint: '/jsonapi', proxy: { api: true }, auth } }, druxt: {} }
    const atDrupal: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      atDrupal.push(new Headers(init.headers))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const proxy = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
    const site = toWebHandler(createApp().use(createRouter().use('/jsonapi/**', proxy)))
    // The browser adds its cookies to a request for the site's own origin.
    const browserFetch = (url: string, init?: RequestInit) => site(new Request(new URL(url, 'http://site.test'), {
      ...init,
      headers: { ...init?.headers as Record<string, string>, cookie: 'druxt.auth.access_token=access-one; SESSabc=session-one' },
    }))
    const storage = memoryStorage()
    const client = new DruxtClient('http://drupal.test', { fetch: browserFetch, proxy: { api: true }, auth: { clientId: 'site', storage } })
    client.auth!.setTokens({ access_token: 'access-one', token_type: 'Bearer', expires_in: 300 })
    await client.request('/jsonapi/node/page/1', { method: 'PATCH', body: { data: { type: 'node--page', id: '1' } } })
    const sent = atDrupal.at(-1)!
    expect(['authorization', 'cookie', 'x-csrf-token'].map((name) => sent.get(name))).toEqual(['Bearer access-one', null, null])
  })
})
