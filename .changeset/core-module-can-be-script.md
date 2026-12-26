---
'@druxt/core': minor
---

feat(#980): a module can be a `<script setup>` component.

Its name comes from the file name, so set `defineOptions({ name })` unless the file name is the full module name, as it is not for a file in a subdirectory. It renders what `useDruxtModule()` returns as a component in its template. In development, a module that never renders, a module with no name, and a module whose file name is not its registered name are each reported.
