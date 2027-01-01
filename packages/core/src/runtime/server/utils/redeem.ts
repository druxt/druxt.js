import type { EventHandler, H3Event } from 'h3'
import { digest } from 'ohash'

/** Drupal's answer to a token request. */
export interface Redeemed {
  status: number
  ok: boolean
  data: Record<string, unknown>
  /** When Drupal answered, in milliseconds. A token's `expires_in` counts from then. */
  at: number
  /** What a server render's request failed with, for the renders that share its answer. */
  error?: unknown
}

/** What a refresh token is redeemed with, which names the refresh. */
export interface Redemption {
  /** Drupal's base URL. */
  baseUrl: string
  /** The Consumer that issued the tokens. */
  clientId: string
  /** The refresh token. */
  refreshToken: string | undefined
  /** The browser's logout token, when the browser holds the tokens beside a Drupal session. */
  logoutToken: string | undefined
  /** The browser's access token, when the browser holds the tokens with no Drupal session beside them. */
  accessToken?: string
}

/** A refresh token being redeemed, or just redeemed. */
interface Redeeming {
  answer: Promise<Redeemed>
  /** When Drupal answered. Unset until it does. */
  settled?: number
  /** Whether Drupal refused the token, so the answer has no tokens. */
  refused?: boolean
  /** Digests of the tokens that name the browser's session: the ones it was sent with, and the refresh token answered. */
  names: Set<string>
}

// How long a redeemed refresh token's answer is given to the token route, from when Drupal gave it, for a refresh that
// was sent before the browser had the new one.
const REDEEMED_FOR = 10_000

/**
 * How long a server render is given that answer.
 *
 * Tabs that load one address reach the site one after another in Chromium: each load waits for the one before, and is
 * then sent with the cookies from when it was asked for. So the last of them is as late as the others take together. With
 * five tabs, 30 seconds allows each page more than seven.
 */
export const REDEEMED_FOR_RENDERS = 30_000

// How long the server knows that a refresh token was spent, or that its session has ended. It is longer than an answer is
// given for, so a load that is later still leaves the newer session's cookies alone.
const REMEMBERED_FOR = 60_000

// The refresh tokens being redeemed or just redeemed, by a digest, with Drupal's answer. Kept in this process only: with
// several processes, two refreshes that reach different ones are not joined.
const redeeming = new Map<string, Redeeming>()

// The sessions that have ended, by a digest of each token that named one, with when. Each is kept for a minute, and in
// this process only.
const over = new Map<string, number>()

// The digests of the sessions that a request is ending. The browser has those sessions until the request is answered.
const ending = new WeakMap<H3Event, Set<string>>()

/** The digest a refresh is held under. */
const keyOf = ({ baseUrl, clientId, refreshToken, logoutToken, accessToken }: Redemption): string => digest(JSON.stringify([baseUrl, clientId, refreshToken, logoutToken, accessToken]))

/** The refresh of a token that Drupal took, which has its answer. Undefined once its session has ended. */
const redeemedOf = (of: Redemption): Redeeming | undefined => {
  const held = redeeming.get(keyOf(of))
  return held?.settled !== undefined && !held.refused && Date.now() - held.settled <= REMEMBERED_FOR ? held : undefined
}

/** The digests of the tokens that are set. */
const digests = (tokens: Array<string | undefined>): Set<string> => new Set(tokens.flatMap((token) => token ? [digest(token)] : []))

/**
 * Redeems a refresh token once, for every request that asks within a short time.
 *
 * Drupal takes a refresh token once. Two requests with one token would otherwise get one new session and one refusal,
 * and the refusal would clear the cookies the other had set.
 *
 * The token route and the server renders both redeem here, so a page load and a save share one answer too.
 *
 * A request joins one that Drupal has not answered yet, however long that takes. The answer is then kept when it decided
 * the token: a new session, or a refusal with a 400 or a 401. Any other answer redeemed nothing, such as a 503, and so
 * does a request that never reached Drupal. Neither is kept, and the next request asks again. `forgetRedeemed()` drops
 * an answer sooner, when the session it is for ends.
 *
 * When the session was refreshed again since, the kept answer is the newest one.
 *
 * @param of - The refresh token, and what it is redeemed with.
 * @param redeem - Asks Drupal. It is not called for a request that is given another's answer.
 * @param keptFor - How long a kept answer is given for, in milliseconds.
 */
