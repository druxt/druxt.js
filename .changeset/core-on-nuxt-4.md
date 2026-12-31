---
'@druxt/core': major
---

feat(#980)!: add `@druxt/core`, the Druxt module for Nuxt 4, in place of the `druxt` package.

It needs Nuxt 4.4.4 or later, and declares it as a `nuxt` peer dependency.

BREAKING CHANGE: install `@druxt/core` in place of `druxt`. The module runs on Nuxt 4 and Vue 3 only, the store is Pinia, and the options-API `DruxtModule` and the mixins are gone from core. v-model is `modelValue` only. The Storybook stories are gone.
