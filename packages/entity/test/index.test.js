import DruxtEntityNuxtModule, * as entry from '../src'
import { DruxtEntityNuxtModule as NuxtModule } from '../src/nuxtModule'
import * as mixins from '../src/mixins'

describe('druxt-entity entry point', () => {
  test('exports the Nuxt module by default, and every mixin by name', () => {
    expect(DruxtEntityNuxtModule).toBe(NuxtModule)
    expect(Object.keys(mixins).length).toBeGreaterThan(0)
    for (const [name, mixin] of Object.entries(mixins)) {
      expect(entry[name]).toBe(mixin)
    }
  })
})
