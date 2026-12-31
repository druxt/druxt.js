import { defineBuildConfig } from 'unbuild'

// A plain library build: ESM and declarations, dependencies left external.
export default defineBuildConfig({
  entries: ['src/index'],
  declaration: true,
  // Maps back to src, so a debugger in a site that uses the package steps through the source and not the bundle.
  sourcemap: true,
  rollup: { emitCJS: false },
})
