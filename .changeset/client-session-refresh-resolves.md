---
'@druxt/client': patch
'@druxt/core': patch
---

fix(#979): a refresh resolves in the browser when the site's server keeps the session.

With the tokens in httpOnly cookies, `druxt.auth.refresh()` rejected as superseded although the token route had answered with a new session. The first save after the access token expired was then not sent, and had to be made again. That save now goes out once the session is refreshed.

A refresh still rejects when this tab signs in or out while it runs. It also does when another tab signed out, or when the token route answers 409 for a session that has ended.

With writable storage, it also rejects when another tab signed in through another Consumer, and the new session keeps its Consumer.
