import 'regenerator-runtime/runtime'

import { hydratePage, menuItem, outline } from '../helpers/mountMenu'

// A DruxtMenu on a page the server rendered, or `nuxt generate` built.

// Drupal answers the server for a visitor, and the browser for an account.
const answer = (titles) => ({
  entities: titles.map((title) => menuItem(title, { title })),
})
let menu

beforeEach(() => {
  menu = {
    get: jest
      .fn()
      .mockResolvedValue(answer(['My account', 'Log out']))
      .mockResolvedValueOnce(answer(['Log in'])),
  }
})

test('a hydrated menu shows its items, and is read again after a clear', async () => {
  const { flush, menus, store } = await hydratePage({ menu })
  expect(outline(menus[0])).toStrictEqual(['Log in'])
  expect(menu.get).toHaveBeenCalledTimes(1)

  store.dispatch('druxt/clearCache')
  await flush()
  expect(outline(menus[0])).toStrictEqual(['My account', 'Log out'])
  expect(menu.get).toHaveBeenCalledTimes(2)
})

test('a generated page reads its menu again for a visitor who is signed in', async () => {
  const { menus } = await hydratePage(
    { menu },
    { auth: { loggedIn: true }, isStatic: true },
  )
  expect(outline(menus[0])).toStrictEqual(['My account', 'Log out'])
  expect(menu.get).toHaveBeenCalledTimes(2)
  // With the query the first read had.
  expect(menu.get.mock.calls[1]).toStrictEqual(menu.get.mock.calls[0])
})

test.each([
  ['a page the server rendered', { auth: { loggedIn: true }, isStatic: false }],
  [
    'a visitor who is not signed in',
    { auth: { loggedIn: false }, isStatic: true },
  ],
])('the menu is not read again for %s', async (_, browser) => {
  const { menus } = await hydratePage({ menu }, browser)
  expect(outline(menus[0])).toStrictEqual(['Log in'])
  expect(menu.get).toHaveBeenCalledTimes(1)
})
