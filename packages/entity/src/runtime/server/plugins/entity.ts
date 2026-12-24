import { defineNitroPlugin } from 'nitropack/runtime'
import { useDateFormatHold } from '../utils/dateFormats'

// A Druxt cache clear also clears the held date formats.
// Each request's context gets a reader of the hold. A server render reads the formats through it.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('druxt:cache:clear', () => useDateFormatHold().clear())
  nitroApp.hooks.hook('request', (event) => {
    event.context.druxtDateFormats = (prefix?: string) => useDateFormatHold().get(prefix)
  })
})
