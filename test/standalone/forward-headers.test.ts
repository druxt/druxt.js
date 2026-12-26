import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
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

describe('a server render forwards the visitor\'s Accept-Language', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/forward-headers', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  const lookups = () => drupal.received.filter((request) => request.url === '/router/translate-path?path=/about')
  const render = (headers: Record<string, string>) => fetch('/about', { headers: { accept: 'text/html', ...headers } })
  const label = async (language: string) => /<p id="label">([^<]*)<\/p>/.exec(await (await render({ 'accept-language': language })).text())?.[1]

  it('sends it with the router\'s lookup, and no other header of the visitor\'s', async () => {
    const response = await render({ 'accept-language': 'es-ES,es;q=0.9', 'cookie': 'theme=dark', 'x-visitor': 'one' })
    expect(await response.text()).toContain('<p id="label">About es</p>')
    const [lookup] = lookups()
    expect(lookup!.headers['accept-language']).toBe('es-ES,es;q=0.9')
    expect(lookup!.headers).not.toHaveProperty('cookie')
    expect(lookup!.headers).not.toHaveProperty('x-visitor')
  })

  it('answers each language with its own lookup, through the server cache, and reads each once', async () => {
    expect(await label('fr')).toBe('About fr')
    expect(await label('es')).toBe('About es')
    expect(await label('fr')).toBe('About fr')
    expect(await label('ES')).toBe('About es')
    // The first test's render asked with another value, `es-ES,es;q=0.9`, which has its own answer.
    expect(lookups().map((request) => request.headers['accept-language'])).toEqual(['es-ES,es;q=0.9', 'fr', 'es'])
  })

  it('names Accept-Language in the rendered page\'s Vary', async () => {
    expect((await render({ 'accept-language': 'es' })).headers.get('vary')).toMatch(/(?:^|,\s*)accept-language(?:,|$)/i)
  })

  // The proxy passes on what the browser sends, as a server render does.
  it('passes the browser\'s Accept-Language through the proxy', async () => {
    await fetch('/jsonapi/node/page', { headers: { 'accept-language': 'fr-FR' } })
    expect(drupal.received.at(-1)).toMatchObject({ url: '/jsonapi/node/page' })
    expect(drupal.received.at(-1)!.headers['accept-language']).toBe('fr-FR')
  })
})
