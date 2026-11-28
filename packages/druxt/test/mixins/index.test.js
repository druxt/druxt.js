import { DruxtComponentMixin } from '../../src/mixins'
import { DruxtComponentMixin as Mixin } from '../../src/mixins/component'

test('druxt mixins index exports the component mixin', () => {
  expect(DruxtComponentMixin).toBe(Mixin)
})
