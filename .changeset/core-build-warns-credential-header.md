---
'@druxt/core': minor
---

feat(#980): the build warns with `DRUXT_E01009` when `druxt.headers` names `Authorization`, `Proxy-Authorization` or `Cookie`.

`druxt.headers` is a client option, and the browser sends it as the server does. As with `druxt.axios.headers` on 1.x, every page contains it. Set a header there only when every visitor may hold it, such as the password of a staging site. For the build's own reads, set `druxt.build.auth`.
