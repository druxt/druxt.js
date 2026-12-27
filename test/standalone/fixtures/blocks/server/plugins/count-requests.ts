// Records each request the server makes to Drupal, and the status it answered with, so the standalone test can count
// them.
export default defineNitroPlugin(() => {
  const counts = globalThis as { druxtRequests?: Array<{ url: string, status?: number }> }
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const entry: { url: string, status?: number } = { url }
    ;(counts.druxtRequests ||= []).push(entry)
    const response = await original(input, init)
    entry.status = response.status
    return response
  }
})
