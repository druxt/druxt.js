import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { moveLegacyAxios } from '../../packages/compat/src/utils/axios'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const loaded: Nuxt[] = []

afterAll(async () => {
  for (const nuxt of loaded) await nuxt.close()
})

describe('a 1.x site\'s druxt.axios, in compat', () => {
  it('moves axios.headers to headers, where the site\'s own headers win, and drops every other key', () => {
    const druxt: Record<string, unknown> = { baseUrl: 'https://drupal.test', headers: { 'X-Two': 'site' }, axios: { headers: { 'X-One': 'axios', 'X-Two': 'axios' }, timeout: 5000, proxy: false } }
    const warnings = moveLegacyAxios(druxt)
    expect(druxt).toEqual({ baseUrl: 'https://drupal.test', headers: { 'X-One': 'axios', 'X-Two': 'site' } })
    expect(warnings).toEqual([
      'druxt.axios.headers is 1.x, and deprecated: compat sends its headers as druxt.headers, where a header druxt.headers names already wins. On 2.x, move them to druxt.headers.',
      'druxt.axios.timeout is 1.x, and ignored, as 2.x sends requests with the Fetch API and has no Axios instance. On 2.x, remove it.',
      'druxt.axios.proxy is 1.x, and ignored, as 2.x sends requests with the Fetch API and has no Axios instance. On 2.x, remove it.',
    ])
    // No header's value reaches a warning: a header can carry a key.
    expect(warnings.join()).not.toContain('axios\'')
    expect(moveLegacyAxios(druxt)).toEqual([])
  })

  it('drops a 1.x header that the site names in another case', () => {
    const druxt: Record<string, unknown> = { headers: { 'X-Mode': 'site' }, axios: { headers: { 'X-Mode': 'old', 'x-mode': 'legacy', 'X-One': 'axios' } } }
    moveLegacyAxios(druxt)
    expect(druxt.headers).toEqual({ 'X-One': 'axios', 'X-Mode': 'site' })
  })

  it('warns that an axios that is no object is ignored, and leaves options without one alone', () => {
    const druxt: Record<string, unknown> = { axios: true }
    expect(moveLegacyAxios(druxt)).toEqual(['druxt.axios is 1.x, and ignored, as 2.x has no Axios instance. On 2.x, remove it, and set request headers in druxt.headers.'])
    expect(druxt).toEqual({})
    expect(moveLegacyAxios({ headers: { 'X-One': 'site' } })).toEqual([])
    expect(moveLegacyAxios(undefined)).toEqual([])
  })

  for (const modules of [['@druxt/core', '@druxt/compat'], ['@druxt/compat', '@druxt/core'], ['@druxt/compat']]) {
    it(`gives core the headers and warns once at build, with ${modules.join(', ')}`, async () => {
      const written: string[] = []
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
      try {
        const nuxt = await loadNuxt({
          cwd: join(root, 'test/unit/fixtures/compat-axios'),
          ready: true,
          overrides: { _prepare: true, modules, druxt: { baseUrl: 'https://drupal.test', headers: { 'X-Two': 'site' }, axios: { headers: { 'X-One': 'axios', 'X-Two': 'axios' }, timeout: 5000 } } } as Record<string, unknown>,
        })
        loaded.push(nuxt)
        const publicDruxt = nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
        expect(publicDruxt.headers).toEqual({ 'X-One': 'axios', 'X-Two': 'site' })
        expect(publicDruxt).not.toHaveProperty('axios')
        expect((nuxt.options as unknown as { druxt: Record<string, unknown> }).druxt).not.toHaveProperty('axios')
        const out = written.join('')
        expect(out.match(/druxt\.axios\.headers is 1\.x, and deprecated/g)).toHaveLength(1)
        expect(out.match(/druxt\.axios\.timeout is 1\.x, and ignored/g)).toHaveLength(1)
        expect(out).toContain('[druxt/compat]')
      } finally {
        stderr.mockRestore()
        stdout.mockRestore()
      }
    }, 120_000)

    it(`still moves the headers, and warns nothing at build, with compat: { warn: false } and ${modules.join(', ')}`, async () => {
      const written: string[] = []
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { written.push(String(chunk)); return true })
      try {
        const nuxt = await loadNuxt({
          cwd: join(root, 'test/unit/fixtures/compat-axios'),
          ready: true,
          overrides: { _prepare: true, modules, compat: { warn: false }, druxt: { baseUrl: 'https://drupal.test', headers: { 'X-Two': 'site' }, axios: { headers: { 'X-One': 'axios', 'X-Two': 'axios' }, timeout: 5000 } } } as Record<string, unknown>,
        })
        loaded.push(nuxt)
        const publicDruxt = nuxt.options.runtimeConfig.public.druxt as Record<string, unknown>
        expect(publicDruxt.headers).toEqual({ 'X-One': 'axios', 'X-Two': 'site' })
        expect(publicDruxt).not.toHaveProperty('axios')
        expect((nuxt.options as unknown as { druxt: Record<string, unknown> }).druxt).not.toHaveProperty('axios')
        expect(written.join('')).not.toMatch(/druxt\.axios/)
      } finally {
        stderr.mockRestore()
        stdout.mockRestore()
      }
    }, 120_000)
  }
})
