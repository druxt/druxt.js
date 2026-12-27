import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { configGet, drush, hasDrush } from './drush'
import { menuProofs } from './menu-proofs'

// The backend with no linkset endpoint, so auto reads through JSON:API Menu Items. The Umami profile ships the
// endpoint on, so the test turns it off itself and puts it back.
describe.skipIf(!hasDrush)('@druxt/menu with the linkset endpoint off', async () => {
  let flag = 'false'
  beforeAll(() => {
    flag = configGet('system.feature_flags', 'linkset_endpoint')
    drush(['config:set', '-y', 'system.feature_flags', 'linkset_endpoint', '0'])
    drush(['cache:rebuild'])
  }, 120_000)
  afterAll(() => {
    drush(['config:set', '-y', 'system.feature_flags', 'linkset_endpoint', flag === 'true' ? '1' : '0'])
    drush(['cache:rebuild'])
  })
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/menu-linkset-off', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })
  menuProofs('jsonapi_menu_items')
})
