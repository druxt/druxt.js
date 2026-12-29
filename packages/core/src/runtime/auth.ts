import { computed, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { DruxtPublicAuthOptions, UserInfo } from '@druxt/client'
import { DRUXT_API_BASE, trimEndSlashes } from '@druxt/core/routes'
import { navigateTo, reloadNuxtApp, useNuxtApp, useRouter, useRuntimeConfig, useState } from '#imports'
import { useDruxtStore } from './store'
import type { DruxtAuthAddressOptions, DruxtAuthSessionOptions } from './types'
import { opensDrupalSession } from './utils/session'
import { sitePath } from './utils/site-path'

/** The session storage key that holds a sign-in's state, verifier and redirect while the visitor is at Drupal. */
const STATE = 'druxt.auth.flow'

/**
 * The name of the error `handleCallback()` throws for a callback it refuses.
 *
 * A callback is refused when this browser did not start it, or already took it.
 */
export const DRUXT_AUTH_CALLBACK_REFUSED = 'DruxtAuthCallbackRefused'

/**
 * The name of the error `handleCallback()` throws when Drupal refused the sign-in at its authorize step.
 *
 * Drupal sends the visitor back with an `error` in place of a code, as when their role may not grant codes. The error's
 * `error` is Drupal's, such as `access_denied`. Its message ends with Drupal's reason, which is for the developer:
 * Drupal can say that the user denied the request when their role was refused.
 *
 * @example @lang ts
 * try {
 *   await useDruxtAuth().handleCallback(useRoute().query)
 * } catch (error) {
 *   if ((error as Error).name === DRUXT_AUTH_SIGN_IN_REFUSED) failed.value = 'Drupal refused the sign-in.'
 * }
 */
export const DRUXT_AUTH_SIGN_IN_REFUSED = 'DruxtAuthSignInRefused'

/**
 * The name of the error `loginWithPassword()` and `loginWithDrupal()` reject with while the visitor is signed in.
 *
 * Nothing was sent, and the session and `user` are as they were. Sign out first to sign in as someone else.
 *
 * @example @lang ts
 * try {
 *   await useDruxtAuth().loginWithPassword({ username, password })
 * } catch (error) {
 *   if ((error as Error).name !== DRUXT_AUTH_SIGNED_IN) throw error
 * }
 */
export const DRUXT_AUTH_SIGNED_IN = 'DruxtAuthSignedIn'

/**
 * Marks a sign-in's failure when Drupal refused it for a session already open in the browser.
 *
 * The site's server answers that refusal with the error `session_in_use`. The failure then has `sessionInUse` set, as
 * druxt-auth 0.x's had, so a form tells it from a wrong password by the flag and never by the message.
 *
 * @param error - What the sign-in rejected with.
 * @returns The same error.
 */
const flagSessionInUse = (error: unknown): unknown => {
  const refusal = (error as { response?: { data?: { error?: unknown } } } | undefined)?.response?.data?.error
  if (refusal === 'session_in_use') (error as { sessionInUse?: boolean }).sessionInUse = true
  return error
}

/** What a sign-in at Drupal keeps in session storage, for the callback page to finish it. */
interface Flow {
  state?: string
  verifier?: string
  redirect?: string
  redirectUri?: string
  /** Whether the site's server opened a Drupal session for this sign-in. A sign-in that fails then ends it. */
  session?: boolean
}

/** What `useDruxtAuth()` returns. */
export interface DruxtAuthComposable {
  /** Whether the visitor is signed in. */
  loggedIn: ComputedRef<boolean>
  /**
   * The signed-in user, or null when there is none or it has not been fetched. It is null once the session has ended.
   *
   * It is the user as this page last read them. When another tab signs in as someone else, `fetchUser()` or a reload
   * gives the new user. The browser can't tell that sign-in from another tab's refresh, which keeps the user.
   */
  user: Ref<UserInfo | null>
  /** Whether the password grant is offered. */
  password: boolean
  /** Whether the password reset is offered, with `auth.passwordReset`. */
  passwordReset: boolean
  /** Whether a username and password sign in through the authorization code grant, with `auth.credentials`. */
  credentials: boolean
  /**
   * Fetches the signed-in user.
   *
   * It also sets `user`. `user` holds null for no user, as Nuxt state does. A read that fails while the session goes
   * on leaves `user` as it was. So does one whose session was replaced while it ran.
   *
   * @returns The user, or undefined when signed out, when the user could not be fetched, or when the session ended first.
   */
  fetchUser(): Promise<UserInfo | undefined>
  /**
   * Signs in with the password grant, then reloads the app on `redirect`, or on `auth.home` when none is given.
   *
   * Rejects with `DRUXT_AUTH_SIGNED_IN` while signed in. With `auth.passwordSession`, a Drupal session already open
   * in the browser that the site did not open refuses the sign-in, and the error has `sessionInUse` set.
   */
  loginWithPassword(credentials: { username: string, password: string }, redirect?: string): Promise<void>
  /**
   * Sends the visitor to Drupal's sign-in. Drupal sends them back through the callback page.
   *
   * With `auth.passwordSession` or `auth.credentials`, a Drupal session the site still has open is closed first.
   *
   * Rejects with `DRUXT_AUTH_SIGNED_IN` while signed in.
   */
  loginWithDrupal(redirect?: string): Promise<void>
  /**
   * Signs in with a username and password through the authorization code grant, with `auth.credentials`.
   *
   * The site's server opens a Drupal session for the credentials. The visitor then takes Drupal's authorize step on
   * the site's own origin, through the proxy, and comes back through the callback page. A Consumer that authorizes
   * automatically shows them no page of Drupal's. It needs no password grant and no secret.
   *
   * Rejects with `DRUXT_AUTH_SIGNED_IN` while signed in, and with the site's answer when Drupal refuses the
   * credentials. A Drupal session already open in the browser that the site did not open refuses the sign-in, and
   * the error has `sessionInUse` set.
   */
  loginWithCredentials(credentials: { username: string, password: string }, redirect?: string): Promise<void>
  /**
   * Finishes the authorization code grant from the callback's query.
   *
   * A visitor who is already signed in is sent on, and no code is exchanged. They go to the page the sign-in was
   * for, or to the front page when this browser did not start the callback.
   *
   * Druxt's own callback page calls it. On a callback page of the site's own, the core plugin calls it as the app
   * starts, so the sign-in finishes there too. Such a page calls it itself to show a failure: a call made while one
   * for the same query is running joins it.
   *
   * Drupal can send the visitor back with an `error` and no code, as when their role may not grant codes. For a sign-in
   * this browser started, that rejects with an error named `DRUXT_AUTH_SIGN_IN_REFUSED`. Its message has Drupal's
   * reason, and its `error` is Drupal's. The Drupal session the sign-in opened is ended.
   *
   * @throws An error named `DRUXT_AUTH_CALLBACK_REFUSED` for a callback this browser did not start, or already took.
   * @throws An error named `DRUXT_AUTH_SIGN_IN_REFUSED` when Drupal refused the sign-in at its authorize step.
   *
   * @example @lang ts
   * // app/pages/callback.vue, a callback page of the site's own
   * const failed = ref('')
   * onMounted(() => useDruxtAuth().handleCallback(useRoute().query).catch((error) => { failed.value = error.message }))
   */
  handleCallback(query: { code?: unknown, state?: unknown, error?: unknown, error_description?: unknown }): Promise<void>
  /**
   * Signs out, then reloads the app on `redirect`, or on `auth.logout` when none is given. A Drupal session the site
   * opened with the sign-in is ended too.
   */
  logout(redirect?: string): Promise<void>
  /**
   * Asks Drupal to mail an account its password reset link, through the site's `POST /api/_druxt/auth/password`.
   *
   * It resolves once the site has taken the request, whether or not the account exists: the answer never says which.
   * It rejects when the site could not be asked, or on a site without `auth.passwordReset`.
   *
   * A value with an `@` is looked up as a mail address, and any other as a user name. A Drupal user name may contain
   * `@`, so name the field for those accounts.
   *
   * @example @lang ts
   * await useDruxtAuth().resetPassword('editor@example.com')
   * await useDruxtAuth().resetPassword('editor@example.com', 'name')
   */
  resetPassword(value: string, identifier?: 'mail' | 'name'): Promise<void>
}

/**
 * Druxt auth in a component: the signed-in user and the sign-in flows.
 *
 * Signing in or out empties the Druxt caches and reloads the app. Every module then renders again for the new
 * visitor, on the server.
 *
 * No one signs in while signed in. The sign-ins reject with `DRUXT_AUTH_SIGNED_IN` until the visitor signs out.
 */
export const useDruxtAuth = (): DruxtAuthComposable => {
  const nuxtApp = useNuxtApp()
  const auth = nuxtApp.$druxt.auth
  // The client's auth options. The public config adds the login path, the callback path and the password flag.
  const settings = nuxtApp.$druxt.options.auth as (DruxtPublicAuthOptions & DruxtAuthSessionOptions & DruxtAuthAddressOptions) | undefined
  // Where a sign-in goes with no return address, and where a sign-out goes with no path: nuxt/auth's `redirect.home`
  // and `redirect.logout`.
  const home = settings?.home || '/'
  const signedOutPath = settings?.logout || '/'
  // The site's own server routes, under the app's base URL.
  const site = trimEndSlashes(useRuntimeConfig().app.baseURL || '/')
  const routes = `${site}${DRUXT_API_BASE}`
  const state = useState<UserInfo | null>('druxt-auth-user', () => null)
  // A session can end with no sign-out, such as on a refused refresh. Its user is then no one's, whatever the state
  // still holds.
  const user = computed<UserInfo | null>({
    get: () => (auth?.loggedIn ? state.value : null),
    set: (value) => { state.value = value },
  })
  // The router gives a route's address under the app's `baseURL`. A reload and Drupal's redirect leave the app, so
  // they need that whole address.
  const router = useRouter()

  const requireAuth = () => {
    if (!auth || !settings) throw new Error('[druxt] Auth is not configured: set druxt.auth.')
    return { auth, settings }
  }

  // Signing in again needs signing out first. Nothing is sent, and the session and the user stay as they were.
  const requireSignedOut = () => {
    const configured = requireAuth()
    if (configured.auth.loggedIn) {
      throw Object.assign(new Error('Already signed in: sign out before signing in again.'), { name: DRUXT_AUTH_SIGNED_IN })
    }
    return configured
  }

  const fetchUser = async () => {
    const epoch = auth?.epoch
    // Another client on the same storage, such as another tab, can store another session and move no epoch here.
    const held = auth?.held()
    const answer = auth?.loggedIn ? await auth.getUser().catch(() => undefined) : undefined
    // Once the session it asked for has ended or been replaced, the answer is no one's. Another visitor may have signed in since.
    const fetched = held !== undefined && auth?.epoch === epoch && auth?.heldSince(held) ? answer : undefined
    // The session outlives a read that fails, as when Drupal can't be reached for a moment. Its user is still its user.
    if (fetched || !auth?.loggedIn) user.value = fetched ?? null
    return fetched
  }

  // A failed sign-in leaves the page with no user. It never leaves the user of a session that ended before it.
  const signedOut = (error: unknown): never => {
    if (!auth?.loggedIn) user.value = null
    throw flagSessionInUse(error)
  }

  // Empties the caches. The drafts are closed too, so the next user never sees this one's unsaved edits.
  const forget = () => useDruxtStore(nuxtApp.$pinia).clearCache({ drafts: true })

  // Runs a sign-in or a sign-out, and empties the caches once. They are emptied as the visitor changes, before
  // anything on the page reads as the next one. Emptied later, the page would read it all a second time.
  const changeVisitor = async (change: () => Promise<unknown>): Promise<void> => {
    let emptied = false
    const stop = watch(() => !!auth?.loggedIn, () => {
      emptied = true
      forget()
    }, { flush: 'sync' })
    try {
      await change()
    } finally {
      stop()
    }
    if (!emptied) forget()
  }

  // Reloads the app on a path, after a sign-in or a sign-out.
  const reload = (path: string) => reloadNuxtApp({ path: router.resolve(sitePath(path)).href, force: true })

  // Finishes the authorization code grant from the callback's query.
  const finishCallback = async ({ code, state, error, error_description: description }: { code?: unknown, state?: unknown, error?: unknown, error_description?: unknown }): Promise<void> => {
    const flow = JSON.parse(sessionStorage.getItem(STATE) || '{}') as Flow
    sessionStorage.removeItem(STATE)
    // Signing in again needs signing out first. A visitor already signed in is sent on, and the code is never used.
    if (auth?.loggedIn) {
      await navigateTo(sitePath(flow.state && flow.state === state ? flow.redirect || home : home), { replace: true })
      return
    }
    // The Drupal session the site's server opened for this sign-in ends with it. Left open, it would outlive a sign-in
    // the site reports as failed.
    const endSession = async () => {
      const logoutUrl = auth?.options.logoutUrl
      if (flow.session && logoutUrl) await nuxtApp.$druxt.request(logoutUrl, { method: 'POST', auth: false }).catch(() => undefined)
    }
    // Drupal sent the visitor back with no code, as when their role may not grant codes or they denied the Consumer.
    // The sign-in is this browser's, so it failed, and was not refused as another's.
    if (typeof error === 'string' && flow.state && flow.state === state) {
      await endSession()
      const reason = typeof description === 'string' && description ? description : error
      return signedOut(Object.assign(new Error(`Drupal refused the sign-in: ${reason}`), { name: DRUXT_AUTH_SIGN_IN_REFUSED, error }))
    }
    if (typeof code !== 'string' || !flow.state || flow.state !== state || !flow.verifier || !flow.redirectUri) {
      // An answer to this browser's own sign-in with no code in it has failed that sign-in, so its session ends too.
      if (flow.state && flow.state === state) await endSession()
      // The callback page shows this message to the visitor.
      throw Object.assign(new Error('The sign-in did not come from this site, or was already used.'), { name: DRUXT_AUTH_CALLBACK_REFUSED })
    }
    const { auth: client } = requireAuth()
    const { verifier, redirectUri } = flow
    await changeVisitor(() => client.exchangeCode({ code, verifier, redirectUri })).catch(async (failure: unknown) => {
      await endSession()
      return signedOut(failure)
    })
    await reload(flow.redirect || home)
  }

  return {
    // This is reactive because the cookie storage reads refs.
    loggedIn: computed(() => !!auth?.loggedIn),
    user,
    password: !!settings?.password,
    passwordReset: !!settings?.passwordReset,
    credentials: !!settings?.credentials,
    fetchUser,

    async loginWithPassword(credentials, redirect = home) {
      const { auth } = requireSignedOut()
      await changeVisitor(() => auth.loginWithPassword(credentials)).catch(signedOut)
      // The page is the new user's from here, and reading who they are can take a while. A session that ended with no
      // sign-out leaves its user and its open drafts behind.
      user.value = null
      await fetchUser()
      await reload(redirect)
    },

    // The authorization code grant. The visitor goes to Drupal and comes back through the callback page.
    async loginWithDrupal(redirect = home) {
      const { auth, settings } = requireSignedOut()
      const redirectUri = `${window.location.origin}${router.resolve(settings.callback).href}`
      const { url, state, verifier } = await auth.authorize({ redirectUri })
      // The site may still hold a Drupal session it opened for the last visitor, as after a sign-out Drupal did not
      // answer. It ends here, as the next visitor may be someone else. Its failure keeps no one from signing in.
      if (auth.options.logoutUrl && opensDrupalSession(settings)) {
        await nuxtApp.$druxt.request(auth.options.logoutUrl, { method: 'POST', auth: false }).catch(() => undefined)
      }
      // The flow is stored with nothing to wait for before the visitor leaves. Another sign-in started meanwhile, as by
      // a second form on the page, then never leaves its own flow behind this one's address.
      sessionStorage.setItem(STATE, JSON.stringify({ state, verifier, redirect, redirectUri } satisfies Flow))
      window.location.assign(url)
    },

    // The authorization code grant, for a username and password. The server opens the Drupal session, and the
    // visitor takes the authorize step on the site's own origin, where that session's cookie is.
    async loginWithCredentials(credentials, redirect = home) {
      const { auth, settings } = requireSignedOut()
      if (!settings.credentials) throw new Error('[druxt] The sign-in with a username and password through Drupal\'s authorize step is not offered: set druxt.auth.credentials.')
      const redirectUri = `${window.location.origin}${router.resolve(settings.callback).href}`
      // The flow is made and stored first, so a browser that cannot do either opens no Drupal session.
      const { url, state, verifier } = await auth.authorize({ redirectUri, authorizeUrl: `${window.location.origin}${site}/oauth/authorize` })
      const flow = JSON.stringify({ state, verifier, redirect, redirectUri, session: true } satisfies Flow)
      sessionStorage.setItem(STATE, flow)
      await nuxtApp.$druxt.request(`${window.location.origin}${routes}/auth/session`, {
        method: 'POST',
        auth: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: credentials.username, password: credentials.password }),
      }).catch((error: unknown) => {
        // Another sign-in can have stored its own flow meanwhile, and that one stays.
        if (sessionStorage.getItem(STATE) === flow) sessionStorage.removeItem(STATE)
        return signedOut(error)
      })
      // Stored again for the same reason: the callback needs the flow of the address the visitor goes to.
      sessionStorage.setItem(STATE, flow)
      window.location.assign(url)
    },

    async handleCallback(query) {
      // A callback is finished once. A site's own callback page may call this while the core plugin does, for the
      // same query: the second call joins the first, and is not refused as a replay of it.
      const pending = nuxtApp as unknown as { _druxtAuthCallback?: { key: string, finished: Promise<void> } }
      const key = JSON.stringify([query.code, query.state])
      if (pending._druxtAuthCallback?.key === key) return pending._druxtAuthCallback.finished
      const finished = finishCallback(query).finally(() => {
        if (pending._druxtAuthCallback?.finished === finished) delete pending._druxtAuthCallback
      })
      pending._druxtAuthCallback = { key, finished }
      return finished
    },

    async logout(redirect = signedOutPath) {
      const { auth } = requireAuth()
      // A client that keeps its own tokens asks the site's server for nothing at its sign-out. A Drupal session the
      // server opened is ended by the sign-out route, so it is asked here. Its failure keeps no one signed in.
      await changeVisitor(async () => {
        if (!auth.session && auth.options.logoutUrl) {
          await nuxtApp.$druxt.request(auth.options.logoutUrl, { method: 'POST', auth: false }).catch(() => undefined)
        }
        await auth.logout()
      })
      user.value = null
      await reload(redirect)
    },

    async resetPassword(value, identifier = /@/.test(value) ? 'mail' : 'name') {
      if (!requireAuth().settings.passwordReset) throw new Error('[druxt] The password reset is not offered: set druxt.auth.passwordReset.')
      await nuxtApp.$druxt.request(`${window.location.origin}${routes}/auth/password`, {
        method: 'POST',
        auth: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [identifier]: value }),
      })
    },
  }
}
