import { useDruxtSettings } from '#imports'
import { warnRemoved } from './warn'

/** What the shim needs of the Nuxt app: the client, and a way to warn in the app's context. */
interface LegacySettingsApp {
  $druxt: object
  runWithContext: <T extends () => unknown>(fn: T) => ReturnType<T> | Promise<Awaited<ReturnType<T>>>
}

/**
 * Adds the `settings` that 1.x's plugin kept on the Druxt client.
 *
 * 1.x set it to the module's options, and a site read `baseUrl`, or a module's key, from it. It answers with the
 * client's own options, such as `baseUrl`, `endpoint` and `proxy`, and each module's settings as
 * `useDruxtSettings()` resolves them.
 *
 * A client that already has a `settings` is left as it is.
 *
 * @param nuxtApp - The Nuxt app. It is called in a plugin, where the app's composables can be used.
 */
export const addLegacySettings = (nuxtApp: LegacySettingsApp): void => {
  const druxt = nuxtApp.$druxt as { options?: Record<string, unknown> }
  if ('settings' in druxt) return
  const settings = useDruxtSettings()
  Object.defineProperty(druxt, 'settings', {
    configurable: true,
    // It is left out of the client's own keys, so nothing that copies or lists them takes the 1.x name along.
    enumerable: false,
    get: () => {
      void nuxtApp.runWithContext(() => warnRemoved('druxtSettings'))
      return { ...druxt.options, ...settings }
    },
  })
}
