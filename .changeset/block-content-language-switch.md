---
'druxt-blocks': patch
---

fix(#1195): a Block Content block remains on the page while its language changes.

Its current language is shown until the translated block is ready, and then changes to the new language. The block also stays on the page when Druxt's store is cleared.
