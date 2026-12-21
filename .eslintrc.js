module.exports = {
  root: true,
  env: { browser: true, es6: true, node: true },
  parserOptions: { ecmaVersion: 2020 },
  extends: [
    'eslint:recommended',
    'plugin:nuxt/recommended',
    'plugin:vue/recommended',
    'plugin:yml/recommended',
    'prettier',
  ],
  // Story templates are lodash templates that Nuxt renders into JavaScript, not
  // JavaScript themselves, so they do not parse until they are rendered.
  // test/storyTemplates.test.js renders and runs each one that writes Drupal text;
  // the others interpolate only machine names and UUIDs. The plugin templates are
  // lodash templates too, which the lint-staged hook would otherwise parse.
  ignorePatterns: [
    'packages/*/templates/*.stories.js',
    'packages/*/templates/plugin.js',
  ],
  plugins: ['jsdoc'],
  rules: {
    'jsdoc/require-returns': 'off',
    'jsdoc/require-param': 'error',
    'jsdoc/check-param-names': 'error',
    'jsdoc/valid-types': 'error',
    'jsdoc/require-param-type': 'error',
    'jsdoc/require-param-description': 'error',
  },
  overrides: [
    {
      // Package source wraps comments at 80 columns, which Prettier leaves
      // alone. Prettier wraps code at 80, so the code limit only catches a line
      // it can't break. A JSDoc tag line may run on, as its description is one
      // entry in the API reference, and so may a URL or a long string. Tests,
      // scripts and examples are not held to it.
      files: ['packages/*/src/**/*.js', 'packages/*/src/**/*.vue'],
      rules: {
        'max-len': [
          'error',
          {
            code: 120,
            comments: 80,
            ignoreUrls: true,
            ignoreStrings: true,
            ignoreTemplateLiterals: true,
            ignoreRegExpLiterals: true,
            ignorePattern: '^\\s*\\*\\s*@',
          },
        ],
      },
    },
    {
      // A package's test helpers call jest's globals too.
      files: [
        '*.test.js',
        '**/__tests__/**/*.js',
        'test/**/*.js',
        'packages/*/test/helpers/**/*.js',
      ],
      env: { jest: true },
    },
    {
      // Cypress specs, every project (the examples suite
      // alike). `cy` and `Cypress` are injected by the runner and the suite
      // functions come from its bundled Mocha, so none of them are imported.
      // The jest override above does not reach these: its `test/**/*.js`
      // glob is anchored at this config's directory, and jest would not
      // supply `cy` in any case. Specs must not re-declare these via
      // `/* global */` comments - that trips no-redeclare.
      files: ['**/cypress/**/*.js'],
      env: { browser: true, mocha: true },
      globals: { cy: 'readonly', Cypress: 'readonly', expect: 'readonly' },
    },
    {
      files: ['scripts/perf-audit/**/*.mjs'],
      parserOptions: { sourceType: 'module', ecmaVersion: 2021 },
      env: { node: true },
    },
  ],
}
