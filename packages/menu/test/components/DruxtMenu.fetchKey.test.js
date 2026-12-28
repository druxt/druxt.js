import DruxtMenu from '../../src/components/DruxtMenu.vue'

// Nuxt keeps the data of each menu on a server rendered page by this key.
test('the fetch key names the menu and its parent-id, and counts the menus with both', () => {
  const counts = {}
  const getCounter = (key) => {
    counts[key] = (counts[key] || 0) + 1
    return counts[key]
  }
  const key = (props) => DruxtMenu.fetchKey.call(props, getCounter)

  expect(key({ name: 'main', parentId: null })).toBe('DruxtMenu:main:1')
  expect(key({ name: 'main', parentId: 'home' })).toBe('DruxtMenu:main:home:1')
  expect(key({ name: 'main', parentId: 'home' })).toBe('DruxtMenu:main:home:2')
  expect(key({ name: 'footer', parentId: null })).toBe('DruxtMenu:footer:1')
})
