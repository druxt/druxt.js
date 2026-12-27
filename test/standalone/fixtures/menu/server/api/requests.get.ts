// The requests the server made to Drupal since the last call, each with its status. The server render runs in this
// same process.
export default defineEventHandler(() => {
  const counts = globalThis as { druxtRequests?: Array<{ url: string, status?: number }> }
  const requests = counts.druxtRequests || []
  counts.druxtRequests = []
  return { requests }
})
