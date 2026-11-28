---
'druxt': patch
---

fix(#1095): `druxt` now declares `express`, which its development tooling loads. Before, creating a component from Vue DevTools worked only on a site where another package had installed `express` and `body-parser`.
