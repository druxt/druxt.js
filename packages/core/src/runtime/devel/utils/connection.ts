import type { DruxtClient, UserInfo } from '@druxt/client'
import type { DruxtDevtoolsBlock } from '../types'

// A URL's user name and password, between its scheme and its host.
const USER_INFO = /^([a-z][a-z\d+.-]*:\/\/)[^/?#]*@/i

/** A URL as the tools list it. Its user name and password are left out. */
const shownUrl = (url: string | undefined): string => (url || '').replace(USER_INFO, '$1') || 'not set'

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
