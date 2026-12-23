---
'@druxt/core': minor
---

feat(#980): the `druxt: {}` contract, `DruxtWrapper` and wrapper resolution by name work as they did, on Vue 3 composition.

A module calls `useDruxtModule(props, contract)` in `setup()`, and its data loads through Nuxt's `useAsyncData`, so the payload, hydration and refresh are Nuxt's own. Wrappers are `<script setup>` components that declare the props they want. A module does not render a wrapper element unless asked for one, and passes a wrapper only the data it declares. `<Druxt module>` renders any module and passes `v-model` through.
