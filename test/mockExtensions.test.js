// The extensions `yarn example:mock` serves the examples with, on the engine
// it starts: the preset with this repository's language-routing overlay.
import { resolve } from 'path'

const { loadPreset } = require('decoupled-drupal-mock/jest')

const routerUnderLanguagePrefix = require('./.mock-extensions/router-under-language-prefix.cjs')

const overlays = [resolve(__dirname, '.mock-overlays/language-routing-patches.json.gz')]

describe('router-under-language-prefix', () => {
  const stock = loadPreset('umami', { overlays })
  const drupal = loadPreset('umami', { overlays, extensions: [routerUnderLanguagePrefix] })
  const route = (path) => `/router/translate-path?path=${encodeURIComponent(path)}`

  test.each([
    ['/en', '/en'],
    ['/es', '/es'],
    ['/es', '/es/recipes'],
    ['/en', '/en/recipes'],
  ])('under %s, answers for %s as the route without a prefix does', (prefix, path) => {
    // The gap this fills. When the mock answers the route itself, this fails,
    // and the extension can go.
    expect(stock.handle('GET', `${prefix}${route(path)}`).status).toBe(404)

    const answer = drupal.handle('GET', `${prefix}${route(path)}`)
    expect(answer.status).toBe(200)
    expect(answer.body).toStrictEqual(stock.handle('GET', route(path)).body)
  })

  test('a path Decoupled Router cannot resolve is still not found', () => {
    expect(drupal.handle('GET', `/es${route('/es/no-such-page')}`).status).toBe(404)
  })

  test('leaves the route without a prefix, and every other route, alone', () => {
    for (const request of [route('/en/recipes'), '/en/jsonapi', '/es/jsonapi/node/recipe']) {
      expect(drupal.handle('GET', request)).toStrictEqual(stock.handle('GET', request))
    }
  })
})
