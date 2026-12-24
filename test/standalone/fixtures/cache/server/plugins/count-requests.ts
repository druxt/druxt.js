// Records each request the server makes to Drupal, so test/standalone/cache.test.ts can count them.
export default defineNitroPlugin(() => {
  const counts = globalThis as { druxtCacheRequests?: string[] }
  const original = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    ;(counts.druxtCacheRequests ||= []).push(url)
    return original(input, init)
  }
})
