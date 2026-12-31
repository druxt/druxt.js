import { DRUXT_API_BASE, trimEndSlashes } from '../routes'

// @druxt/core/files: where a Drupal file's URL points from the site, and which links from Drupal are the site's own.
//
// It is framework free. Nothing here imports Vue, Nuxt or h3, so it runs on the server and in the browser alike.

/** What a file URL resolves against: the site's Drupal, and how the site serves Drupal's files. */
export interface DruxtFileUrlOptions {
  /** Drupal's base URL, `druxt.baseUrl`. */
  baseUrl: string
  /**
   * The origin Drupal's files are served from, such as a CDN, `druxt.filesUrl`. Drupal's base URL is used when it is
   * not set.
   */
  filesUrl?: string
  /** `druxt.proxy.files`: `true` for `sites/default/files`, or the site directory's name. */
  proxyFiles?: boolean | string
  /** Whether the build is static, as `nuxt generate` makes it, with no server to proxy the files. */
  static?: boolean
  /**
   * `druxt.static.files`. On a static build, a path in Drupal's public files stays on the site, under `appBaseURL`,
   * because the build copies the file into the output.
   */
  staticFiles?: boolean
  /** The app's base URL, `/` unless the site is served under a path. Read with `staticFiles`. */
  appBaseURL?: string
  /**
   * The path Drupal is served under, such as `/drupal`. The path of `baseUrl` when not given.
   *
   * Drupal writes it into its file URLs. The site serves the files directory without it.
   */
  basePath?: string
}

/** A path in Drupal's public files, under a site directory. A private file, under `/system/files/`, is not one. */
const PUBLIC_FILES = /^\/sites\/[^/]+\/files\//

/** A resolved file URL, and whether it differs from Drupal's. */
export interface DruxtFileUrl {
  url: string
  rewritten: boolean
}

/**
 * Works out where a Drupal file's URL, such as an image's `uri.url`, points from the site.
 *
 * Drupal gives a path on its own origin, such as `/sites/default/files/logo.png`.
 *
 * - On a server with `proxy.files` on, a path in the proxied files directory stays on the site, under the app's base
 *   URL. The site proxies it to Drupal.
 * - On a static build with `staticFiles` on, a path in Drupal's public files stays on the site, under the app's base
 *   URL, because the build copies the file.
 * - Any other path is made absolute on `filesUrl`, or on Drupal's base URL. A static build has no proxy, so it does
 *   this whatever `proxy.files` says.
 * - An absolute URL is left as it is. A path under Druxt's own routes, `/api/_druxt/`, is the site's, and
 *   stays on it under the app's base URL.
 *
 * @param url - The file's URL, as Drupal gives it.
 * @param options - Drupal's base URL, the files URL, the files proxy, whether the build is static and whether it copies
 * the files.
 * @returns The URL, and whether it was rewritten.
 *
 * @example @lang js
 * resolveFileUrl('/sites/default/files/logo.png', { baseUrl: 'https://drupal.example.com' })
 * // { url: 'https://drupal.example.com/sites/default/files/logo.png', rewritten: true }
 *
 * resolveFileUrl('/sites/default/files/logo.png', { baseUrl: 'https://drupal.example.com', proxyFiles: true })
 * // { url: '/sites/default/files/logo.png', rewritten: false }
 */
