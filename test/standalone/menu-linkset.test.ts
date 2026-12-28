import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { configGet, drush, hasDrush } from './drush'
import { menuProofs } from './menu-proofs'

// The linkset endpoint turned on for the run through Drush, and back off after. Without Drush, which runs against the
// served Drupal tree only, the flag cannot be set without a restart, so this fixture is skipped, and says so.
const skipped = 'needs DRUXT_DRUSH pointing at the served Drupal tree'

describe.runIf(!hasDrush)('@druxt/menu with the linkset endpoint on, without Drush', () => {
  it('is skipped', (context) => {
    console.warn(`[druxt] @druxt/menu with the linkset endpoint on is skipped: it ${skipped}.`)
    context.skip(skipped)
  })
})

describe.skipIf(!hasDrush)('@druxt/menu with the linkset endpoint on', async () => {
  let before = ''
  beforeAll(() => {
    before = configGet('system.feature_flags', 'linkset_endpoint')
    drush(['config:set', 'system.feature_flags', 'linkset_endpoint', 'true', '-y'])
    drush(['cache:rebuild'])
  })
  afterAll(() => {
    // Drush passes the text on, and Drupal reads the text `false` as true. `0` is off.
    drush(['config:set', 'system.feature_flags', 'linkset_endpoint', before === 'true' ? '1' : '0', '-y'])
    drush(['cache:rebuild'])
  })
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/menu', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })
  menuProofs('linkset')
})
