module.exports = {
  collectCoverage: true,
  collectCoverageFrom: [
    'packages/*/src/**/*.{js,vue}',
    '!packages/*/src/**/*.d.ts',
  ],
  coverageDirectory: './coverage/',
  // Floor, not a target: set from the measured baseline (measure first,
  // ratchet up later). Raise these as coverage genuinely improves - don't
  // lower them to make a PR pass.
  coverageThreshold: {
    global: {
      statements: 79,
      branches: 62,
      functions: 79,
      lines: 79,
    },
  },
  coveragePathIgnorePatterns: [
    '/dist/',
    // CLI bootstrap script: runs top-level code on import (parses
    // process.argv, immediately invokes main()) - not practical to unit
    // test in isolation, same as any bin/ entry point.
    'packages/docgen/src/druxt-docgen/index.js',
  ],
  // `mjs` so a test can import a script from scripts/, which are ES modules.
  moduleFileExtensions: ['js', 'mjs', 'json', 'vue'],
  // Anchored to <rootDir>, and pointed at the directories actually worth
  // skipping rather than at '/docs'. The bare pattern was a substring match on
  // the whole absolute path, so any checkout whose own directory contained
  // "docs" excluded the entire repo: in a git worktree at .worktrees/docs-seo
  // this config found 0 of 72 test files and exited 1. It also blocked the
  // docs site's own pure modules from ever being tested.
  modulePathIgnorePatterns: ['<rootDir>/examples/'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.js'],
  testEnvironment: 'jsdom',
  testPathIgnorePatterns: ['<rootDir>/examples/'],
  // Source maps, so a failure's stack trace and a debugger's breakpoints land on
  // the line in the source file. Without them esbuild's output is shorter than
  // the source and neither lines up.
  // The `node12` target turns a dynamic `import()` into a `require()`, as
  // jest cannot run one. The server cache loads its libraries that way.
  transform: {
    '^.+\\.(js)$': ['esbuild-jest', { sourcemap: true, target: 'node12' }],
    // esbuild-jest reads a file as text unless it knows the extension.
    '^.+\\.(mjs)$': [
      'esbuild-jest',
      { sourcemap: true, target: 'node12', loaders: { '.mjs': 'js' } },
    ],
    '^.+\\.(vue)$': 'vue-jest',
  },
  transformIgnorePatterns: ['/node_modules/(?!(druxt))'],
}
