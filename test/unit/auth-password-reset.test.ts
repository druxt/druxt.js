import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_COOKIE, drupal, json, requested, userSessions } from './fake-drupal'
import type { Call } from './fake-drupal'

const state = vi.hoisted(() => ({ config: {} as Record<string, unknown>, logged: [] as string[] }))

vi.mock('#imports', () => ({ useRuntimeConfig: () => state.config }))
vi.mock('consola', () => {
  const log = (...parts: unknown[]) => { state.logged.push(parts.map(String).join(' ')) }
  const logger = { error: log, warn: log, info: log, log }
  return { consola: { withTag: () => logger } }
})

const SITE = 'http://site.test'
const accounts = { editor: { pass: 'sesame', mail: 'editor@example.com' } }

const config = (auth: Record<string, unknown> = {}, { siteUrl, trustForwarded = false }: { siteUrl?: string, trustForwarded?: boolean } = {}) => ({
  app: { baseURL: '/' },
  public: { druxt: { baseUrl: 'https://drupal.test', ...(siteUrl === undefined ? {} : { siteUrl }), auth: { clientId: 'site', passwordReset: true, ...auth } } },
  druxt: { proxy: { trustForwarded, sessionCookie: '' } },
})

/** A Drupal with the editor's account. */
const backend = (routes: Record<string, (call: Call) => Response | Promise<Response>> = {}) => {
  const sessions = userSessions(accounts)
  const fake = drupal({ ...sessions.routes, ...routes }, { follows: true })
  vi.stubGlobal('fetch', fake.fetch)
  return { ...sessions, calls: fake.calls }
}

