---
'@druxt/compat': minor
---

feat(#984): `druxt.axios.headers` from 1.x is sent as `druxt.headers`, where the site's own `headers` win, with a build warning that it is deprecated.

Any other `druxt.axios` key is ignored, with a build warning. Each shim warns once per page load in development, and the server logs one summary line at start. `compat: { warn: false }` turns off the shims' warnings and the `druxt.axios` build warnings, and the headers still move.
