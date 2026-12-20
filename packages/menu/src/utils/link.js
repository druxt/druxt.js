import { getLinkUrl } from 'druxt'

/**
 * Gets the URL of a menu item.
 *
 * Every menu source sets `attributes.url`. A menu item built by hand can
 * have only a Drupal link field. Then the URL comes from
 * `link.resolvable_uri` (Drupal 11.4 and later), or else from `link.uri`.
 *
 * @example @lang js
 * getMenuLinkUrl({ link: { uri: 'entity:node/1', resolvable_uri: '/about' } })
 * // '/about'
 *
 * @param {object} [attributes] - The menu item attributes.
 *
 * @returns {string} The URL, or an empty string if the menu item has no URL.
 */
const getMenuLinkUrl = (attributes) => {
  const { url, link } = attributes || {}
  if (typeof url === 'string') return url

  return getLinkUrl(link)
}

export { getMenuLinkUrl }
