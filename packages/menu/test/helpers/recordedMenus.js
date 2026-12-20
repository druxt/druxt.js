import { DruxtMenu } from '../../src/menu'

// The `footer` menu, and a `probe` menu with a draft child and a <nolink>
// heading, recorded from a Drupal 11.4 site through both menu sources.
// The Umami site the rest of the suite answers from has no menu links of its
// own.
const recordings = {
  menu_items: {
    footer: require('../__fixtures__/footer.menu_items.json'),
    probe: require('../__fixtures__/probe.menu_items.json'),
  },
  menu_link_content: {
    footer: require('../__fixtures__/footer.menu_link_content.json'),
    probe: require('../__fixtures__/probe.menu_link_content.json'),
  },
}

/**
 * A DruxtMenu that answers the recorded menus.
 *
 * @param {object} [menu] - The DruxtMenu `menu` options, such as `{ jsonApiMenuItems: true }`.
 *
 * @returns {DruxtMenu} The menu, with a client that answers from the recordings.
 */
export const recordedMenu = (menu = {}) => {
  const index = {}
  const druxtClient = {
    options: { endpoint: '/jsonapi' },
    index,
    getIndex: async (resource, prefix) => {
      index[prefix] = index[prefix] || {}
      return index[prefix]
    },
    getCollectionAll: async (resource, query) => {
      const [type, bundle] = resource.split('--')
      const menuName =
        type === 'menu_items'
          ? bundle
          : new URLSearchParams(query.getQueryString()).get('filter[menu_name]')
      const recording = (recordings[type] || {})[menuName]
      return recording ? [recording] : []
    },
  }
  return new DruxtMenu('https://api.umami.demo.druxtjs.org', {
    druxtClient,
    menu,
  })
}