export function resolveFileUrl(url: string, { baseUrl, filesUrl, proxyFiles, static: isStatic, staticFiles, appBaseURL, basePath }: DruxtFileUrlOptions): DruxtFileUrl {
  // An absolute or protocol-relative URL is left alone. So is anything else that is not a path on Drupal's origin.
  if (!url.startsWith('/') || url.startsWith('//')) return { url, rewritten: false }
  // A path under Druxt's own routes is the site's, such as the logo the settings route serves. It is not Drupal's.
  if (url.startsWith(`${DRUXT_API_BASE}/`)) {
    const base = trimEndSlashes(appBaseURL || '/')
    return { url: `${base}${url}`, rewritten: base !== '' }
  }
  // A Drupal served under a path writes that path into a file's URL. The site serves the files directory from its
  // own root, so the path on the site is the one without it.
  let under = trimEndSlashes(basePath || '')
  if (!under && baseUrl) {
    try {
      under = trimEndSlashes(new URL(baseUrl, 'http://druxt.invalid').pathname)
    } catch {
      under = ''
    }
  }
  const local = under && url.startsWith(`${under}/`) ? url.slice(under.length) : url
  // The static build copied the file to the same path on the site.
  if (isStatic && staticFiles && PUBLIC_FILES.test(local)) {
    const base = trimEndSlashes(appBaseURL || '/')
    return { url: `${base}${local}`, rewritten: `${base}${local}` !== url }
  }
  const site = typeof proxyFiles === 'string' ? proxyFiles : 'default'
  // The site serves the proxy under the app's base URL, as it serves its own routes.
  if (proxyFiles && !isStatic && local.startsWith(`/sites/${site}/files/`)) {
    const base = trimEndSlashes(appBaseURL || '/')
    return { url: `${base}${local}`, rewritten: `${base}${local}` !== url }
  }
  const origin = filesUrl || baseUrl
  if (!origin) return { url, rewritten: false }
  try {
    return { url: new URL(url, origin).href, rewritten: true }
  } catch {
    return { url, rewritten: false }
  }
}

/** A Drupal file's path: in the public files of a site directory, or in the private files. */
const FILE_PATH = /^\/(?:sites\/[^/]+\/files|system\/files)(?:\/|$)/

/**
 * Says whether a path is a Drupal file's. Drupal serves these, never the site's router.
 *
 * A file is under `/sites/{site}/files/` or `/system/files/`. A Drupal installed under a path, such as `/drupal`,
 * writes its files below it.
 *
 * @param path - The path, with no query or hash.
 * @param basePath - The path of Drupal's base URL, when it has one.
 * @returns Whether the path is a file's.
 *
 * @example @lang js
 * isFilePath('/sites/default/files/guide.pdf') // true
 * isFilePath('/drupal/sites/default/files/guide.pdf', '/drupal') // true
 * isFilePath('/recipes') // false
 */
export function isFilePath(path: string, basePath?: string): boolean {
  if (FILE_PATH.test(path)) return true
  const base = trimEndSlashes(basePath || '')
  return !!base && path.startsWith(`${base}/`) && FILE_PATH.test(path.slice(base.length))
}

/** What a link resolves against: the hosts that are this site's, and where the site serves Drupal's files. */
export interface DruxtSiteLinkOptions {
  /** The hosts whose pages are this site's: Drupal's, and the site's own. Each is a host with its port, if it has one. */
  hosts?: Array<string | undefined>
  /** The path of Drupal's base URL, for a Drupal installed under a path. */
  basePath?: string
  /** What a file's path becomes, as `resolveFileUrl()` works it out. Without it, the path is the link. */
  fileUrl?: (url: string) => string
}

/** Where a link points: a route of the site, or an `href`. */
export type DruxtSiteLink = { to: string } | { href: string }

/** Parses a URL. A path is read against a placeholder host. */
const parseUrl = (url: string): URL | undefined => {
  try {
    return new URL(url, 'http://placeholder.invalid')
  } catch {
    return undefined
  }
}

/**
 * Tells a Drupal file, and a URL on one of the site's own hosts, from any other link.
 *
 * - A path to a Drupal file is an `href` to where the site serves Drupal's files. The site's router has no page for
 *   it, under a language prefix or not.
 * - An absolute `http` or `https` URL on one of the hosts is a route: its path, with its query and hash. The scheme
 *   is not compared, so `http:` and `https:` links to one host both match.
 * - Such a URL to a file is an `href`, as it is written. So is one whose path starts with `//`, which as a route would
 *   be a link to another host.
 * - Any other link is the caller's to decide, and the answer is `undefined`.
 *
 * @param url - The link's URL: a path, or an absolute URL.
 * @param options - The site's hosts, Drupal's base path and the file resolver.
 * @returns The route or the `href`, or `undefined` for any other link.
 *
 * @example @lang js
 * resolveSiteLink('https://cms.example.com/about?tab=1', { hosts: ['cms.example.com'] })
 * // { to: '/about?tab=1' }
 *
 * resolveSiteLink('/sites/default/files/guide.pdf', { fileUrl: (url) => `https://cms.example.com${url}` })
 * // { href: 'https://cms.example.com/sites/default/files/guide.pdf' }
 */
