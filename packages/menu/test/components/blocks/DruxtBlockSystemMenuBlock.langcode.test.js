import 'regenerator-runtime/runtime'

import DruxtBlockSystemMenuBlock from '../../../src/components/blocks/DruxtBlockSystemMenuBlock.vue'
import { menuRequests, mountPage } from '../../helpers/mountMenu'

test("renders the menu it names, in the block's language", async () => {
  const block = {
    type: 'block--block',
    id: 'account-menu',
    attributes: { settings: { id: 'system_menu_block:account' } },
  }
  const { menus } = await mountPage({
    components: { DruxtBlockSystemMenuBlock },
    page: {
      data: () => ({ block }),
      template: '<DruxtBlockSystemMenuBlock :block="block" langcode="es" />',
    },
  })

  expect(menus).toHaveLength(1)
  expect(menuRequests()).toStrictEqual([
    expect.stringMatching(/^\/es\/jsonapi\/menu_items\/account\?/),
  ])
})
