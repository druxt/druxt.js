---
'@druxt/entity': patch
---

fix(#982): a wrapper that reads its entity through props under another name gets every field it reads.

With `const p = defineProps(druxtEntityProps)` or `setup(p)`, a read such as `p.entity.attributes[key]`, or `p.entity` handed to a child, was not seen. The request then left out a field that the display doesn't show, and the wrapper had `undefined` for it. Such a wrapper now requests every field, as one with `props.entity` does.
