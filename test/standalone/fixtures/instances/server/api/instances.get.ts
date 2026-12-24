// The component instances the last server render of a path created, as the app's server plugin recorded them.
export default defineEventHandler((event) => {
  const renders = (globalThis as Record<string, unknown>).__druxtInstances as Map<string, Array<[string, string]>> | undefined
  return renders?.get(String(getQuery(event).path || '/')) || []
})
