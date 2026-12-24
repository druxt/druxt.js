---
'@druxt/client': minor
---

feat(#979): `connectionsFrom()` builds the `default` connection from a site's flat config.

A connection has one `consumer` (the Simple OAuth client, from `build.auth` or else `auth.clientId`), and an optional `browser` sign-in override. Other names are reserved for 2.1.0, so any connection under another name is listed as ignored. A module that reads decoupled settings names the Consumer in an option of its own, since the client has none. `clientOptions()` takes a connection or the flat config and returns a deep copy, which shares only `logger` and `fetch` with the original. It never copies a Consumer's secret.
