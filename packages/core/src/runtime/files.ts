import { useRuntimeConfig } from '#imports'
import { resolveFileUrl, resolveSiteLink } from '@druxt/core/files'
import type { DruxtFileUrl, DruxtSiteLink } from '@druxt/core/files'
import type { DruxtPublicConfig } from './types'
import { siteHosts } from './utils/site-hosts'

/**
 * Gets the function that resolves a Drupal file's URL for the site, as the default output does. An image's
 * `uri.url` is one such URL.
 *
 * - With `proxy.files`, the URL is on the site.
 * - Otherwise it is absolute, on `druxt.filesUrl` or `druxt.baseUrl`.
 * - On a static build it is absolute, unless `druxt.static.files` keeps a public file on the site.
 *
 * Call it in `setup()`.
 *
 * @returns The resolver. It gives the URL, and whether the URL was rewritten.
 *
 * @example @lang ts
 * const fileUrl = useDruxtFileUrl()
 * const { url } = fileUrl('/sites/default/files/logo.png')
 */
export function useDruxtFileUrl(): (url: string) => DruxtFileUrl {
  const runtimeConfig = useRuntimeConfig()
  const config = runtimeConfig.public.druxt as unknown as DruxtPublicConfig
  // The path Drupal is served under, which Drupal writes into its file URLs. With Drupal's address left out of the
  // pages, a page's `baseUrl` is that path alone.
  let basePath: string | undefined
  try {
    basePath = config.baseUrl ? new URL(config.baseUrl, 'http://druxt.invalid').pathname : undefined
  } catch {
    basePath = undefined
  }
  const options = {
    // When Drupal's address is left out of the pages, no file URL is made on it, on the server or in the browser.
    baseUrl: config.baseUrlHidden ? '' : config.baseUrl,
    basePath,
    filesUrl: config.filesUrl || undefined,
    proxyFiles: config.proxy?.files,
    static: !!config.staticBuild,
    staticFiles: !!config.staticFiles,
    appBaseURL: runtimeConfig.app.baseURL,
  }
  return (url) => resolveFileUrl(url, options)
}

/**
 * Gets the function that tells a Drupal file, and a URL on one of the site's own hosts, from any other link.
 *
 * A link field and a menu link both ask it before their own rules, so the two agree:
 *
 * - A path to a Drupal file is an `href` to where the site serves Drupal's files, as `useDruxtFileUrl()` gives it.
 * - An absolute URL on Drupal's host, or on one of the site's own, is a route of the site. The site's own are the
 *   host of `druxt.siteUrl` and the host the page was asked for at. Behind a front proxy, the forwarded host counts
 *   with `druxt.proxy.trustForwarded`, as it does for the router's canonical link.
 * - Any other link is `undefined`.
 *
 * When Drupal's address is left out of the pages, a URL on Drupal's host is not told from any other.
 *
 * Call it in `setup()`.
 *
 * @returns The function.
 *
 * @example @lang ts
 * const siteLink = useDruxtSiteLink()
 * siteLink('/sites/default/files/guide.pdf') // { href: 'https://drupal.example.com/sites/default/files/guide.pdf' }
 */
export function useDruxtSiteLink(): (url: string) => DruxtSiteLink | undefined {
  const config = useRuntimeConfig().public.druxt as unknown as DruxtPublicConfig
  const fileUrl = useDruxtFileUrl()
  let drupal: URL | undefined
  let basePath: string | undefined
  try {
    // The path Drupal is served under is read apart from its host. With Drupal's address hidden, a page is given that
    // path alone, such as `/drupal`, and a file under it is still one of Drupal's.
    basePath = config.baseUrl ? new URL(config.baseUrl, 'http://druxt.invalid').pathname : undefined
    drupal = config.baseUrl && !config.baseUrlHidden ? new URL(config.baseUrl) : undefined
  } catch {
    drupal = undefined
  }
  const options = { hosts: [drupal?.host, ...siteHosts(!!import.meta.server, config.siteUrl)], basePath, fileUrl: (url: string) => fileUrl(url).url }
  return (url) => resolveSiteLink(url, options)
}
