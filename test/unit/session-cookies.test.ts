import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import type { DruxtClient } from '@druxt/client'
import { decodeCookie, decodeStoredCookie, readDocumentCookie, sessionMarkerStorage } from '../../packages/core/src/runtime/utils/session'

// The app plugin's cookie storage, on the server, reads the request's cookie header with these.
describe('decodeCookie() and decodeStoredCookie()', () => {
  it.each(['%', '%E0%A4%A', '%ED%A0%80'])('take %s for no value', (value) => {
    expect(decodeCookie(value)).toBeUndefined()
    expect(decodeStoredCookie(value)).toBeUndefined()
  })

  it('decode a value as Nuxt\'s useCookie does', () => {
    expect(decodeCookie('a%20b%25')).toBe('a b%')
    expect(decodeStoredCookie('header.payload.signature')).toBe('header.payload.signature')
    expect(decodeStoredCookie('1700000000000')).toBe(1700000000000)
    expect(decodeStoredCookie('%221700000000000%22')).toBe('1700000000000')
    expect(decodeStoredCookie('12345678901234567890')).toBe('12345678901234567890')
    expect(decodeStoredCookie('undefined')).toBeUndefined()
    expect(decodeStoredCookie('')).toBe('')
  })
})

// The browser reads the session's marker from document.cookie on every navigation: a corrupted one is signed out.
describe('readDocumentCookie()', () => {
  it('reads and decodes a cookie by name, and nothing for one not set', () => {
    expect(readDocumentCookie('a=1; druxt.auth.session=1700000000000', 'druxt.auth.session')).toBe('1700000000000')
    expect(readDocumentCookie('a=b%20c', 'a')).toBe('b c')
    expect(readDocumentCookie('a=1', 'druxt.auth.session')).toBeUndefined()
  })

  it.each(['%', '%E0%A4%A', '%ED%A0%80'])('reads a marker of %s, which does not decode, as none', (value) => {
    expect(readDocumentCookie(`a=1; druxt.auth.session=${value}`, 'druxt.auth.session')).toBeUndefined()
  })

  it('reads a cookie by its whole name, never one that only starts with it', () => {
    expect(readDocumentCookie('druxt.auth.sessionX=other; druxt.auth.session=1700000000000', 'druxt.auth.session')).toBe('1700000000000')
    expect(readDocumentCookie('druxt.auth.sessionX=other', 'druxt.auth.session')).toBeUndefined()
  })
})

// With the session on the server, the browser reads the marker alone. Only the server's answers change it.
describe('sessionMarkerStorage()', () => {
  it('reads the marker and nothing else, and writes nothing', () => {
    const page = { cookie: 'druxt.auth.session=1700000000000; druxt.auth.access_token=secret' }
    const storage = sessionMarkerStorage(() => page.cookie, ref())
    expect(storage.get('druxt.auth.session')).toBe('1700000000000')
    expect(storage.get('druxt.auth.access_token')).toBeUndefined()
    storage.set('druxt.auth.session', 'x')
    storage.remove('druxt.auth.session')
    expect(page.cookie).toBe('druxt.auth.session=1700000000000; druxt.auth.access_token=secret')
  })

  // A server render that refreshes the session writes the marker through Nuxt's useCookie, which puts a string of
  // digits in quotes. Read with its quotes, the expiry is no number, and the session would never read as expired.
  it('reads a marker the server render wrote in quotes as its digits, and any other marker as it is', () => {
    const page = { cookie: 'druxt.auth.session=%221700000000000%22' }
    const storage = sessionMarkerStorage(() => page.cookie, ref())
    expect(storage.get('druxt.auth.session')).toBe('1700000000000')
    expect(Number(storage.get('druxt.auth.session'))).toBe(1700000000000)
    page.cookie = 'druxt.auth.session=on'
    expect(storage.get('druxt.auth.session')).toBe('on')
    page.cookie = 'druxt.auth.session=%22on%22'
    expect(storage.get('druxt.auth.session')).toBe('"on"')
    page.cookie = 'other=1'
    expect(storage.get('druxt.auth.session')).toBeUndefined()
  })

  it('lets a computed follow the marker once the storage has seen it change', () => {
    const page = { cookie: 'druxt.auth.session=1700000000000' }
    const storage = sessionMarkerStorage(() => page.cookie, ref())
    const signedIn = computed(() => !!storage.get('druxt.auth.session'))
    expect(signedIn.value).toBe(true)
    // The server's answer cleared the cookie. A direct read is right at once.
    page.cookie = ''
    expect(storage.get('druxt.auth.session')).toBeUndefined()
    storage.sync()
    expect(signedIn.value).toBe(false)
    page.cookie = 'druxt.auth.session=on'
    storage.sync()
    expect(signedIn.value).toBe(true)
  })
})

// The app plugin, in a browser, with the session on the server.
const app = vi.hoisted(() => ({ config: {} as Record<string, unknown> }))
vi.mock('#app', () => ({
  defineNuxtPlugin: (plugin: unknown) => plugin,
  useRuntimeConfig: () => app.config,
  useCookie: () => ({ value: undefined }),
  useRequestEvent: () => undefined,
  useState: () => ({ value: null }),
}))
vi.mock('#druxt/languages', () => ({ languages: [] }))

describe('the app plugin\'s client, with the session on the server', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lets a computed follow a session the site\'s token route ended', async () => {
    const page = { cookie: 'druxt.auth.session=1700000000000' }
    vi.stubGlobal('document', page)
    vi.stubGlobal('window', { location: { origin: 'https://site.test', protocol: 'https:' } })
    vi.stubGlobal('location', { origin: 'https://site.test' })
    // The refresh is refused, and the answer clears the marker, as the token route does.
    vi.stubGlobal('fetch', vi.fn(async () => {
      page.cookie = ''
      return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400, headers: { 'content-type': 'application/json' } })
    }))
    app.config = { app: { baseURL: '/' }, public: { druxt: { baseUrl: 'https://drupal.test', endpoint: '/jsonapi', proxy: { api: true }, auth: { clientId: 'site', session: true } } } }
    const { default: plugin } = await import('../../packages/core/src/runtime/plugins/druxt')
    const { provide: { druxt } } = await (plugin as unknown as { setup: () => Promise<{ provide: { druxt: DruxtClient } }> }).setup()
    const signedIn = computed(() => !!druxt.auth!.loggedIn)
    expect(signedIn.value).toBe(true)
    await expect(druxt.auth!.refresh()).rejects.toBeTruthy()
    expect(druxt.auth!.loggedIn).toBe(false)
    expect(signedIn.value).toBe(false)
  })
})
