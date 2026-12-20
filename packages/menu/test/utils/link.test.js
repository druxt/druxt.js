import { getMenuLinkUrl } from '../../src/utils/link'

describe('getMenuLinkUrl', () => {
  test.each([
    [
      'a jsonapi_menu_items url',
      { url: '/api', link: { uri: 'internal:/api' } },
      '/api',
    ],
    [
      'a jsonapi_menu_items <nolink>',
      { url: '', route: { name: '<nolink>' } },
      '',
    ],
    [
      'a core resolvable_uri (Drupal 11.4 and later)',
      { link: { uri: 'entity:node/33', resolvable_uri: '/tutorials' } },
      '/tutorials',
    ],
    [
      'a core <nolink> resolvable_uri',
      { link: { uri: 'route:<nolink>', resolvable_uri: '' } },
      '',
    ],
    [
      'an entity URI on older cores',
      { link: { uri: 'entity:node/33' } },
      '/node/33',
    ],
    ['an internal URI', { link: { uri: 'internal:/api' } }, '/api'],
    ['a base URI', { link: { uri: 'base:api' } }, '/api'],
    ['a <front> route', { link: { uri: 'route:<front>' } }, '/'],
    ['a <nolink> route', { link: { uri: 'route:<nolink>' } }, ''],
    ['a <none> route', { link: { uri: 'route:<none>' } }, ''],
    ['a <button> route', { link: { uri: 'route:<button>' } }, ''],
    [
      'a route the frontend cannot resolve',
      { link: { uri: 'route:user.login' } },
      '',
    ],
    [
      'an external URI',
      { link: { uri: 'https://github.com/druxt/druxt.js' } },
      'https://github.com/druxt/druxt.js',
    ],
    ['no link', {}, ''],
    ['no attributes', undefined, ''],
  ])('reads %s', (_, attributes, expected) => {
    expect(getMenuLinkUrl(attributes)).toBe(expected)
  })
})
