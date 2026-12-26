// The requests the server made to Drupal since the last call. The server render runs in this same process.
export default defineEventHandler(() => {
  const counts = globalThis as { druxtEntityRequests?: string[] }
  const requests = counts.druxtEntityRequests || []
  counts.druxtEntityRequests = []
  return { requests }
})
