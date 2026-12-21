# Host HTTP

The browser host constructs a transport for one API service and supplies it to
a WASM extension. The host sets the base URL, supplies a callback that adds
authentication headers and grants an explicit set of HTTP method and API path
pairs. The transport concatenates `baseUrl.href + path`. For example, a
`baseUrl` of `https://api.example.com/ai-interaction` and a `path` of `/turns`
produce `https://api.example.com/ai-interaction/turns`. The host also lists any
header names the caller may set. The host can pass a transport-wide `signal`
to cancel all pending requests and reject future requests when the extension
is disposed.

The JS transport accepts a request with a method, path, optional JSON text and
headers, along with an abort signal. It resolves with the HTTP status,
browser-visible headers with lowercase names and the response text. If reading
the body fails, the status and headers are preserved and the body is `null`
(`nil` in Go). An empty body is `""`. Cancellation still rejects the request.
Other host failures reject with an error
message safe for the extension to receive. HTTP failures resolve normally so the extension can interpret its
API's error responses and decide whether to retry. The Go client aborts the
request when its context is canceled and releases the JS callbacks when the
promise settles.

The authentication callback returns the secret values it added to the request.
The transport rejects redirects and responses that echo any of those values
in a header or the body. The GUI imports `host.ts` through the workspace
package `@xbuilder/hosthttp`.

Run `pnpm install --frozen-lockfile` at the repository root, then run
`pnpm test` in this directory to test the TypeScript transport with Node.js.