export function resolveSiteLink(url: string, { hosts = [], basePath, fileUrl }: DruxtSiteLinkOptions): DruxtSiteLink | undefined {
  if (!url) return undefined
  const absolute = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)
  if (!absolute) {
    if (!url.startsWith('/')) return undefined
    const path = url.split(/[?#]/)[0]!
    return isFilePath(path, basePath) ? { href: fileUrl ? fileUrl(url) : url } : undefined
  }
  const target = parseUrl(url)
  if (!target || !/^https?:$/.test(target.protocol) || !hosts.some((host) => !!host && host === target.host)) return undefined
  if (isFilePath(target.pathname, basePath) || target.pathname.startsWith('//')) return { href: url }
  return { to: `${target.pathname}${target.search}${target.hash}` }
}

// A comment, a self-closed tag, an element whose content is text (its tag, then its name and the content), or any other
// tag. A quoted value is read whole, so a `>` inside one does not end the tag. Text between tags is not part of one, so
// words in it that look like an attribute are left alone. A comment or a text element with no end runs to the end of the
// markup.
//
// - HTML closes a comment at `-->` and at `--!>`. It reads `<!-->` and `<!--->` as whole comments.
// - A self-closed `<script/>` or `<style/>` has no text in an SVG. HTML gives it text, but there it is a mistake in the
//   markup. Reading it as closed in both keeps the files after an SVG's.
// - A `<textarea/>` is read as HTML reads it, open, with text up to `</textarea>`. SVG has no text area.
const MARKUP = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(?!textarea[\s/>])[a-z](?:[^<>"']|"[^"]*"|'[^']*')*\/>|(<(script|style|textarea)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(?=<\/\2[\s/>]|$)|<[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>/gi

// An attribute and its value, from the space before it. The value runs to the quote that opened it, so a file name may
// hold the other quote, and words in the value that look like an attribute are not read as one.
const ATTRIBUTE = /(\s([^\s"'<>/=]+)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*))/g

// An attribute's value that is a path in Drupal's files: the public files, under a site directory, or the private files.
const FILE_VALUE = /^\/(?:sites\/[^/\s]+\/files|system\/files)\//i

/**
 * Resolves the file URLs inside markup, such as an editor's inline image in a text field's processed HTML.
 *
 * Each `src` and `href` of a tag whose value is a path under `/sites/<site>/files/` or `/system/files/` goes through
 * `resolve`, quoted or not.
 * `resolve` is, for example, `resolveFileUrl()` with the site's options.
 *
 * The rest of the markup is left byte for byte, so the server and the browser render the same. That includes comments,
 * and the text of a `<script>`, `<style>` or `<textarea>`.
 *
 * @param html - The markup.
 * @param resolve - What a file path becomes.
 * @returns The markup with its file URLs resolved.
 *
 * @example @lang js
 * resolveFileUrlsInHtml('<img src="/sites/default/files/a.png">', (url) => resolveFileUrl(url, { baseUrl }).url)
 * // '<img src="https://drupal.example.com/sites/default/files/a.png">'
 */
export function resolveFileUrlsInHtml(html: string, resolve: (url: string) => string): string {
  const resolveTag = (tag: string): string => tag.replace(ATTRIBUTE, (attribute: string, lead: string, name: string, double?: string, single?: string, bare?: string) => {
    const value = double ?? single ?? bare
    if (value === undefined || !/^(?:src|href)$/i.test(name) || !FILE_VALUE.test(value)) return attribute
    const resolved = resolve(value)
    // A value written with no quotes stays so, unless what it became needs them. An empty one does: without quotes,
    // the next attribute would be read as the value.
    if (bare !== undefined) return !resolved || /[\s"'=<>`]/.test(resolved) ? `${lead}"${resolved.replace(/"/g, '&quot;')}"` : `${lead}${resolved}`
    // What it became may hold the quote the value is in, which would end the value there.
    return double === undefined ? `${lead}'${resolved.replace(/'/g, '&#39;')}'` : `${lead}"${resolved.replace(/"/g, '&quot;')}"`
  })
  return html.replace(MARKUP, (match: string, textTag?: string, _name?: string, text?: string) => {
    if (match.startsWith('<!--')) return match
    return textTag === undefined ? resolveTag(match) : `${resolveTag(textTag)}${text}`
  })
}
