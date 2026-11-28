---
'druxt': patch
---

fix(#1091): the devel template middleware, used by the Vue DevTools integration in development, now answers a request it can't use with an error. Before, such a request was never answered and could end the development server.

A component created from DevTools is also written correctly when it has a slot named by a string, or more than one mixin.
