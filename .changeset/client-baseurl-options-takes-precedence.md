---
'@druxt/client': major
---

feat(#979)!: a `baseUrl` in the options takes precedence over the constructor's argument, as in 1.x, and requests now go to it too. 1.x's Axios instance sent them to the argument.
