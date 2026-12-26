import { useRequestURL, useRuntimeConfig } from '#imports'
import type { DruxtPrivateConfig } from '@druxt/core/types'

/**
 * Gets the origin the page was asked for at, for a canonical link when `druxt.siteUrl` is not set.
 *
 * On the server it is the request's own host and protocol, which a visitor cannot name for another. The
 * `X-Forwarded-Host` and `X-Forwarded-Proto` headers count only with the private `druxt.proxy.trustForwarded`. That
 * setting is for a front proxy that sets the headers, because any client can send them.
 *
 * In the browser it is the page's own origin, and the private config is not read.
 *
 * @param server - Whether this is the server render: `import.meta.server`.
 * @returns The origin.
 */
export const requestOrigin = (server: boolean): string => {
  // The private config is read on the server only. The browser has no `druxt` key in it, and Nuxt warns when one is
  // read there.
  const trust = server && (useRuntimeConfig().druxt as Partial<DruxtPrivateConfig> | undefined)?.proxy?.trustForwarded === true
  return useRequestURL({ xForwardedHost: trust, xForwardedProto: trust }).origin
}
