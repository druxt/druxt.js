import { digest } from 'ohash'

/** Drupal's answer to a token request. */
export interface Redeemed {
  status: number
  ok: boolean
  data: Record<string, unknown>
  /** When Drupal answered, in milliseconds. A token's `expires_in` counts from then. */
  at: number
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

// How long a redeemed refresh token's answer is kept, from when Drupal gave it, for a refresh that was sent before
// the browser had the new one.
const REDEEMED_FOR = 10_000

// The refresh tokens being redeemed or just redeemed, by a digest, with Drupal's answer. Kept in this process only: with
// several processes, two refreshes that reach different ones are not joined.
const redeeming = new Map<string, Redeeming>()

/** The digests of the tokens that are set. */
const digests = (tokens: Array<string | undefined>): Set<string> => new Set(tokens.flatMap((token) => token ? [digest(token)] : []))

/**
 * Redeems a refresh token once, for every request that asks within a short time.
 *
 * Drupal takes a refresh token once. Two requests with one token would otherwise get one new session and one refusal,
 * and the refusal would clear the cookies the other had set.
 *
 * A request joins one that Drupal has not answered yet, however long that takes. The answer is then kept for ten
 * seconds when it decided the token: a new session, or a refusal with a 400 or a 401. Any other answer redeemed
 * nothing, such as a 503, and so does a request that never reached Drupal. Neither is kept, and the next request asks
 * again. `forgetRedeemed()` drops an answer sooner, when the session it is for ends.
 *
 * @param key - A digest that names the Drupal, the Consumer and the refresh token. For tokens the browser holds, it names
 *   the browser's Drupal session too.
 * @param redeem - Asks Drupal. It is not called for a request that is given another's answer.
 * @param tokens - The tokens that name the browser's session: its refresh token, and its logout token when it has one.
 */
export const redeemOnce = (key: string, redeem: () => Promise<Redeemed>, tokens: Array<string | undefined>): Promise<Redeemed> => {
  const now = Date.now()
  for (const [held, { settled }] of redeeming) {
    if (settled !== undefined && now - settled > REDEEMED_FOR) redeeming.delete(held)
  }
  const held = redeeming.get(key)
  if (held) return held.answer
  const answer = redeem()
  const entry: Redeeming = { answer, names: digests(tokens) }
  redeeming.set(key, entry)
  const forget = () => {
    if (redeeming.get(key) === entry) redeeming.delete(key)
  }
  answer.then((redeemed) => {
    entry.refused = redeemed.status === 400 || redeemed.status === 401
    if (!redeemed.ok && !entry.refused) return forget()
    entry.settled = Date.now()
    if (typeof redeemed.data.refresh_token === 'string') entry.names.add(digest(redeemed.data.refresh_token))
  }, forget)
  return answer
}

/**
 * Forgets the answers for a browser's session that ends, so a request that repeats a spent refresh token is not given the
 * tokens of a sign-in that is over. Drupal is asked again, and refuses it.
 *
 * Each refresh gives a new refresh token, so the answers are followed from the newest token back to the older ones. One
 * that Drupal has not given yet is forgotten too: who waits for it still gets it, and nobody joins it. A refusal is kept,
 * as it has no tokens.
 *
 * @param tokens - The tokens that name the session: its refresh token, or its logout token.
 */
export const forgetRedeemed = (...tokens: Array<string | undefined>): void => {
  const names = digests(tokens)
  for (let size = -1; size !== names.size;) {
    size = names.size
    for (const [key, held] of redeeming) {
      if (held.refused || ![...held.names].some((name) => names.has(name))) continue
      redeeming.delete(key)
      for (const name of held.names) names.add(name)
    }
  }
}
