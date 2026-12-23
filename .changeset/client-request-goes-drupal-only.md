---
'@druxt/client': minor
---

feat(#979): a request goes to Drupal only as the session it was made for.

If another session signs in while a request not yet sent waits on a refresh, it rejects with the superseded error and is not sent. A 401 answered after another session signed in is returned as it is, with no refresh or retry. A request whose session a sign-out ended is sent without a token, as a signed-out client's requests are.
