---
'@druxt/client': minor
---

feat(#979): a `ReadableStream` or an async iterable, a plain object with a `Symbol.asyncIterator` method too, goes with `duplex: 'half'`, which fetch requires for a stream body.

Such a body needs a fetch that can upload a stream, as Node's can and some browsers' can't. A stream is consumed as it is sent, so it's never sent twice. A 401 to it still refreshes the session, and the 401 stands for the caller to retry with a new stream.