export const redeemOnce = (of: Redemption, redeem: () => Promise<Redeemed>, keptFor = REDEEMED_FOR): Promise<Redeemed> => {
  const now = Date.now()
  for (const [held, { settled }] of redeeming) {
    if (settled !== undefined && now - settled > REMEMBERED_FOR) redeeming.delete(held)
  }
  const key = keyOf(of)
  const held = redeeming.get(key)
  if (held && held.settled === undefined) return held.answer
  if (held && now - held.settled! <= keptFor) return newest(of, held, keptFor)
  const answer = redeem()
  const entry: Redeeming = { answer, names: new Set([...held?.names || [], ...digests([of.refreshToken, of.logoutToken])]) }
  redeeming.set(key, entry)
  // A token that Drupal took before is known as spent, whatever Drupal says of it now.
  const spent = held && !held.refused ? held : undefined
  const forget = () => {
    if (redeeming.get(key) !== entry) return
    if (spent) redeeming.set(key, spent)
    else redeeming.delete(key)
  }
  answer.then((redeemed) => {
    entry.refused = redeemed.status === 400 || redeemed.status === 401
    if (!redeemed.ok && (spent || !entry.refused)) return forget()
    entry.settled = Date.now()
    if (typeof redeemed.data.refresh_token === 'string') entry.names.add(digest(redeemed.data.refresh_token))
  }, forget)
  return answer
}

/** The newest answer kept for a session: the one for its last refresh, when its refresh tokens were all redeemed here. */
const newest = async (of: Redemption, held: Redeeming, keptFor: number): Promise<Redeemed> => {
  const seen = new Set([held])
  for (;;) {
    const answer = await held.answer
    const { refresh_token: refreshToken, access_token: accessToken } = answer.data
    const next = typeof refreshToken === 'string' ? redeemedOf({ ...of, refreshToken, accessToken: of.accessToken && String(accessToken) }) : undefined
    if (!next || seen.has(next) || Date.now() - next.settled! > keptFor) return answer
    seen.add(held = next)
  }
}

/**
 * Whether a refresh token was spent on a newer session, which the server has not seen end.
 *
 * A request that waits for long can still send it. Drupal's refusal then says nothing of the newer session, whose cookies
 * the browser has by now.
 *
 * @param of - The refresh token, and what it is redeemed with.
 */
export const replaced = (of: Redemption): boolean => !!redeemedOf(of)

/**
 * The seconds an answer's access token has left. Undefined for one with no expiry.
 *
 * @param answer - Drupal's answer, which can be a kept one.
 */
export const secondsLeft = ({ data, at }: Redeemed): number | undefined =>
  data.expires_in == null ? undefined : Math.max(0, Number(data.expires_in) - Math.floor((Date.now() - at) / 1000))

/**
 * Forgets the answers for a browser's session that ends, so a request that repeats a spent refresh token is not given the
 * tokens of a sign-in that is over. Drupal is asked again, and refuses it.
 *
 * Each refresh gives a new refresh token, so the answers are followed from the newest token back to the older ones. One
 * that Drupal has not given yet is forgotten too: who waits for it still gets it, and nobody joins it. A refusal is kept,
 * as it has no tokens.
 *
 * Once the request is answered, `sessionOver()` knows the tokens as those of a session that has ended.
 *
 * @param event - The request that ends the session. Its route is one of `endsSessions()`, or `settleEnded()` is called
 *   once it has its answer.
 * @param tokens - The tokens that name the session: its refresh token, or its logout token.
 */
export const forgetRedeemed = (event: H3Event, ...tokens: Array<string | undefined>): void => {
  const names = digests(tokens)
  for (let size = -1; size !== names.size;) {
    size = names.size
    for (const [key, held] of redeeming) {
      if (held.refused || ![...held.names].some((name) => names.has(name))) continue
      redeeming.delete(key)
      for (const name of held.names) names.add(name)
    }
  }
  ending.set(event, new Set([...ending.get(event) || [], ...names]))
}

/**
 * Says that the sessions a request has ended are over, once the request has its answer.
 *
 * @param event - The request, as `forgetRedeemed()` had it.
 */
export const settleEnded = (event: H3Event): void => {
  const now = Date.now()
  for (const [name, at] of over) {
    if (now - at > REMEMBERED_FOR) over.delete(name)
  }
  for (const name of ending.get(event) || []) over.set(name, now)
}

/**
 * Wraps a route that can end a browser's session, so the session is over once the route has its answer.
 *
 * A sign-in ends the session before it as it asks Drupal. Until it answers, the browser still has that session's
 * cookies, and a refresh of it goes on as any other.
 *
 * @param route - The route.
 */
export const endsSessions = <T>(route: (event: H3Event) => Promise<T>): EventHandler => (event) => route(event).finally(() => settleEnded(event))

/**
 * Whether the session that a request names has ended in the last minute.
 *
 * A browser can send a refresh before its session ends, and the site can read it after. By then the browser can have a
 * newer session, whose cookies the request does not show.
 *
 * @param token - The token that names the session: its refresh token, or its logout token.
 */
export const sessionOver = (token: string | undefined): boolean =>
  !!token && Date.now() - (over.get(digest(token)) ?? -Infinity) <= REMEMBERED_FOR
