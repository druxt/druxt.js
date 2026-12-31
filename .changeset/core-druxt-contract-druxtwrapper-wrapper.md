---
'@druxt/core': minor
---

feat(#980): the `druxt: {}` contract, `DruxtWrapper` and wrapper resolution by name work as they did, on Vue 3 composition. `DruxtWrapper` now renders an element only when it has something to put on one, where 1.x always rendered a `div`.

A module calls `useDruxtModule(props, contract)` in `setup()`, and its data loads through Nuxt's `useAsyncData`, so the payload, hydration and refresh are Nuxt's own. Wrappers are ordinary components that declare the props they want. `<script setup>` suits them. A module does not render a wrapper element unless asked for one, and passes a wrapper only the data it declares. `<Druxt module>` renders any module and passes `v-model` through.
