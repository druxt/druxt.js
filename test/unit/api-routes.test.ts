import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as client from '@druxt/client'
import { DRUXT_API_BASE, isMapKey, normalEndpoint, ownValue, trimEndSlashes, trimStartSlashes } from '../../packages/core/src/routes'
import { druxtApiConflict } from '../../packages/core/src/utils/routes'

describe('Druxt\'s own routes', () => {
  it('sit under /api/_druxt', () => {
    expect(DRUXT_API_BASE).toBe('/api/_druxt')
  })

  it('leave a JSON:API at /jsonapi, at /api or beside the base path alone', () => {
    expect(druxtApiConflict({ endpoints: ['/jsonapi', '/es/jsonapi'] })).toBeUndefined()
    expect(druxtApiConflict({ endpoints: ['/api', '/es/api'], files: ['/sites/default/files'] })).toBeUndefined()
    expect(druxtApiConflict({ endpoints: ['/api/_druxtjs', '/api/druxt'] })).toBeUndefined()
  })

  it('clash with an endpoint at or under the base path, under a language prefix or none', () => {
    for (const endpoints of [['/api/_druxt'], ['/api/_druxt/'], ['/api/_druxt/jsonapi'], ['/jsonapi', '/api/_druxt']]) {
      expect(druxtApiConflict({ endpoints }), endpoints.join()).toMatch(/^DRUXT_E01006: Drupal's JSON:API is at \/api\/_druxt/)
    }
  })

  it('clash with a proxied files directory the base path sits in, or that sits in it', () => {
    expect(druxtApiConflict({ endpoints: ['/jsonapi'], files: ['/api'] })).toMatch(/^DRUXT_E01006: druxt\.proxy\.files serves \/api,/)
    expect(druxtApiConflict({ endpoints: ['/jsonapi'], files: ['/api/_druxt/files'] })).toMatch(/^DRUXT_E01006: druxt\.proxy\.files/)
  })
})

describe('trimEndSlashes() and trimStartSlashes()', () => {
  it('are the client\'s, as normalEndpoint() is, so core and the client read one endpoint alike', () => {
    expect(trimEndSlashes).toBe(client.trimEndSlashes)
    expect(trimStartSlashes).toBe(client.trimStartSlashes)
    expect(normalEndpoint).toBe(client.normalEndpoint)
  })

  it('cut the slashes from one end, and nothing else', () => {
    expect(trimEndSlashes('https://example.com//')).toBe('https://example.com')
    expect(trimEndSlashes('/a/b/')).toBe('/a/b')
    expect(trimEndSlashes('/')).toBe('')
    expect(trimEndSlashes('')).toBe('')
    expect(trimStartSlashes('//a/b/')).toBe('a/b/')
    expect(trimStartSlashes('a')).toBe('a')
  })

  it('take a long run of slashes in a moment', () => {
    const run = `a${'/'.repeat(200_000)}b`
    const start = performance.now()
    expect(trimEndSlashes(run)).toBe(run)
    expect(trimEndSlashes(`a${'/'.repeat(200_000)}`)).toBe('a')
    expect(performance.now() - start).toBeLessThan(250)
  })

  it('are how every package trims slashes from an end, with no regular expression in their place', () => {
    // A regular expression that ends in a run of slashes backtracks on a long run before another character.
    const root = fileURLToPath(new URL('../../', import.meta.url))
    const found = globSync('packages/*/src/**/*.{ts,vue,mjs}', { cwd: root })
      .filter((file) => file !== 'packages/client/src/paths.ts')
      .flatMap((file) => readFileSync(`${root}${file}`, 'utf8').split('\n')
        .map((line, index) => (/\/[+*]\$[/|)]/.test(line) ? `${file}:${index + 1}` : ''))
        .filter(Boolean))
    expect(found).toEqual([])
  })
})

describe('ownValue() and isMapKey()', () => {
  it('are the client\'s, so a module that depends on core alone reads a map as the client does', () => {
    expect(ownValue).toBe(client.ownValue)
    expect(isMapKey).toBe(client.isMapKey)
  })
})

describe('normalEndpoint()', () => {
  it('gives an endpoint one spelling, however the site writes it', () => {
    expect(normalEndpoint('/jsonapi/')).toBe('/jsonapi')
    expect(normalEndpoint('jsonapi')).toBe('/jsonapi')
    expect(normalEndpoint('api//')).toBe('/api')
    expect(normalEndpoint('/a/b')).toBe('/a/b')
    expect(normalEndpoint('')).toBe('/jsonapi')
    expect(normalEndpoint()).toBe('/jsonapi')
  })
})
