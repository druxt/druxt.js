import { DruxtSiteMixin } from '../../src/mixins'
import { DruxtSiteMixin as Mixin } from '../../src/mixins/site'

test('druxt-site mixins index exports the site mixin', () => {
  expect(DruxtSiteMixin).toBe(Mixin)
})
