# Host HTTP

The browser host constructs a transport for one API service and supplies it to
a WASM extension. The host sets the base URL, provides the bearer token and
grants an explicit set of HTTP method and API path pairs. Every allowed path
is relative to the configured API base, including any prefix such as `/api`.

The JS transport accepts a method, path, optional JSON text and an abort
signal. It resolves with the HTTP status, browser-visible headers with
lowercase names and the response text. Host failures reject with fixed
messages. HTTP failures resolve normally so the extension can interpret its
API's error responses and decide whether to retry. The Go client aborts the
request when its context is canceled and releases the JS callbacks when the
promise settles.

The host adds authorization to the request and rejects redirects. If the
response echoes the bearer token in a header or the body, the host rejects
the response. GUI imports the host implementation through
`gui/src/utils/hosthttp.ts`.
