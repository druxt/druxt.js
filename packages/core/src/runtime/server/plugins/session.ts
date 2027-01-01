import { defineNitroPlugin } from 'nitropack/runtime'
import { renderSession } from '../utils/renderSession'

// Gives each request what its server render refreshes the browser's session with.
//
// The app and the server's routes are two bundles, and each has its own copy of the modules both import. So the app's
// plugin is given the server's own functions, which share one record of the refreshes with the routes.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    event.context.druxtRenderSession = () => renderSession(event)
  })
})
