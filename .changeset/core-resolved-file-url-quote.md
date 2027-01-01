---
'@druxt/core': patch
---

fix(#980): `resolveFileUrlsInHtml()` escapes a quote in the URL a resolver gives, when the attribute is written in that quote.

The URL ended at the quote before, and the rest of it was read as attributes. A site's own resolver could give such a URL, and so could an app's `baseURL` with an apostrophe.
