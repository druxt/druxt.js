import { DruxtRouterComponent } from '../../src/components'
import DruxtRouter from '../../src/components/DruxtRouter.vue'

test('druxt-router components index exports the router component', () => {
  expect(DruxtRouterComponent).toBe(DruxtRouter)
})
