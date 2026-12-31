// The requests the server made to Drupal since the last call. The server render runs in this same process.
export default defineEventHandler(() => {
  const counts = globalThis as { druxtCacheRequests?: string[] }
  const requests = counts.druxtCacheRequests || []
  counts.druxtCacheRequests = []
  return { requests }
})
