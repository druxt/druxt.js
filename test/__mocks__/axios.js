import mockAxios from 'jest-mock-axios'
import { signIn, verbs, withToken } from '../drupal'

/** Signs in as a named account from the preset, or signs out when given nothing. */
mockAxios.__signIn = signIn

// GET requests a test holds before the mock answers, so it can act meanwhile.
const holds = []

/**
 * Holds the next GET request whose URL matches until released. The mock
 * answers it after the release, from the state it has then.
 *
 * @param {RegExp} match - Tested against the request URL.
 * @return {{entered: Promise<void>, release: Function}} `entered` resolves once a request is held. `release()` lets it go, and is safe to call twice.
 */
mockAxios.__hold = (match) => {
  const hold = { match }
  hold.gate = new Promise((resolve) => {
    hold.open = resolve
  })
  const entered = new Promise((resolve) => {
    hold.reach = resolve
  })
  holds.push(hold)
  return {
    entered,
    release: () => {
      if (holds.includes(hold)) holds.splice(holds.indexOf(hold), 1)
      hold.open()
    },
  }
}

// The spies stay spies: the ~60 assertions on calls keep working, and the
// arguments they record are the caller's, not the ones carrying the token.
mockAxios.get = jest.fn((url, config) => {
  const hold = holds.find(({ match }) => match.test(url))
  if (!hold) return verbs.get(url, withToken(config))
  holds.splice(holds.indexOf(hold), 1)
  hold.reach()
  return hold.gate.then(() => verbs.get(url, withToken(config)))
})
mockAxios.patch = jest.fn((url, data, config) =>
  verbs.patch(url, data, withToken(config)),
)
mockAxios.post = jest.fn((url, data, config) =>
  verbs.post(url, data, withToken(config)),
)
mockAxios.delete = jest.fn((url, config) =>
  verbs.delete(url, withToken(config)),
)

export default mockAxios
