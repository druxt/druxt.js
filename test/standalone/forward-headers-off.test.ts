import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup, startServer } from '@nuxt/test-utils/e2e'
import { backend } from './proxy-backends'
import type { Answer } from './proxy-backends'

// A Drupal with one language at build, that resolves `/about` in the language each request asks for, and lets a
// shared cache keep the answer.
const drupal = await backend(({ method, url, headers }, origin): Answer | undefined => {
  if (method !== 'GET') return undefined
  const path = url.split('?')[0]
  const type = 'configurable_language--configurable_language'
  if (path === '/jsonapi') return { headers: { 'content-language': 'en' }, body: { links: { self: { href: `${origin}/jsonapi` }, [type]: { href: `${origin}/jsonapi/configurable_language/configurable_language` } } } }
  if (path === '/jsonapi/configurable_language/configurable_language') return { body: { data: [{ type, id: 'en', attributes: { drupal_internal__id: 'en' } }], links: {} } }
  if (url === '/router/translate-path?path=/about') {
    const language = String(headers['accept-language'] || 'en').slice(0, 2).toLowerCase()
    return {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
      body: { resolved: `${origin}/about`, isHomePath: false, label: `About ${language}`, entity: { canonical: `${origin}/about`, type: 'node', bundle: 'page', id: '1', uuid: 'f6e3e2a1-1111-4c2b-9a7e-1d1d1d1d1d1d', langcode: language }, jsonapi: { individual: `${origin}/jsonapi/node/page/f6e3e2a1-1111-4c2b-9a7e-1d1d1d1d1d1d`, resourceName: 'node--page' } },
    }
  }
  return undefined
})
process.env.DRUXT_FORWARD_BASE_URL = drupal.origin

afterAll(() => drupal.close())

// Forwarding is off unless the site sets `druxt.forwardHeaders`. The fixture sets none.
describe('a server render with no druxt.forwardHeaders', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/forward-headers-off', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  const lookups = () => drupal.received.filter((request) => request.url === '/router/translate-path?path=/about')
  const render = (language: string) => fetch('/about', { headers: { 'accept': 'text/html', 'accept-language': language } })
  const label = (html: string) => /<p id="label">([^<]*)<\/p>/.exec(html)?.[1]

  // Node's fetch sends an `Accept-Language` of its own, `*`. The visitor's never reaches Drupal.
  it('sends Drupal none of the visitor\'s headers, keeps one cached answer, and adds no Vary', async () => {
    const response = await render('es-ES')
    const first = label(await response.text())
    expect(first).toMatch(/^About /)
    expect(response.headers.get('vary') || '').not.toMatch(/accept-language/i)
    expect(label(await (await render('fr-FR')).text())).toBe(first)
    expect(lookups()).toHaveLength(1)
    expect(lookups()[0]!.headers['accept-language']).not.toMatch(/es-ES|fr-FR/)
  })

  // Nuxt sets the build's empty list from the environment when the server starts.
  it('sends the headers NUXT_DRUXT_FORWARD_HEADERS names at runtime, keeps an answer for each value, and names them in Vary', async () => {
    drupal.received.length = 0
    await startServer({ env: { NUXT_DRUXT_FORWARD_HEADERS: 'Accept-Language, x-site-region' } })
    const spanish = await render('es-ES')
    expect(label(await spanish.text())).toBe('About es')
    expect(spanish.headers.get('vary')).toMatch(/accept-language, x-site-region/)
    expect(label(await (await render('fr-FR')).text())).toBe('About fr')
    expect(lookups().map((request) => request.headers['accept-language'])).toEqual(['es-ES', 'fr-FR'])
  })
})
