# Host HTTP

The browser host constructs a transport for one API service and supplies it to
a WASM extension. The host sets the base URL, supplies a callback that adds
authentication headers and grants an explicit set of HTTP method and API path
pairs. Every allowed path is relative to the configured API base, including any
prefix such as `/api`. The host also lists any header names the caller may set.

The JS transport accepts a request with a method, path, optional JSON text and
headers, along with an abort signal. It resolves with the HTTP status, browser-visible headers with
lowercase names and the response text. Host failures reject with fixed
messages. HTTP failures resolve normally so the extension can interpret its
API's error responses and decide whether to retry. The Go client aborts the
request when its context is canceled and releases the JS callbacks when the
promise settles.

The authentication callback returns the secret values it added to the request.
The transport rejects redirects and responses that echo any of those values
in a header or the body. GUI installs the TypeScript implementation as
the local package `@xbuilder/hosthttp`, which exports `host.ts`.

Run `npm test` in this directory to test the TypeScript transport with Node.js.
