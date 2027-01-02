import 'regenerator-runtime/runtime'

import DruxtBlockViewsBlock from '../../../src/components/blocks/DruxtBlockViewsBlock.vue'
import { mountPage } from '../../helpers/mountView'

const { drupal } = require('../../../../../test/drupal')

test("renders its view in the block's language", async () => {
  const block = {
    type: 'block--block',
    id: 'recipes',
    attributes: { settings: { id: 'views_block:recipes-page_1' } },
  }
  const { views } = await mountPage({
    components: { DruxtBlockViewsBlock },
    page: {
      data: () => ({ block }),
      template: '<DruxtBlockViewsBlock :block="block" langcode="es" />',
    },
  })

  expect(views).toHaveLength(1)
  expect(views[0].props('langcode')).toBe('es')
  const paths = drupal.requests().map(({ path }) => path)
  expect(paths).toContain('/es/jsonapi/views/recipes/page_1')
  expect(paths).not.toContain('/en/jsonapi/views/recipes/page_1')
})
