import { useRequestURL, useRuntimeConfig } from '#imports'
import type { DruxtPrivateConfig } from '../types'

/**
 * Gets the hosts the site's own pages are served at, as the router reads them for the canonical link.
 *
 * - The host of `druxt.siteUrl`, when that is set.
 * - The host the page was asked for at. On the server that is the request's own host, which a visitor cannot name for
 *   another. A front proxy's `X-Forwarded-Host` counts only with the private `druxt.proxy.trustForwarded`, because any
 *   client can send that header.
 *
 * In the browser the second is the page's own host, and the private config is not read.
 *
 * @param server - Whether this is the server render: `import.meta.server`.
 * @param siteUrl - `druxt.siteUrl`, as the caller read it.
 * @returns The hosts, each with its port when it has one.
 */
export const siteHosts = (server: boolean, siteUrl?: string): string[] => {
  // The private config is read on the server only. The browser has no `druxt` key in it, and Nuxt warns when one is
  // read there.
  const trust = server && (useRuntimeConfig().druxt as Partial<DruxtPrivateConfig> | undefined)?.proxy?.trustForwarded === true
  let site: string | undefined
  try {
    site = siteUrl ? new URL(siteUrl).host : undefined
  } catch {
    site = undefined
  }
  return [...new Set([site, useRequestURL({ xForwardedHost: trust }).host])].filter((host): host is string => !!host)
}
