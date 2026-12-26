import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as client from '@druxt/client'
import { DRUXT_API_BASE, isMapKey, normalEndpoint, ownValue, trimEndSlashes, trimStartSlashes } from '../../packages/core/src/routes'
import { druxtApiConflict, h3Path, proxyMounts } from '../../packages/core/src/utils/routes'

// h3 decodes a request's path before it looks a route up. A route written percent-encoded, as a language prefix can
// be, is then never found: the request for `/fran%C3%A7ais/jsonapi` is looked up as `/français/jsonapi`.
describe('h3Path(), a proxied path as h3 looks a request up', () => {
  it('decodes a path, in whole or in part', () => {
    expect(h3Path('/fran%C3%A7ais/jsonapi/**')).toBe('/français/jsonapi/**')
    expect(h3Path('/fran%C3%A7ais-%C3%A9/jsonapi/**')).toBe('/français-é/jsonapi/**')
    expect(h3Path('/français-%C3%A9/jsonapi/**')).toBe('/français-é/jsonapi/**')
    expect(h3Path('/a%23b/jsonapi/**')).toBe('/a#b/jsonapi/**')
    expect(h3Path('/jsonapi/**')).toBe('/jsonapi/**')
  })

  it('keeps an encoded percent sign and an encoded slash, and a path that does not decode, as h3 does', () => {
    expect(h3Path('/50%25/jsonapi/**')).toBe('/50%25/jsonapi/**')
    expect(h3Path('/a%2Fb/jsonapi/**')).toBe('/a%2Fb/jsonapi/**')
    expect(h3Path('/50%/jsonapi/**')).toBe('/50%/jsonapi/**')
  })
})

describe('proxyMounts(), where the proxy is mounted for each proxied path', () => {
  it('mounts each path once, in the spelling h3 looks up', () => {
    expect(proxyMounts(['/jsonapi', '/jsonapi/**', '/français/jsonapi', '/français/jsonapi/**', '/fran%C3%A7ais/jsonapi', '/fran%C3%A7ais/jsonapi/**']))
      .toEqual({ routes: ['/jsonapi', '/jsonapi/**', '/français/jsonapi', '/français/jsonapi/**'], below: [] })
    expect(proxyMounts(['/a%23b/jsonapi/**', '/50%/jsonapi/**', '/50%25/jsonapi/**']))
      .toEqual({ routes: ['/a#b/jsonapi/**', '/50%/jsonapi/**', '/50%25/jsonapi/**'], below: [] })
  })

  // h3's router ends a path at a `?`, and reads a segment that starts with `:` or `*` as a parameter.
  it('mounts the proxy below a path h3\'s router cannot hold, once for the path and what is below it', () => {
    expect(proxyMounts(['/jsonapi/**', '/a?b/jsonapi', '/a?b/jsonapi/**', '/a%3Fb/jsonapi', '/a%3Fb/jsonapi/**']))
      .toEqual({ routes: ['/jsonapi/**'], below: ['/a?b/jsonapi'] })
    expect(proxyMounts(['/:es/jsonapi/**', '/%3Aes/jsonapi/**', '/*/router/translate-path']))
      .toEqual({ routes: [], below: ['/:es/jsonapi', '/*/router/translate-path'] })
  })
})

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
