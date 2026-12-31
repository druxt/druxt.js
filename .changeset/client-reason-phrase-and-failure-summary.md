---
'@druxt/client': minor
---

feat(#979): `reasonPhrase()` gives a status's standard phrase, and `failureSummary()` a failed request's line for a log.

The line is the status, its phrase and the request's URL. A status with no listed phrase is given alone, and a URL that is not known is left out. An error with no response gives its own message. `reasonPhrase()` gives undefined for a status it does not list.
