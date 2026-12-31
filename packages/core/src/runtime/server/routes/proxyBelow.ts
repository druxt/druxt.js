import { defineEventHandler } from 'h3'
import { proxyRequest } from './proxy'

/**
 * The proxy to Drupal, as a middleware below a proxied path the server's router cannot hold.
 *
 * A language prefix can have a character the router reads as its own syntax: a `?`, or a `:` or a `*` at the start.
 * The proxy's route is never found under such a prefix, so the module mounts this handler below the path.
 *
 * It answers a request the proxy takes, as the route does. Any other request is passed on, for the site to answer.
 */
export default defineEventHandler((event) => proxyRequest(event, true))
