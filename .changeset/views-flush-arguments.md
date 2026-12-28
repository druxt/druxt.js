---
'@druxt/views': patch
---

fix(#982): `flushResults()` with a view and a prefix empties that language of every display of the view.

It emptied nothing without a `displayId`:

```js
useDruxtViewsStore().flushResults({ viewId: 'promoted_items', prefix: 'es' })
```
