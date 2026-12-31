import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

// Nuxt's own config, as a Nuxt module repository uses it. Formatting is
// prettier's, so the stylistic rules stay off.
export default createConfigForNuxt({
  features: {
    tooling: true,
    stylistic: false,
  },
}).append(
  {
    ignores: [
      // 1.x packages not yet ported: each leaves this list in its port's merge request.
      'packages/blocks/**',
      'packages/breadcrumb/**',
      'packages/docgen/**',
      'packages/menu/**',
      'packages/site/**',
      'packages/views/**',
      'test/mixins.test.js',
      // Compat's copy of the 1.x sources, kept as 1.x laid them out.
      'packages/compat/src/legacy/**',
      // 1.x examples and tooling, run on the 1.x line. The druxt-entity example is 2.x code, and is linted.
      'examples/*',
      '!examples/druxt-entity',
      'examples/druxt-entity/.nuxt/**',
      'examples/druxt-entity/.output/**',
      'test/__fixtures__/**',
      'scripts/**',
      '.agents/**',
      'perf/**',
      'coverage/**',
    ],
  },
  {
    rules: {
      // The JSDoc is the API reference: every param says what it is.
      'jsdoc/require-param-description': 'error',
      // A destructured option's fields are typed by the signature.
      'jsdoc/check-param-names': ['error', { checkDestructured: false }],
      // Druxt's caches are records keyed by data, emptied key by key, as 1.x's were.
      '@typescript-eslint/no-dynamic-delete': 'off',
    },
  },
  {
    // Drupal's fields and settings are the site's own, so these types hold them as `any`, and a site reads them
    // without a cast. `unknown` would make every template cast.
    files: [
      'packages/{client,entity,schema,views}/src/**/types.ts',
      'packages/schema/src/runtime/utils/schema.ts',
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
)
