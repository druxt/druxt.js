---
'@druxt/core': patch
---

fix(#980): a page rendered for one visitor says `Cache-Control: private, no-store` and varies by `Cookie`.

That is a page for a browser that sent a `druxt.auth.*` cookie or Drupal's session cookie. A cache in front of the site then does not store the page, or the token cookies a refresh sets. A stricter directive already set, such as `no-cache`, is kept. Any other visitor's page is left as it was.
