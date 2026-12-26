import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DruxtClient } from '../../packages/client/src'

// The site's languages as a build wrote them, and the runtime config, which a deployment's environment can change.
const site = vi.hoisted(() => ({ languages: [] as Array<{ langcode: string, prefix: string, default?: true }>, druxt: {} as Record<string, unknown> }))
const config = () => ({ app: { baseURL: '/' }, public: { druxt: { baseUrl: 'https://drupal.test', endpoint: '/jsonapi', ...site.druxt } } })
vi.mock('#app', () => ({
  defineNuxtPlugin: (plugin: unknown) => plugin,
  useRuntimeConfig: config,
  useCookie: () => ({ value: undefined }),
  useRequestEvent: () => undefined,
  useState: () => ({ value: null }),
}))
vi.mock('#imports', () => ({ useRuntimeConfig: config }))
vi.mock('#druxt/languages', () => ({
  get languages() {
    return site.languages
  },
}))

/** The client the app's plugin provides as `$druxt`, in a browser. */
const appClient = async (): Promise<DruxtClient> => {
  const { default: plugin } = await import('../../packages/core/src/runtime/plugins/druxt')
  return (await (plugin as unknown as { setup: () => Promise<{ provide: { druxt: DruxtClient } }> }).setup()).provide.druxt
}

/** The client a server route reads Drupal with. */
const serverClient = async (): Promise<DruxtClient> => {
  const { useDruxtAnonymousClient } = await import('../../packages/core/src/runtime/server/client')
  return useDruxtAnonymousClient()
}

// 0.26.0 gave the client the site's prefixes and its default language on both sides. On a site with every language
// under a prefix, a request without a langcode then asks Drupal under the default language's prefix.
describe.each([['the app plugin\'s client', appClient], ['a server route\'s client', serverClient]])('%s', (_name, client) => {
  beforeEach(() => {
    vi.stubGlobal('window', { location: { origin: 'https://site.test', protocol: 'https:' } })
    vi.stubGlobal('location', { origin: 'https://site.test' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the default language under its prefix, on a site with every language under one', async () => {
    site.languages = [{ langcode: 'en', prefix: 'en', default: true }, { langcode: 'es', prefix: 'es' }]
    site.druxt = { prefixes: {}, defaultLangcode: '' }
    const druxt = await client()
    expect(druxt.options.prefixes).toEqual({ en: 'en', es: 'es' })
    expect(druxt.options.defaultLangcode).toBe('en')
    expect(druxt.urlPrefix()).toBe('en')
    expect(druxt.urlPrefix('es')).toBe('es')
  })

  it('takes the site\'s defaultLangcode and prefixes options over what the build read', async () => {
    site.languages = [{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }]
    site.druxt = { prefixes: { es: 'spanish' }, defaultLangcode: 'es' }
    const druxt = await client()
    expect(druxt.options.prefixes).toEqual({ en: '', es: 'spanish' })
    expect(druxt.urlPrefix()).toBe('spanish')
    expect(druxt.urlPrefix('en')).toBe('')
  })

  it('has no map and no default language on a site with no languages', async () => {
    site.languages = []
    site.druxt = { prefixes: {}, defaultLangcode: '' }
    const druxt = await client()
    expect(druxt.options.prefixes).toBeUndefined()
    expect(druxt.options.defaultLangcode).toBeUndefined()
    expect(druxt.urlPrefix()).toBe('')
    expect(druxt.urlPrefix('es')).toBe('es')
  })
})
