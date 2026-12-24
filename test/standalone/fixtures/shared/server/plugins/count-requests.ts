// Records each request the server makes to Drupal, so test/standalone/shared.test.ts can count them.
export default defineNitroPlugin(() => {
  const counts = globalThis as { druxtSharedRequests?: string[] }
  const original = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    ;(counts.druxtSharedRequests ||= []).push(url)
    return original(input, init)
  }
})
