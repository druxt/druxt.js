// nuxt-module-build builds src/module and src/runtime. This adds @druxt/compat/transform, the template rewrite a
// site's own test may apply, and @druxt/compat/removed, the list of what 2.x removed from 1.x.
import { withRuntimeSourceMaps } from '../../scripts/build/runtime-sourcemaps.mjs'

export default withRuntimeSourceMaps({
  entries: ['src/transform', 'src/removed'],
})
