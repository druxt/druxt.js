import { computed, defineComponent, h, reactive, ref } from 'vue'
import { useRoute } from '#imports'
import { druxtModuleEmits, druxtModuleProps } from '../props'
import { useDruxtModule } from '../useDruxtModule'
import { useDruxtAuth } from '../auth'

/**
 * A sign-in failure as a message for the visitor. It is never Drupal's own text.
 *
 * @param error - The failure.
 * @param asked - Whether the site was asked, so a `TypeError` is fetch's: the site gave no answer.
 */
const readError = (error: unknown, asked = false): string => {
  const response = (error as { response?: { status?: number, data?: { message?: string, error?: string } } } | undefined)?.response || {}
  const message = String(response.data?.message || response.data?.error || '')
  // A Drupal session is already open, and the sign-in was refused rather than sign the visitor in as whoever left
  // it. It is the one failure the visitor can do something about.
  if ((error as { sessionInUse?: boolean } | undefined)?.sessionInUse) return 'A Drupal session is already open in this browser. Sign out of it first.'
  // The site, or Drupal behind it, failed or gave no answer. That says nothing of the username and password.
  if (Number(response.status) >= 500 || (asked && !response.status && (error as Error | undefined)?.name === 'TypeError')) {
    return 'Sign-in is unavailable right now. Try again later.'
  }
  // Drupal does not take the grant from this Consumer at all, as without a module for the password grant. No password
  // the visitor types can work, so it is never read as a wrong one.
  if (/^(?:unsupported_grant_type|unauthorized_client)$/.test(String(response.data?.error || ''))) return 'Drupal does not take this sign-in from this site, so no password can work here.'
  if (/access_denied/i.test(message) || /denied the request/i.test(message)) return 'This account is not permitted to sign in here.'
  if (response.status) return 'Check the username and password, then try again. Repeated attempts are blocked for a while.'
  return 'Sign in failed. Try again.'
}

/**
 * The DruxtAuthLogin component: a sign-in form, ported from druxt-auth 0.x.
 *
 * Its username and password sign in with the password grant when the site has one. With `auth.credentials` and no
 * password grant, they sign in through Drupal's JSON login and the authorization code grant, as in 0.x. It also
 * offers Drupal's own sign-in page.
 *
 * A wrapper component replaces the markup. `propsData` carries the state and the actions, as in 0.x.
 *
 * With `auth.passwordReset`, the form has a button that asks Drupal to mail a password reset link for the name
 * typed. Where the site takes no username and password, a form with the username alone has it. The form then says the same whether or not the account exists, and emits `reset`. A wrapper gets `reset`,
 * which is true from then on, and the `resetPassword` action.
 *
 * While the visitor is signed in:
 *
 * - It shows who is signed in and a button to sign out, instead of the form.
 * - It signs no one in. Signing in again starts with signing out.
 * - Its sign-in actions do nothing, and return before `useDruxtAuth()` would refuse them.
 *
 * The signed-in state's wrapper is `DruxtAuthLoginSignedIn`. The form's wrapper is `DruxtAuthLoginDefault`. A
 * wrapper named after the strategy comes before it, as in 0.x: `DruxtAuthLoginDrupalAuthorizationCode` or
 * `DruxtAuthLoginDrupalPassword`. With no `strategy` prop, the strategy is the one the form's fields sign in with.
 *
 * @slot default { busy, capabilities, credentials, error, loggedIn, reset, user, submit, signInWithDrupal, signOut, resetPassword } - The form, or who is signed in, or the template used in place of a wrapper component. `capabilities` says what the form offers: `credentials` for the fields, `password` for the password grant behind them, `drupal` for Drupal's own sign-in page, and `resetPassword`.
 */
