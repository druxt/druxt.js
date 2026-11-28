import DruxtBreadcrumbModule, { DruxtBreadcrumbMixin } from '../src'
import { DruxtBreadcrumbModule as NuxtModule } from '../src/nuxtModule'
import { DruxtBreadcrumbMixin as Mixin } from '../src/mixins/breadcrumb'

describe('druxt-breadcrumb entry point', () => {
  test('exports the Nuxt module by default, and the mixin by name', () => {
    expect(DruxtBreadcrumbModule).toBe(NuxtModule)
    expect(DruxtBreadcrumbMixin).toBe(Mixin)
  })
})
