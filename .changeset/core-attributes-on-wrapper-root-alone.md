---
'@druxt/core': patch
---

fix(#980): the attributes a site sets on a module are on its wrapper's root element alone, as in 1.x, when the wrapper has a `DruxtWrapper` further in.

With a wrapper such as `<section><DruxtWrapper class="card">`, the `id`, `class`, `style` and `aria-*` attributes were on both elements. A module written with `<script setup>` also passes its `id` and `aria-*` attributes to the root of the site's wrapper now.
