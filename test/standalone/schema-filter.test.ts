import { expect, it } from 'vitest'
import { $fetch } from '@nuxt/test-utils/e2e'
import { withoutComments } from '../html'
import { standalone } from './standalone'

/** A section's markup, by its class, without Vue's comments. */
const section = (html: string, name: string): string =>
  withoutComments(html.match(new RegExp(`<section class="${name}">([\\s\\S]*?)</section>`))?.[1] || '')

// A production build: the excluded display's development warning and note are test/nuxt/entity.test.ts's.
standalone('schema-filter', '/', ['field_ingredients'], () => {
  it('renders nothing for a referenced display the filter excluded, not the default display in its place', async () => {
    const recipe = section(await $fetch<string>('/'), 'recipe')
    expect(recipe).toContain('druxt-field__item--field-ingredients')
    // The image field's media renders in responsive_3x2, which the filter excluded: no media, though the filter kept
    // the media's default display, which held the image before.
    expect(recipe).toMatch(/<div class="[^"]*druxt-field__item--field-media-image"><\/div>/)
    expect(recipe).not.toContain('<img')
  })

  // A label formatter reads its term through a nested entity's slot and renders no display, so the filter, which keeps
  // no term display, does not apply: the names render, never the UUIDs.
  it('renders reference labels by name, though the filter keeps no display of their entities', async () => {
    const recipe = section(await $fetch<string>('/'), 'recipe')
    expect(recipe).toMatch(/druxt-field__item--field-tags[^"]*"><a [^>]*>Soup<\/a>/)
    expect(recipe).toMatch(/druxt-field__item--field-recipe-category[^"]*"><a [^>]*>Main courses<\/a>/)
    expect(recipe).not.toMatch(/>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}</)
  })

  it('renders the default display for a mode Drupal has no display for', async () => {
    const missing = section(await $fetch<string>('/'), 'missing')
    expect(missing).toContain('druxt-field__item--field-ingredients')
    // The list field renders its label from the view schema's storage settings.
    expect(missing).toMatch(/druxt-field__item--field-difficulty">Medium</)
  })
})
