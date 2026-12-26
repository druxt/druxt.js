// nuxt-module-build builds src/module and src/runtime. This adds a source map to each runtime file, as the bundled
// entries have one.
import { withRuntimeSourceMaps } from '../../scripts/build/runtime-sourcemaps.mjs'

export default withRuntimeSourceMaps()
