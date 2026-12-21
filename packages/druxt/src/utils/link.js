/**
 * Special Drupal routes, and the URL each one resolves to.
 *
 * `<nolink>`, `<none>` and `<button>` have no URL, so the link renders as
 * text.
 *
 * @private
 */
const specialRoutes = {
  '<front>': '/',
  '<nolink>': '',
  '<none>': '',
  '<button>': '',
}

/**
 * Drupal file paths. Drupal serves these, not the frontend router.
 *
 * @private
 */
const filePath = /^\/(sites\/[^/]+\/files|system\/files)(\/|$)/

/**
 * A URL with a scheme, such as `https:` or `mailto:`, or a URL that starts
 * with `//`.
 *
 * @private
 */
const absoluteUrl = /^([a-z][a-z\d+.-]*:|\/\/)/i

/**
 * Parses a URL. Relative URLs are parsed against a placeholder host.
 *
 * @private
 *
 * @param {string} url - The URL to parse.
 *
 * @returns {URL|undefined} The parsed URL, or undefined if it cannot be parsed.
 */
const parse = (url) => {
  try {
    return new URL(url, 'http://placeholder.invalid')
  } catch (err) {
    return undefined
  }
}

/**
 * Gets the host of a URL.
 *
 * @private
 *
 * @param {string} [url] - The URL.
 *
 * @returns {string|undefined} The host, with the port if the URL has one.
 */
const getHost = (url) => (url ? (parse(url) || {}).host : undefined)

/**
 * Converts a Drupal link field URI to a URL.
 *
 * @private
 *
 * @param {string} [uri] - The link field URI, such as `entity:node/1`.
 *
 * @returns {string} The URL, or an empty string if the URI has no URL.
 */
const uriToUrl = (uri) => {
  if (typeof uri !== 'string') return ''

  const [scheme, ...parts] = uri.split(':')
  const value = parts.join(':')
  switch (scheme) {
    case 'internal':
      return value
    case 'base':
      return `/${value.replace(/^\//, '')}`
    case 'entity':
      return `/${value}`
    case 'route':
      // The frontend cannot resolve other routes.
      return Object.prototype.hasOwnProperty.call(specialRoutes, value)
        ? specialRoutes[value]
        : ''
    default:
      return uri
  }
}

/**
 * Says whether a path is a Drupal file below the Drupal base path, such as
 * `/drupal/sites/default/files/guide.pdf` for a site installed under `/drupal`.
 *
 * @private
 *
 * @param {string} pathname - The path of the URL.
 * @param {string} basePath - The path of the Drupal base URL.
 *
 * @returns {boolean} Whether the path is a file below the base path.
 */
const isBelowBasePathFile = (pathname, basePath) => {
  const base = basePath.replace(/\/+$/, '')
  return (
    !!base &&
    pathname.startsWith(`${base}/`) &&
    filePath.test(pathname.slice(base.length))
  )
}

/**
 * Checks whether the Druxt files proxy serves a path from the frontend.
 *
 * @private
 *
 * @param {string} pathname - The path.
 * @param {(boolean|string)} [files] - The `druxt.proxy.files` setting.
 *
 * @returns {boolean} Whether the frontend serves the path.
 */
const isProxiedFile = (pathname, files) => {
  if (!files) return false
  const site = typeof files === 'string' ? files : 'default'
  return pathname.startsWith(`/sites/${site}/files/`)
}

/**
 * Builds a Vue Router location from a parsed URL.
 *
 * @private
 *
 * @param {URL} url - The parsed URL.
 *
 * @returns {object} The location, with `query` and `hash` only if the URL has them.
 */