/** Asks the site's password reset route, as a page of the site does. */
const ask = async (body: Record<string, unknown>, headers: Record<string, string> = {}) => {
  const route = (await import('../../packages/core/src/runtime/server/routes/password')).default as EventHandler
  const handle = toWebHandler(createApp({ onError: () => {} }).use(createRouter().post('/api/_druxt/auth/password', route)))
  return handle(new Request(`${SITE}/api/_druxt/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'host': 'site.test', 'origin': SITE, ...headers },
    body: JSON.stringify(body),
  }), { clientAddress: '203.0.113.9' })
}

beforeEach(() => {
  vi.resetModules()
  state.config = config()
  state.logged = []
})
afterEach(() => vi.unstubAllGlobals())

describe('POST /api/_druxt/auth/password', () => {
  it.each([
    [{ mail: 'editor@example.com' }],
    [{ name: 'editor' }],
  ])('asks Drupal to mail a reset link for %j, and answers 204 with nothing', async (account) => {
    const { calls, resets } = backend()
    const response = await ask(account)
    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(requested(calls)).toEqual(['POST /user/password?_format=json'])
    expect(JSON.parse(String(calls[0]!.body))).toEqual(account)
    expect(resets).toEqual(['editor'])
  })

  // Drupal's own answer says whether the account exists, and whether it has been asked too often.
  it.each([
    ['an account Drupal does not have', undefined],
    ['a flooded address', () => json({ message: 'Too many password recovery requests from your IP address.' }, 429)],
    ['an error of Drupal\'s', () => json({ message: 'The website encountered an unexpected error.' }, 500)],
    ['a redirect', () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.test/user/password' } })],
    ['a redirect that keeps the method', () => new Response(null, { status: 307, headers: { Location: 'https://elsewhere.test/user/password' } })],
  ])('answers 204 with nothing for %s, as for an account that was mailed', async (_name, answer) => {
    const { calls } = backend(answer ? { 'POST /user/password': answer } : {})
    const response = await ask({ name: 'stranger' })
    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    // A redirect is never followed: it would send the account's name on to its target.
    expect(calls).toHaveLength(1)
  })

  it('forwards the visitor\'s address for Drupal\'s flood control, under Drupal\'s own host, and none of the browser\'s cookies', async () => {
    const { calls } = backend()
    await ask({ name: 'editor' }, { cookie: `${SESSION_COOKIE}=session-theirs; druxt.auth.session=on; theme=dark` })
    const { headers } = calls[0]!
    expect(headers).toMatchObject({ 'x-forwarded-for': '203.0.113.9' })
    const names = Object.keys(headers).map((name) => name.toLowerCase())
    expect(names.filter((name) => ['host', 'cookie', 'authorization'].includes(name))).toEqual([])
  })

  // Drupal writes the mailed link for the address it is told it was asked at. So that address is the deployment's to
  // name, and never the request's.
  describe('names the site to Drupal, which writes the link for it', () => {
    /** The forwarding headers Drupal is sent. */
    const forwarded = async (headers: Record<string, string> = {}) => {
      const { calls } = backend()
      expect((await ask({ name: 'editor' }, headers)).status).toBe(204)
      return Object.fromEntries(Object.entries(calls[0]!.headers).filter(([name]) => /^(?:x-|forwarded$)/i.test(name)))
    }
    // What a front proxy sends, or a request that says it came through one.
    const front = { 'x-forwarded-for': '198.51.100.4', 'x-real-ip': '198.51.100.4', 'x-forwarded-host': 'elsewhere.test', 'x-forwarded-proto': 'https', 'x-forwarded-port': '8443', 'x-forwarded-prefix': '/elsewhere', 'forwarded': 'host=elsewhere.test' }

    it('by the host and scheme of druxt.siteUrl, whatever host the request names', async () => {
      state.config = config({}, { siteUrl: 'https://www.site.test:8443' })
      const named = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'www.site.test:8443', 'x-forwarded-proto': 'https' }
      expect(await forwarded()).toEqual(named)
      expect(await forwarded({ host: 'elsewhere.test', origin: 'http://elsewhere.test' })).toEqual(named)
      expect(await forwarded(front)).toEqual(named)
    })

    it.each([['no druxt.siteUrl', undefined], ['an empty one', ''], ['one that is no URL', 'www.site.test']])('by nothing with %s, so the link has Drupal\'s own address', async (_name, siteUrl) => {
      state.config = config({}, { siteUrl })
      expect(await forwarded()).toEqual({ 'x-forwarded-for': '203.0.113.9' })
      expect(await forwarded({ host: 'elsewhere.test', origin: 'http://elsewhere.test' })).toEqual({ 'x-forwarded-for': '203.0.113.9' })
    })

    it('by druxt.siteUrl alone behind a front proxy the site trusts too, with the visitor\'s address as that proxy gives it', async () => {
      const visitor = { 'x-forwarded-for': '198.51.100.4, 203.0.113.9', 'x-real-ip': '198.51.100.4' }
      const page = { ...front, origin: 'https://elsewhere.test' }
      state.config = config({}, { trustForwarded: true })
      expect(await forwarded(page)).toEqual(visitor)
      state.config = config({}, { trustForwarded: true, siteUrl: 'https://www.site.test' })
      expect(await forwarded(page)).toEqual({ ...visitor, 'x-forwarded-host': 'www.site.test', 'x-forwarded-proto': 'https' })
    })
  })

  it('takes a request from the site\'s own pages only, and asks Drupal nothing for another site\'s', async () => {
    const { calls } = backend()
    expect((await ask({ name: 'editor' }, { origin: 'https://elsewhere.test' })).status).toBe(403)
    expect(calls).toEqual([])
  })

  it.each([{}, { mail: '' }, { name: 7 }, { pass: 'sesame' }])('answers 400 for %j, which names no account, and asks Drupal nothing', async (body) => {
    const { calls } = backend()
    expect((await ask(body)).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('sends Drupal the one field it looks an account up by, and nothing else of the request', async () => {
    const { calls } = backend()
    await ask({ mail: 'editor@example.com', name: 'editor', pass: 'sesame', langcode: 'en' })
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ mail: 'editor@example.com' })
  })

  it('answers 502 when Drupal gives no answer, which says nothing of the account', async () => {
    backend({ 'POST /user/password': () => { throw new TypeError('fetch failed') } })
    const response = await ask({ name: 'editor' })
    expect(response.status).toBe(502)
    expect(await response.text()).not.toContain('editor')
  })

  it('asks Drupal at the path auth.passwordReset names, and answers 404 once the reset is turned off', async () => {
    state.config = config({ passwordReset: '/en/user/password?_format=json' })
    const sessions = userSessions(accounts)
    const { calls } = backend({ 'POST /en/user/password': sessions.routes['POST /user/password'] as (call: Call) => Response })
    expect((await ask({ name: 'editor' })).status).toBe(204)
    expect(requested(calls)).toEqual(['POST /en/user/password?_format=json'])

    state.config = config({ passwordReset: false })
    calls.length = 0
    expect((await ask({ name: 'editor' })).status).toBe(404)
    expect(calls).toEqual([])
  })

  it('names auth.passwordReset when it is no path on Drupal, and sends the account to no other host', async () => {
    state.config = config({ passwordReset: 'https://elsewhere.test/user/password' })
    const { calls } = backend()
    const response = await ask({ name: 'editor' })
    expect(response.status).toBe(500)
    expect((await response.json() as { statusMessage: string }).statusMessage).toBe('druxt.auth.passwordReset is not a path on Drupal.')
    expect(calls).toEqual([])
  })

  it('logs a path that is not Drupal\'s password route, and never the account', async () => {
    backend({ 'POST /user/password': () => json({ message: 'No route found for "POST /user/password"' }, 404) })
    expect((await ask({ mail: 'editor@example.com' })).status).toBe(204)
    expect(state.logged).toHaveLength(1)
    expect(state.logged[0]).toContain('druxt.auth.passwordReset')
    expect(state.logged.some((line) => line.includes('editor'))).toBe(false)

    // An account Drupal does not have, or one mailed, is logged by neither.
    state.logged = []
    backend()
    await ask({ name: 'stranger' })
    await ask({ name: 'editor' })
    expect(state.logged).toEqual([])
  })
})
