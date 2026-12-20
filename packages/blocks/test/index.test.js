import DruxtBlocksNuxtModule, {
  DruxtBlocksBlockMixin,
  DruxtBlocksRegionMixin,
} from '../src'
import { DruxtBlocksNuxtModule as NuxtModule } from '../src/nuxtModule'
import { DruxtBlocksBlockMixin as BlockMixin } from '../src/mixins/block'
import { DruxtBlocksRegionMixin as RegionMixin } from '../src/mixins/region'

describe('druxt-blocks entry point', () => {
  test('exports the Nuxt module by default, and the mixins by name', () => {
    expect(DruxtBlocksNuxtModule).toBe(NuxtModule)
    expect(DruxtBlocksBlockMixin).toBe(BlockMixin)
    expect(DruxtBlocksRegionMixin).toBe(RegionMixin)
  })
})
