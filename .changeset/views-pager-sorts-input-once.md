---
'druxt-views': patch
---

fix(#1163): a `v-model` parent of `DruxtViewsPager` or `DruxtViewsSorts` receives one `input` event for each change.

A change of page or sort used to be emitted twice. A pager or sorts used alone also starts on the page or sort in the URL it opens at. It passes that value once to its parent, including during server rendering. With no page or sort in the URL, it keeps the value its parent gives it.
