---
'druxt': patch
---

fix(#1091): in development, the template middleware behind the Vue DevTools integration answers a request it can't use with an error, and no longer leaves it unanswered.

Such a request could end the development server. A component created from DevTools is also written correctly when it has a slot named by a string, or more than one mixin.