export default defineComponent({
  name: 'DruxtAuthLogin',

  props: {
    ...druxtModuleProps,
    /** Where to go once signed in. When not set, the `redirect` query, then `auth.home`, which is `/` by default. */
    redirect: { type: String, default: undefined },
    /**
     * The sign-in the form offers, by its druxt-auth 0.x strategy name.
     *
     * - `drupal-password` offers the username and password of the password grant, and no other sign-in.
     * - `drupal-authorization_code` offers Drupal's own sign-in page. With `auth.credentials`, its username and
     *   password sign in through the authorization code grant.
     *
     * Unset, or for any other name, the form offers each sign-in the site has.
     */
    strategy: { type: String, default: undefined },
  },

  emits: [...druxtModuleEmits, 'submit', 'success', 'error', 'reset'],

  setup(props, { emit }) {
    const auth = useDruxtAuth()
    const route = useRoute()
    const credentials = reactive({ name: '', pass: '' })
    const busy = ref(false)
    const errorMessage = ref<string | null>(null)
    // Whether a password reset has been asked for, and the site took the request.
    const reset = ref(false)
    // The composable has its own rule: it refuses a sign-in while signed in. The actions below return before it
    // would.
    const loggedIn = auth.loggedIn
    const userName = computed(() => auth.user.value?.name || auth.user.value?.preferred_username || '')
    // What the form offers. `password` is the password grant. `credentials` is 0.x's name for a form that takes a
    // username and password at all, by the password grant or through the authorization code grant.
    const capabilities = computed(() => {
      // One strategy offers its own sign-in alone. The password grant is the fields' sign-in wherever it is offered.
      const password = auth.password && props.strategy !== 'drupal-authorization_code'
      const code = props.strategy !== 'drupal-password'
      return { password, drupal: code, credentials: password || (code && auth.credentials), resetPassword: auth.passwordReset }
    })
    // The 0.x strategy the form's fields sign in with: the prop, or else the one the site's options give. A wrapper
    // named after it replaces the form, as in 0.x.
    const strategyName = computed(() => props.strategy || (capabilities.value.password ? 'drupal-password' : 'drupal-authorization_code'))
    // Where a sign-in goes: the prop, then the `redirect` query. With neither, the sign-in goes to `auth.home`.
    const target = computed(() => {
      const redirect = route.query.redirect
      return props.redirect || (typeof redirect === 'string' ? redirect : '') || undefined
    })

    const submit = async (): Promise<void> => {
      if (busy.value || loggedIn.value) return
      busy.value = true
      errorMessage.value = null
      emit('submit', { name: credentials.name })
      try {
        const given = { username: credentials.name, password: credentials.pass }
        // The password grant, where the site has one. Otherwise the server opens a Drupal session for the
        // credentials, and the visitor takes Drupal's authorize step.
        if (capabilities.value.password) await auth.loginWithPassword(given, target.value)
        else await auth.loginWithCredentials(given, target.value)
        credentials.pass = ''
        emit('success')
      } catch (error) {
        // The authorization code grant needs Web Crypto, and fails with a `TypeError` before the site is asked without it.
        errorMessage.value = readError(error, capabilities.value.password || !!globalThis.crypto?.subtle)
        emit('error', errorMessage.value)
      } finally {
        busy.value = false
      }
    }
    // It holds the form while the sign-in starts, and no longer: the browser can bring a visitor back to this page
    // from its cache, where the form must work. A sign-in that could not start is shown, as a failed password is.
    const signInWithDrupal = async (): Promise<void> => {
      if (busy.value || loggedIn.value) return
      busy.value = true
      errorMessage.value = null
      try {
        await auth.loginWithDrupal(target.value)
      } catch (error) {
        errorMessage.value = readError(error)
        emit('error', errorMessage.value)
      } finally {
        busy.value = false
      }
    }
    // Asks for a reset link for the name typed. The site's answer is the same whether or not the account exists, so
    // the form says the same either way. Only a site that could not be asked is reported, as the visitor can try
    // again.
    const resetPassword = async (): Promise<void> => {
      if (busy.value) return
      errorMessage.value = null
      if (!credentials.name) {
        errorMessage.value = 'Enter your username or email address, then try again.'
        emit('error', errorMessage.value)
        return
      }
      busy.value = true
      try {
        await auth.resetPassword(credentials.name)
        reset.value = true
        emit('reset')
      } catch {
        errorMessage.value = 'Could not reach the site. Try again.'
        emit('error', errorMessage.value)
      } finally {
        busy.value = false
      }
    }
    // Signing out goes back to the page the visitor is on, which then shows the form.
    const signOut = async (): Promise<void> => {
      if (busy.value || !loggedIn.value) return
      busy.value = true
      errorMessage.value = null
      try {
        await auth.logout(route.fullPath)
      } catch {
        errorMessage.value = 'Sign out failed. Try again.'
        emit('error', errorMessage.value)
      } finally {
        busy.value = false
      }
    }

    const field = (type: string, key: 'name' | 'pass', label: string) => h('label', [
      label,
      h('input', {
        type,
        name: key,
        autocomplete: key === 'pass' ? 'current-password' : 'username',
        value: credentials[key],
        onInput: (event: Event) => { credentials[key] = (event.target as HTMLInputElement).value },
      }),
    ])

    // The reset in a form: its button, or once a link has been asked for, the message in its place.
    const resetControl = (button: Record<string, unknown>) => reset.value
      ? h('p', { class: 'druxt-auth-login__reset-sent' }, 'If that account exists, a reset link is on its way.')
      : h('button', { class: 'druxt-auth-login__reset', disabled: busy.value, ...button }, 'Reset password')

    const alert = () => errorMessage.value && h('p', { role: 'alert' }, errorMessage.value)
    const signedIn = () => h('div', { class: 'druxt-auth-login druxt-auth-login--signed-in' }, [
      h('p', { class: 'druxt-auth-login__user' }, userName.value ? `Signed in as ${userName.value}.` : 'You are signed in.'),
      h('button', { type: 'button', class: 'druxt-auth-login__sign-out', disabled: busy.value, onClick: () => signOut() }, 'Sign out'),
      alert(),
    ])

    return useDruxtModule(props, {
      componentOptions: () => (loggedIn.value ? [['signed-in']] : [[strategyName.value], ['default']]),
      watch: () => [loggedIn.value, strategyName.value],
      propsData: () => ({
        busy: busy.value,
        capabilities: capabilities.value,
        credentials,
        error: errorMessage.value,
        loggedIn: loggedIn.value,
        reset: reset.value,
        user: auth.user.value,
        submit,
        signInWithDrupal,
        signOut,
        resetPassword,
      }),
      slots: () => ({
        default: () => loggedIn.value ? signedIn() : h('div', { class: 'druxt-auth-login' }, [
          // The method is for a submit before the page hydrates, which the browser makes itself. A form with no
          // method is sent as a GET, with the username and password in the URL.
          capabilities.value.credentials && h('form', { method: 'post', onSubmit: (event: Event) => { event.preventDefault(); submit() } }, [
            field('text', 'name', 'Username'),
            field('password', 'pass', 'Password'),
            h('button', { type: 'submit', disabled: busy.value }, 'Sign in'),
            capabilities.value.resetPassword && resetControl({ type: 'button', onClick: () => resetPassword() }),
          ]),
          // A site that takes no username and password here can still offer the reset, which needs the username. The Enter
          // key submits it too, so it asks nothing once a link is on its way, when the button is gone.
          !capabilities.value.credentials && capabilities.value.resetPassword && h('form', { method: 'post', onSubmit: (event: Event) => { event.preventDefault(); if (!reset.value) resetPassword() } }, [
            field('text', 'name', 'Username'),
            resetControl({ type: 'submit' }),
          ]),
          capabilities.value.drupal && h('button', { type: 'button', class: 'druxt-auth-login__drupal', disabled: busy.value, onClick: () => signInWithDrupal() }, 'Sign in with Drupal'),
          alert(),
        ]),
      }),
    })
  },
})
