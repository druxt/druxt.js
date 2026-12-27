import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { ENGLISH, QUICHE, SPANISH, recipeLabels } from './languages'

// Drupal's default language is English. The site chooses Spanish with `druxt.defaultLangcode`, so the schemas of
// Drupal's default language are not the site's default language's.
describe('@druxt/entity on the example backend, with druxt.defaultLangcode set to Spanish', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/languages-default', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  it('renders a recipe in each language with that language\'s field labels', async () => {
    expect(recipeLabels(await $fetch<string>(`/es${QUICHE.es}`))).toEqual(SPANISH)
    expect(recipeLabels(await $fetch<string>(`/en${QUICHE.en}`))).toEqual(ENGLISH)
  })
})
