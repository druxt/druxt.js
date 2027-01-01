import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DruxtClient, failureSummary } from '../../packages/client/src'
import { getLanguages, readBuildDecoupledSettings } from '../../packages/core/src/module'
import type { DruxtOptions } from '../../packages/core/src/module'
import { shownFetch } from '../../packages/core/src/runtime/server/utils/shownFetch'
import { copyFiles, readPrerenderPages } from '../../packages/core/src/utils/static'
import { json } from './fake-drupal'

// The build's warnings, as core logs them.
const warn = vi.hoisted(() => vi.fn())
vi.mock('@nuxt/kit', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useLogger: () => ({ warn, info: vi.fn(), error: vi.fn(), success: vi.fn() }),
}))

// Node's own fetch refuses a URL that holds a user name and password, and its error names the whole URL.
const BASE = 'http://name:secret@host'
// The password's slash ends the host, so this one doesn't parse.
const BROKEN = 'http://name:sec/ret@host'

/** Everything a log prints of a value: an error's message, stack, cause and other properties. */
const printed = (...values: unknown[]): string => values.map((value) => typeof value === 'string' ? value : inspect(value, { depth: 10, showHidden: true })).join('\n')
const rejection = (promise: Promise<unknown>): Promise<Error> => promise.then(
  () => { throw new Error('Expected a rejection.') },
  (error: unknown) => error as Error,
)
const expectHidden = (text: string) => {
  for (const part of ['name:sec', 'secret', 'sec/ret']) expect(text).not.toContain(part)
}

afterEach(() => {
  warn.mockClear()
  vi.unstubAllGlobals()
})

describe('the client, with a user name and password in its base URL', () => {
  it.each([BASE, BROKEN])('leaves them out of a failed read\'s error, for %s', async (baseUrl) => {
    const client = new DruxtClient(baseUrl)
    const error = await rejection(client.get('/jsonapi/node/page'))
    expectHidden(printed(error.message, error.stack))
    expect(error.message).toContain(baseUrl === BASE ? 'URL: http://host/jsonapi/node/page' : 'URL: not a web address')
    expectHidden(printed(await rejection(client.request('/jsonapi'))))
  })

  it('still requests the URL as it was given', async () => {
    const fetch = vi.fn(async () => json({ errors: [] }, 403))
    const log = { info: vi.fn(), warn: vi.fn() }
    const error = await rejection(new DruxtClient(BASE, { fetch, debug: true, logger: log }).get('/jsonapi'))
    expect(fetch).toHaveBeenCalledWith(`${BASE}/jsonapi`, expect.anything())
    expect(error.message).toBe('403: Forbidden\n\nURL: http://host/jsonapi')
    expect(log.info).toHaveBeenCalledWith('http://host/jsonapi')
    expect(failureSummary(error)).toBe('403: Forbidden (http://host/jsonapi)')
  })

  it.each([
    ['a redirect', () => new Response(null, { status: 302, headers: { location: '/login' } })],
    ['no access token', () => json({})],
  ])('leaves them out of what a sign-in logs for %s', async (_, answer) => {
    const log = { info: vi.fn(), warn: vi.fn() }
    const client = new DruxtClient(BASE, { fetch: async () => answer(), logger: log, auth: { clientId: 'build', clientSecret: 'key' } })
    const error = await rejection(client.auth!.loginWithClientCredentials())
    expect(error.message).toContain('http://host/oauth/token answered with')
    expectHidden(printed(error.message, error.stack, log.warn.mock.calls))
  })

  it('names a URL with no scheme as it was written', async () => {
    const error = await rejection(new DruxtClient('drupal.test:8080', { fetch: async () => json({}, 404) }).get('/jsonapi'))
    expect(error.message).toContain('URL: drupal.test:8080/jsonapi')
  })
})

describe('the build, with a user name and password in druxt.baseUrl', () => {
  const options = { baseUrl: BASE, endpoint: '/jsonapi' } as DruxtOptions

  it('leaves them out of a failed read of the languages, the settings and the pages', async () => {
    expectHidden(printed(await rejection(getLanguages(options))))
    expectHidden(printed(await readBuildDecoupledSettings(options)))
    expectHidden(printed(await rejection(readPrerenderPages(new DruxtClient(BASE), []))))
  })

  it('leaves them out of the warnings about the languages', async () => {
    const type = 'configurable_language--configurable_language'
    const languages = { data: ['en', 'es'].map((id) => ({ type, id, attributes: { drupal_internal__id: id } })) }
    vi.stubGlobal('fetch', async (input: string) => {
      const { pathname } = new URL(input)
      if (pathname === '/jsonapi') return json({ links: { self: { href: 'http://host/jsonapi' }, [type]: { href: 'http://host/jsonapi/configurable_language/configurable_language' } } })
      return pathname.endsWith('/configurable_language') ? json(languages) : json({}, 404)
    })
    await getLanguages({ ...options, endpoint: 'jsonapi/' })
    expect(printed(warn.mock.calls)).toContain('on Drupal at http://host could not be read')
    expectHidden(printed(warn.mock.calls))
  })

  it('leaves them out of the warning about a file it did not copy', async () => {
    const publicDir = await mkdtemp(join(tmpdir(), 'druxt-shown-'))
    const warnings: string[] = []
    await copyFiles([{ file: '/logo.png', request: '/logo.png' }], { origin: BASE, publicDir, warn: (message) => warnings.push(message) })
    await rm(publicDir, { recursive: true })
    expect(warnings[0]).toContain('at http://host/logo.png')
    expectHidden(printed(warnings))
  })
})

// The token route, the session's login and the proxies send their requests with it. A failure is the server's to log.
describe('shownFetch()', () => {
  it.each([BASE, BROKEN])('leaves the user name and password of %s out of what fetch throws', async (baseUrl) => {
    const error = await rejection(shownFetch(`${baseUrl}/oauth/token`))
    expect(error).toBeInstanceOf(TypeError)
    expectHidden(printed(error))
  })

  it('requests the URL it was given, and hands on any other failure as it is', async () => {
    const failure = new Error('fetch failed')
    const fetch = vi.fn(async () => { throw failure })
    vi.stubGlobal('fetch', fetch)
    expect(await rejection(shownFetch(`${BASE}/oauth/token`, { method: 'POST' }))).toBe(failure)
    expect(failure.message).toBe('fetch failed')
    expect(fetch).toHaveBeenCalledWith(`${BASE}/oauth/token`, { method: 'POST' })
  })
})
