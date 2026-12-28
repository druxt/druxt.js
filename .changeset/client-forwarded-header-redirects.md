---
'@druxt/client': patch
---

fix(#979): a request with a header from `forwardHeaders()` follows every redirect as `fetch` does, and leaves the header off another origin.

- That goes for `redirect: 'follow'` and for a stream body too.
- Where `fetch` hides the redirect, as a browser does, a write is sent once and rejects, because Drupal may have made it. A read is sent again without the header.
- A client whose base URL is a path, such as `/api`, follows its redirects.
- A `post` or a `head` written in lower case is followed as `POST` and `HEAD` are.
- A redirect followed as a `GET` leaves off every header that describes the body, such as `Content-Encoding` and `Content-Length`.
