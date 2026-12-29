import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { useNuxtApp, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import DruxtMenu from '../../packages/menu/src/runtime/components/DruxtMenu'
import { drupal, json } from '../unit/fake-drupal'
import menuItems from '../unit/fixtures/menu/menu_items.main.en.json'
import { settle } from './helpers'
import MenuEdit from '../../examples/druxt-site/pages/examples/menu-edit.vue'

afterEach(() => vi.unstubAllGlobals())

describe('the druxt-site example\'s menu editing page', () => {
  it('lists the menu\'s links from JSON:API Menu Items, and moves one in the list and in the payload', async () => {
    useNuxtApp().vueApp.component('DruxtMenu', DruxtMenu)
    const settings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    settings.value = { menu: { source: 'jsonapi_menu_items' } }
    vi.stubGlobal('fetch', drupal({ 'GET /en/jsonapi/menu_items/main': () => json(menuItems), 'GET /jsonapi/menu_items/main': () => json(menuItems) }).fetch)
    try {
      const wrapper = await mountSuspended(MenuEdit)
      const titles = () => wrapper.findAll('li a').map((a) => a.text())
      await settle(() => expect(titles().slice(0, 3)).toEqual(['Home', 'Articles', 'Recipes']))

      await wrapper.find('button').trigger('click')
      // Home's second button moves it down.
      await wrapper.findAll('li')[0]!.findAll('button')[1]!.trigger('click')
      await settle(() => expect(titles().slice(0, 3)).toEqual(['Articles', 'Home', 'Recipes']))
      const payload = JSON.parse(wrapper.find('pre code').text()) as { id: string, attributes: { weight: number } }[]
      expect(payload.slice(0, 2)).toMatchObject([{ id: 'views_view:views.featured_articles.page_1', attributes: { weight: 0 } }, { id: 'standard.front_page', attributes: { weight: 1 } }])
    } finally {
      settings.value = {}
    }
  })
})
