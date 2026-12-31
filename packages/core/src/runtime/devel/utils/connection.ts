import type { DruxtClient, UserInfo } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'
import type { DruxtDevtoolsBlock } from '../types'

// Where a path or a host with no scheme is read from.
const BASE = 'https://druxt.invalid'
const NO_ADDRESS = 'not a web address'

/**
 * A URL as the tools list it. Its user name and password are left out.
 *
 * It is parsed as a browser parses it, so `//name:password@host` and a URL after a space have theirs left out too.
 * Text that is no web address could hold them anywhere, so it isn't shown.
 *
 * @param given - The URL, as the site set it.
 */
export const shownUrl = (given: string | undefined): string => {
  if (!given) return 'not set'
  try {
    const url = new URL(given, BASE)
    if (!/^https?:$/.test(url.protocol)) return NO_ADDRESS
    // A path keeps its `@`. In a host with no scheme, it ends a user name.
    if (url.origin === BASE && !given.trim().startsWith('/') && given.includes('@')) return NO_ADDRESS
    if (!url.username && !url.password) return given
    url.username = ''
    url.password = ''
    return trimEndSlashes(/^\s*[\\/]/.test(given) ? url.href.slice(url.protocol.length) : url.href)
  } catch {
    return NO_ADDRESS
  }
}

/** What the app knows that its client doesn't. */
interface ConnectionApp {
  /** The `druxt.siteUrl` option. */
  siteUrl?: string
  /** The signed-in user, as the app's state holds it. */
  user?: unknown
}

/**
 * The development tools' Connection section: how the browser reaches Drupal, and who is signed in.
 *
 * It never lists a token, a secret or another credential.
 *
 * @param client - The app's client, in the browser.
 * @param app - The site's URL and the user in the app's state.
 */
export const connectionBlocks = (client: DruxtClient, { siteUrl, user }: ConnectionApp): DruxtDevtoolsBlock[] => {
  const { options, auth } = client
  const onServer = !!auth?.session
  const connection = {
    'baseUrl': shownUrl(options.baseUrl),
    'siteUrl': shownUrl(siteUrl),
    'JSON:API endpoint': options.endpoint,
    'proxy.api': options.proxy?.api ? 'on' : 'off',
    ...(auth ? { 'tokens kept in': onServer ? 'the site\'s server' : 'the browser' } : {}),
  }
  if (!auth) {
    return [
      { type: 'pairs', title: 'Connection', items: connection },
      { type: 'pairs', title: 'Visitor', items: { 'sign-in': 'off: druxt.auth is not set' } },
    ]
  }
  // The state can still hold the user of a session that ended.
  const signedIn = auth.loggedIn
  const info = (user || {}) as Partial<UserInfo>
  return [
    { type: 'pairs', title: 'Connection', items: connection },
    {
      type: 'pairs',
      title: 'Visitor',
      items: {
        'signed in': signedIn,
        ...(signedIn ? { name: info.name || info.preferred_username || 'not read yet', id: info.sub || 'not read yet' } : {}),
        'mode': onServer ? 'session cookies' : 'tokens in the browser',
      },
    },
  ]
}
