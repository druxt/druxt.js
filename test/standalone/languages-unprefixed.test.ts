import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { drush, hasDrush } from './drush'
import { ENGLISH, QUICHE, SPANISH, recipeLabels } from './languages'

const prefixes = () => JSON.parse(drush(['php:eval', 'print json_encode(\\Drupal::config(\'language.negotiation\')->get(\'url.prefixes\'));'])) as Record<string, string>
const setPrefixes = (value: Record<string, string>) => {
  drush(['php:eval', `\\Drupal::configFactory()->getEditable('language.negotiation')->set('url.prefixes', json_decode('${JSON.stringify(value)}', TRUE))->save();`])
  drush(['cache:rebuild'])
}

// For this file alone, Drupal serves English, its default language, with no prefix, and Spanish at /es. The site
// chooses Spanish with `druxt.defaultLangcode`. The build reads the prefixes from Drupal, so the change is made
// before it, and Drupal's prefixes are put back afterwards.
describe.skipIf(!hasDrush)('@druxt/entity on the example backend, with defaultLangcode under a prefix and English with none', async () => {
  let before: Record<string, string> | undefined
  beforeAll(() => {
    before = prefixes()
    setPrefixes({ ...before, en: '' })
  }, 180_000)
  afterAll(() => {
    // Nothing was read, so nothing was changed. The backend keeps the prefixes it has.
    if (!before) return
    setPrefixes(before)
    expect(prefixes()).toEqual(before)
  }, 180_000)

  await setup({ rootDir: fileURLToPath(new URL('./fixtures/languages-unprefixed', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  it('renders the English recipe at its unprefixed URL in English: title, directions and field labels', async () => {
    expect(recipeLabels(await $fetch<string>(QUICHE.en))).toEqual(ENGLISH)
  })

  it('renders the Spanish recipe under /es in Spanish', async () => {
    expect(recipeLabels(await $fetch<string>(`/es${QUICHE.es}`))).toEqual(SPANISH)
  })
})
