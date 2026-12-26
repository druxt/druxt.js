import { defineComponent, h, resolveDynamicComponent } from 'vue'
import type { Component } from 'vue'
import { navigateTo, useNuxtApp, useRoute } from '#imports'
import { useDruxtAuth } from '../auth'
import { sitePath } from '../utils/site-path'

// The login route's page, as druxt-auth 0.x generated one.
//
// A visitor who is already signed in never sees the form. They go on to the page in the `redirect` query, or to
// `auth.home`, the front page by default. This happens on the server too.
export default defineComponent({
  name: 'DruxtAuthLoginPage',
  async setup() {
    if (useDruxtAuth().loggedIn.value) {
      const redirect = useRoute().query.redirect
      const home = (useNuxtApp().$druxt.options.auth as { home?: string } | undefined)?.home || '/'
      await navigateTo(sitePath(typeof redirect === 'string' ? redirect : home), { replace: true })
      return () => null
    }
    return () => h(resolveDynamicComponent('DruxtAuthLogin') as Component)
  },
})
