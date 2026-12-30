import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { backend } from './proxy-backends'

// A refresh of this token is answered once the test says so.
const LATE = 'fake-refresh-late'
let answerLate = () => {}
const late = new Promise<void>((resolve) => { answerLate = resolve })

// A stand-in Drupal with no language module, that knows the visitor's user and refreshes a session's tokens.
const drupal = await backend(async ({ method, url, body }, origin) => {
  const path = url.split('?')[0]
  if (method === 'GET' && path === '/jsonapi') return { body: { links: { self: { href: `${origin}/jsonapi` } } } }
  if (method === 'GET' && path === '/oauth/userinfo') return { headers: { 'content-type': 'application/json' }, body: { sub: '1', name: 'Editor' } }
  if (method === 'POST' && path === '/oauth/token' && body.includes(LATE)) await late
  if (method === 'POST' && path === '/oauth/token') return { headers: { 'content-type': 'application/json' }, body: { token_type: 'Bearer', access_token: 'fake-access-2', refresh_token: 'fake-refresh-2', expires_in: 300 } }
  return undefined
})
process.env.DRUXT_SIGNED_IN_BACKEND = drupal.origin

afterAll(() => drupal.close())

/** A browser's session cookies, as the token route sets them, with its access token valid until `until`. */
const session = (until: number, refreshToken = 'fake-refresh-1') => [
  `druxt.auth.access_token=fake-access-1`,
  `druxt.auth.refresh_token=${refreshToken}`,
  `druxt.auth.client_id=druxt-signed-in-test`,
  `druxt.auth.expires_at=${until}`,
  `druxt.auth.session=${until}`,
].join('; ')

// A page rendered for a signed-in visitor is that visitor's alone, with any token cookies it sets. A cache in front of
// the site is told to keep neither.
describe('the response of a server render', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/signed-in-render', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  const render = (cookie?: string, path = '/') => fetch(path, { redirect: 'manual', headers: { accept: 'text/html', ...(cookie ? { cookie } : {}) } })
  const vary = (response: Response) => (response.headers.get('vary') || '').toLowerCase()

  it('says a signed-in visitor\'s page may be kept by no cache, and varies by Cookie', async () => {
    const response = await render(session(Date.now() + 300_000))
    expect(await response.text()).toContain('signed in')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(vary(response)).toMatch(/\bcookie\b/)
  })

  it('says the same of a render that refreshed the session and sets new token cookies', async () => {
    const response = await render(session(Date.now() - 1_000))
    expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('druxt.auth.access_token=fake-access-2'))).toBe(true)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(vary(response)).toMatch(/\bcookie\b/)
  })

  // The page is rendered by the app's bundle, and the sign-out route is in the server's.
  it('sets no token cookie once the visitor has signed out while Drupal was asked to refresh the session', async () => {
    const cookie = session(Date.now() - 1_000, LATE)
    const page = render(cookie)
    await vi.waitFor(() => expect(drupal.received.some(({ body }) => body.includes(LATE))).toBe(true))
    expect((await fetch('/api/_druxt/auth/logout', { method: 'POST', headers: { cookie } })).status).toBe(204)
    answerLate()
    const response = await page
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie()).toEqual([])
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('leaves an anonymous visitor\'s page as it was, with no Cache-Control of its own and no Vary on Cookie', async () => {
    const response = await render()
    expect(await response.text()).toContain('signed out')
    expect(response.headers.get('cache-control')).toBeNull()
    expect(vary(response)).not.toMatch(/\bcookie\b/)
  })
  it('says the same of a redirect and of an error page', async () => {
    for (const [path, status] of [['/moved', 302], ['/missing', 404]] as const) {
      const response = await render(session(Date.now() + 300_000), path)
      expect(response.status).toBe(status)
      expect(response.headers.get('cache-control')).toMatch(/^private, no-store/)
      expect(vary(response)).toMatch(/\bcookie\b/)
    }
  })

  it('takes the directives that let a cache keep the page from a route rule\'s Cache-Control, for a signed-in visitor only', async () => {
    expect((await render(session(Date.now() + 300_000), '/ruled')).headers.get('cache-control')).toBe('private, no-store, no-transform')
    expect((await render(undefined, '/ruled')).headers.get('cache-control')).toBe('public, max-age=60, no-transform')
  })
})
