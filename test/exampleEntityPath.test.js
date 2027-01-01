import { entityPath } from '../examples/druxt-site/utils/entityPath'

// The example site's link to an entity, as its card and term components build it.
describe('examples/druxt-site entityPath', () => {
  const $druxt = {
    urlPrefix: (langcode) => ({ en: '', es: 'spanish' })[langcode],
  }
  const node = (path, attributes = {}) => ({
    type: 'node--recipe',
    attributes: { drupal_internal__nid: 7, path, ...attributes },
  })

  test('the alias, under the URL prefix Drupal serves the language at', () => {
    expect(
      entityPath($druxt, node({ alias: '/recipes/salsa', langcode: 'en' })),
    ).toBe('/recipes/salsa')
    expect(
      entityPath($druxt, node({ alias: '/recetas/salsa', langcode: 'es' })),
    ).toBe('/spanish/recetas/salsa')
  })

  test('an entity without an alias links to the path Drupal serves it at', () => {
    expect(entityPath($druxt, node({ alias: null, langcode: 'es' }))).toBe(
      '/spanish/node/7',
    )
    expect(entityPath($druxt, node({ alias: null, langcode: 'en' }))).toBe(
      '/node/7',
    )
    expect(
      entityPath($druxt, {
        type: 'taxonomy_term--tags',
        attributes: {
          drupal_internal__tid: 3,
          path: { alias: null, langcode: 'es' },
        },
      }),
    ).toBe('/spanish/taxonomy/term/3')
  })

  test('nothing to link to without a path, or without an alias and an ID', () => {
    expect(entityPath($druxt, { type: 'node--recipe', attributes: {} })).toBe(
      undefined,
    )
    expect(
      entityPath($druxt, {
        type: 'node--recipe',
        attributes: { path: { alias: null, langcode: 'es' } },
      }),
    ).toBe(undefined)
  })
})
