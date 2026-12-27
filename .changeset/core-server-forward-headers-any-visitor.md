---
'@druxt/core': patch
---

fix(#980): a server render forwards the headers `druxt.forwardHeaders` lists for a visitor who sends `X-Nitro-Prerender` too.

The page then has its `Vary` header as for any visitor, so a cache in front of the site keeps one page for each value. A page that the build prerenders still forwards none.
