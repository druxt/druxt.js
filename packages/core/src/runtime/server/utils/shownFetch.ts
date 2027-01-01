import { shownError } from '@druxt/client'

/**
 * Sends a request as `fetch` does. What it throws names the URL without a user name or password.
 *
 * Node's fetch refuses a URL that holds them, and names it in its error, which Nitro writes to the server's log.
 *
 * @param input - The URL, which is requested as it is given.
 * @param init - The request, as fetch takes it.
 */
export const shownFetch = async (input: string, init?: RequestInit): Promise<Response> => {
  try {
    return await globalThis.fetch(input, init)
  } catch (error) {
    throw shownError(error, input)
  }
}
