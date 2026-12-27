---
'@druxt/client': minor
---

feat(#979): `forwardHeaders()` sends headers of a visitor's request, such as `Accept-Language`, with every request to Drupal.

A server render calls it for the visitor it renders for, with the headers `druxt.forwardHeaders` lists and those `cache.vary` names, none by default. The server cache tells answers apart by each forwarded header. It compares an `Accept-Language` value, or another that HTTP reads without case, in lower case, with each run of white space as one space. Any other value is compared as it was given.
