import { vi } from 'vitest'
import { loadNuxt as loadNuxtWith } from 'nuxt/kit'

// The fetch the test file started with, before any test stubbed one.
const native = globalThis.fetch

// A request no test answers. It rejects at once, before any lookup or connection.
const offline = async (input: RequestInfo | URL): Promise<Response> => {
  throw new TypeError(`fetch failed: no test answers ${input instanceof Request ? input.url : String(input)}`)
}

/**
 * Nuxt's `loadNuxt()`, with no way out to the network.
 *
 * A module can read Drupal while it sets up, such as for the site's languages. Without a fetch of the test's own, that
 * read went to `https://drupal.test` over the real network. It now fails at once. A test that stubs its own fetch
 * keeps its stub.
 *
 * @param options - The options for Nuxt's `loadNuxt()`.
 * @returns The loaded Nuxt.
 */
export const loadNuxt: typeof loadNuxtWith = (options) => {
  if (globalThis.fetch === native) vi.stubGlobal('fetch', offline)
  return loadNuxtWith(options)
}
