import { getResponseHeader, removeResponseHeader, setResponseHeader } from 'h3'
import type { H3Event } from 'h3'
import { AUTH_STORAGE_KEYS } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'
import { opensDrupalSession } from '../../utils/session'
import type { DruxtRenderSession } from '../../types'
import { DRUPAL_LOGOUT_COOKIE, besideRefreshes, endSession, passDrupalSession, watchDrupalSession } from './drupalSession'
import { REDEEMED_FOR_RENDERS, redeemOnce, replaced, secondsLeft, sessionOver, settleEnded } from './redeem'
import type { Redeemed } from './redeem'
import { holdsSession, sessionConfig, sessionCookie } from './session'

/** What a request that the client made failed with. */
type Failure = Error & { response?: { status?: number, data?: unknown } }

/**
 * Makes a render's own token request, as an answer the token route can share.
 *
 * @param start - The client's request.
 * @returns Drupal's answer. A request with no answer rejects, as the client's does.
 */
const ask = async (start: () => Promise<unknown>): Promise<Redeemed> => {
  try {
    return { status: 200, ok: true, data: await start() as Record<string, unknown>, at: Date.now() }
  } catch (error) {
    const { status, data } = (error as Failure).response || {}
    if (!status) throw error
    // An answer that is no failure by its status, such as a redirect, is a failed one here as it is in the route.
    return { status: status < 400 ? 502 : status, ok: false, data: (data && typeof data === 'object' ? data : {}) as Record<string, unknown>, at: Date.now(), error }
  }
}

/**
 * What a server render refreshes the browser's session with.
 *
 * It redeems the refresh token where the token route does, so the two share Drupal's one answer. It ends a refused session
 * as that route does too. It covers this server process only.
 *
 * @param event - The render's request.
 */
export const renderSession = (event: H3Event): DruxtRenderSession => {
  const session = holdsSession(event)
  const { baseUrl, auth } = sessionConfig(event)
  // The token route refreshes tokens the browser holds under its logout token, so the render does too.
  const beside = !session && opensDrupalSession(auth)
  const logoutToken = beside ? sessionCookie(event, DRUPAL_LOGOUT_COOKIE) : undefined
  // With neither, nothing but the tokens tells the browser from another. A request must then have both of them.
  const accessToken = session || logoutToken ? undefined : sessionCookie(event, AUTH_STORAGE_KEYS.accessToken)
  const ended = () => sessionOver(session ? sessionCookie(event, AUTH_STORAGE_KEYS.refreshToken) : logoutToken)
  // Whether the browser's cookies are no longer this render's to change.
  let passed = ended()

  return {
    async refresh<T>(clientId: string, refreshToken: string, start: () => Promise<T>): Promise<T> {
      const redemption = { baseUrl: trimEndSlashes(baseUrl), clientId, refreshToken, logoutToken, accessToken }
      const watched = logoutToken && !passed ? watchDrupalSession(event) : undefined
      const asked = redeemOnce(redemption, async () => {
        const answer = await ask(start)
        if (logoutToken && answer.ok) passDrupalSession(event)
        return answer
      }, REDEEMED_FOR_RENDERS)
      const others = logoutToken ? besideRefreshes(event, asked) : undefined
      try {
        const answer = await asked
        if (answer.ok && typeof answer.data.access_token === 'string') return { ...answer.data, expires_in: secondsLeft(answer) } as T
        if (answer.status === 400 || answer.status === 401) {
          // Another tab's refresh can still keep the sign-in, as the token route has it.
          await others?.()
          if (replaced(redemption) || (watched && !watched())) passed = true
        }
        throw answer.error || Object.assign(new Error('Drupal did not refresh the session.'), { response: { status: answer.status, data: answer.data } })
      } finally {
        watched?.()
      }
    },
    passed: () => passed || ended(),
    async end(over) {
      // The page's own cookies, which are kept when the session's are not this page's to clear.
      const own = getResponseHeader(event, 'set-cookie')
      await endSession(event)
      const newer = over() || ended()
      if (newer && !event.node.res.headersSent) {
        removeResponseHeader(event, 'set-cookie')
        if (own) setResponseHeader(event, 'set-cookie', own as string[])
      }
      settleEnded(event)
      return newer
    },
  }
}
