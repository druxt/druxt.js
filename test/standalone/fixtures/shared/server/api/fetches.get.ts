// How many times DruxtShared's fetchData ran, and the requests the server made to Drupal, since the last call. The
// server render runs in this same process.
export default defineEventHandler(() => {
  const counts = globalThis as { druxtSharedFetches?: number, druxtSharedRequests?: string[] }
  const result = { fetches: counts.druxtSharedFetches || 0, requests: counts.druxtSharedRequests || [] }
  counts.druxtSharedFetches = 0
  counts.druxtSharedRequests = []
  return result
})
