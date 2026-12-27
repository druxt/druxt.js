# examples/drupal, the Umami dev backend

A minimal Drupal 11 backend for developing the druxt.js packages against:
the `demo_umami` profile, the Druxt module stack, Spanish at `/es`, and the
public PKCE OAuth consumer the frontend examples hardcode. Simple OAuth's
password grant is on, so the druxt.js tests sign in against it. Config and
content are not committed here. Every provision is a fresh `site-install`
with Umami's own demo content.

The full, production-like backend for druxtjs.org (Tome content sync,
translations, jsonapi_hypermedia) is in the
[druxtjs.org site backend](https://github.com/druxt/druxtjs.org). This one
exists to be cheap to boot and throw away.

## DDEV (recommended locally)

DDEV provides the services; the same provision script installs the site
(inside the container, still SQLite, because the database is throwaway):

```bash
cd examples/drupal
ddev start
ddev composer install
ddev exec .devtools/provision
# Site at http://druxt-examples-backend.ddev.site
```

## .devtools (Docker-free: SQLite + PHP built-in server)

Same interface as the docs backend, minus Tome:

```bash
cd examples/drupal
make build      # assemble + provision + start
# or step by step:
make assemble   # composer install
make provision  # site-install demo_umami (SQLite) + druxt + /es + consumer
make start      # PHP built-in server on 127.0.0.1:8888 (override: WEBSERVER_PORT)
make login      # one-time login link
make reset      # stop + wipe the throwaway database
```

## Credentials and ports

| Thing           | Value                                                       |
| --------------- | ----------------------------------------------------------- |
| Admin login     | `admin` / `druxt123` (set by provision)                     |
| OAuth client id | `druxt` (public PKCE)                                       |
| OAuth grants    | `authorization_code`, `password`, `refresh_token`           |
| OAuth scope     | `druxt_examples` (Umami's editor role)                      |
| Test account    | `druxt-tester` / `druxt-tester` (authenticated only)        |
| OAuth redirect  | `http://localhost:3004/callback` (Content Ops Console port) |
| Default URL     | `http://127.0.0.1:8888`                                     |

## Multilingual

Umami installs with English and Spanish, and its demo content comes with
Spanish translations, so `/es` serves translated recipes and menus (the Spanish
quiche recipe, the "Explore recetas" view). The multilingual e2e specs run
against this backend.

## Sign-in

The `druxt_examples` recipe and module set up what the druxt.js sign-in
needs, and `.devtools/provision` reads it back:

- `simple_oauth_password_grant`, Simple OAuth's password grant.
- The `druxt` Consumer with the code, password and refresh token grants.
- `grant simple_oauth codes` for the authenticated role. With it, an
  ordinary account signs in through the authorization code grant, not only
  an administrator.
- The test account. Its name and password, the client id and the scope are
  in `modules/druxt_examples/druxt_examples.sign-in.json`, which the
  druxt.js tests read.