const toLocation = ({ pathname, searchParams, hash }) => {
  const location = { path: pathname }

  const query = {}
  for (const [key, value] of searchParams) {
    const next = Object.prototype.hasOwnProperty.call(query, key)
      ? [].concat(query[key], value)
      : value
    // Defined, not assigned, so a key such as `__proto__` is kept as a key.
    Object.defineProperty(query, key, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  if (Object.keys(query).length) location.query = query
  if (hash) location.hash = hash

  return location
}

/**
 * Gets the URL of a Drupal link field item.
 *
 * Drupal 11.4 and later give `resolvable_uri`: the path with the language
 * prefix and any alias applied. Without it, the URL comes from `uri`, so an
 * `entity:node/1` link goes to the system path, `/node/1`.
 *
 * @example @lang js
 * getLinkUrl({
 *   uri: 'internal:/acerca-de-umami',
 *   resolvable_uri: '/spanish/acerca-de-umami',
 * })
 * // '/spanish/acerca-de-umami'
 *
 * @param {object} [link] - The link field item, with `uri` and `resolvable_uri`.
 *
 * @returns {string} The URL, or an empty string if the link has no URL.
 */
const getLinkUrl = (link) => {
  const { resolvable_uri: resolvableUri, uri } = link || {}
  if (typeof resolvableUri === 'string') return resolvableUri

  return uriToUrl(uri)
}

/**
 * Resolves how a link goes to its URL.
 *
 * - A path, such as `/about`, uses the frontend router, even if Drupal has no
 *   route for it.
 * - An absolute URL on the Drupal host or the frontend host also uses the
 *   frontend router, with its path, query and hash, and `http:` and `https:`
 *   links to one host both match because the scheme is ignored.
 * - Drupal files, under `/sites/{site}/files/` or `/system/files/`, are plain
 *   links to Drupal, and so are files below the Drupal base path, such as
 *   `/drupal/sites/default/files/`. A file the Druxt files proxy serves, set
 *   with `druxt.proxy.files`, stays on the frontend.
 * - Any other absolute URL is a plain link.
 * - A fragment or query alone, such as `#details` or `?tab=2`, is `to` as
 *   given, so the router resolves it against the current route.
 * - An empty URL has no link, so it renders as text.
 *
 * @example @lang js
 * resolveLink('https://cms.example.com/about?tab=1', { baseUrl: 'https://cms.example.com' })
 * // { to: { path: '/about', query: { tab: '1' } } }
 *
 * @param {string} url - The URL.
 * @param {LinkContext} [context] - The hosts that belong to this site.
 *
 * @returns {ResolvedLink} The resolved link.
 */
const resolveLink = (url, context = {}) => {
  if (typeof url !== 'string' || !url) return {}

  // A fragment or query alone is on the current page, so the router resolves
  // it against the current route.
  if (/^[?#]/.test(url)) return { to: url }

  const target = parse(url)
  if (!target) return { href: url }

  // Drupal writes its paths with its base path, such as
  // `/drupal/sites/default/files/` for a site installed under `/drupal`.
  const drupal = context.baseUrl ? parse(context.baseUrl) : undefined
  const isAbsolute = absoluteUrl.test(url)
  const isFile =
    filePath.test(target.pathname) ||
    (!!drupal &&
      (!isAbsolute || drupal.host === target.host) &&
      isBelowBasePathFile(target.pathname, drupal.pathname))
  if (isFile) {
    return {
      href:
        isAbsolute ||
        !drupal ||
        isProxiedFile(target.pathname, context.filesProxy)
          ? url
          : `${drupal.origin}${url}`,
    }
  }

  if (isAbsolute) {
    const hosts = [context.baseUrl, context.frontendUrl]
      .map(getHost)
      .filter(Boolean)
    const isSite =
      /^https?:$/.test(target.protocol) && hosts.includes(target.host)
    return isSite ? { to: toLocation(target) } : { href: url }
  }

  return url.startsWith('/') ? { to: toLocation(target) } : { href: url }
}

/**
 * Gets the frontend URL, so absolute links to the frontend host use the
 * frontend router.
 *
 * Read from the request headers during server rendering, and from the window
 * location in the browser.
 *
 * @example @lang js
 * // In a component.
 * getFrontendUrl(this.$ssrContext)
 * // '//www.example.com'
 *
 * @param {object} [ssrContext] - The Nuxt server rendering context, as `$ssrContext`.
 *
 * @returns {string|undefined} The frontend URL, such as `//www.example.com`.
 */
const getFrontendUrl = (ssrContext) => {
  const { headers } = (ssrContext || {}).req || {}
  if (headers) {
    const host = String(headers['x-forwarded-host'] || headers.host || '')
      .split(',')[0]
      .trim()
    return host ? `//${host}` : undefined
  }

  return typeof window !== 'undefined' ? window.location.origin : undefined
}

export { getFrontendUrl, getLinkUrl, resolveLink }

/**
 * The hosts that belong to this site.
 *
 * @typedef {object} LinkContext
 *
 * @property {string} [baseUrl] - The Drupal base URL.
 * @property {string} [frontendUrl] - The frontend URL, such as `https://www.example.com` or `//www.example.com`.
 * @property {(boolean|string)} [filesProxy] - The `druxt.proxy.files` setting, for files the frontend serves.
 */

/**
 * A resolved link. It has `to` for the frontend router, `href` for a plain
 * link, or neither for a link that renders as text.
 *
 * @typedef {object} ResolvedLink
 *
 * @property {object|string} [to] - A Vue Router location, with `path`, and `query` and `hash` if the URL has them, or a fragment or query alone as a string.
 * @property {string} [href] - The URL for a plain link.
 *
 * @example @lang js
 * { to: { path: '/search', query: { q: 'menu' }, hash: '#results' } }
 */
