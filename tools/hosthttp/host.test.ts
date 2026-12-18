import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createHostHTTPTransport } from "./host.ts";

const token = "mock-access-token";
const path = "/turns";

function setup(
  t: TestContext,
  getAccessToken = async () => token,
  signal?: AbortSignal,
) {
  const mockFetch: typeof globalThis.fetch = async () => new Response();
  const fetch = t.mock.method(globalThis, "fetch", mockFetch);
  const authenticate = t.mock.fn(async (headers: Headers) => {
    const token = await getAccessToken();
    headers.set("X-API-Key", token);
    return [token];
  });
  const transport = createHostHTTPTransport({
    signal,
    baseUrl: new URL("https://api.test/api/ai-interaction"),
    authenticate,
    allowedRequests: [{ method: "POST", path }],
    allowedRequestHeaders: ["Accept"],
  });
  const ctrl = new AbortController();
  return {
    fetch,
    authenticate,
    ctrl,
    request: (headers?: Record<string, string>) =>
      transport.request(
        { method: "POST", path, body: "{}", headers },
        ctrl.signal,
      ),
    transport,
  };
}

test("sends an authorized request and returns the HTTP status, headers and body", async (t) => {
  const { fetch, ctrl, request } = setup(t);
  const body = '{"code":42901,"msg":"Rate limited"}';
  fetch.mock.mockImplementation(
    async () =>
      new Response(body, {
        status: 429,
        headers: { "Retry-After": "2" },
      }),
  );

  const response = await request({ aCcEpT: "application/json" });
  assert.equal(response.status, 429);
  assert.equal(response.body, body);
  assert.equal(response.headers["retry-after"], "2");
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.ok(init);
  const { headers, ...options } = init;
  assert.equal(url, "https://api.test/api/ai-interaction" + path);
  assert.equal(new Headers(headers).get("X-API-Key"), token);
  assert.equal(new Headers(headers).get("Accept"), "application/json");
  assert.equal(new Headers(headers).get("Content-Type"), "application/json");
  assert.deepEqual(options, {
    method: "POST",
    body: "{}",
    signal: ctrl.signal,
    credentials: "omit",
    redirect: "error",
  });
});

test("concatenates the host's base URL and path verbatim", async (t) => {
  const mockFetch: typeof globalThis.fetch = async () => new Response();
  const fetch = t.mock.method(globalThis, "fetch", mockFetch);
  const transport = createHostHTTPTransport({
    baseUrl: new URL("https://api.test/api/ai-interaction/"),
    authenticate: async () => [],
    allowedRequests: [{ method: "POST", path: "turns" }],
  });
  await transport.request(
    { method: "POST", path: "turns", body: "{}" },
    new AbortController().signal,
  );
  assert.equal(
    fetch.mock.calls[0].arguments[0],
    "https://api.test/api/ai-interaction/turns",
  );
});

test("only grants the configured method and path", async (t) => {
  const { fetch, authenticate, ctrl, transport } = setup(t);
  await assert.rejects(
    transport.request({ method: "GET", path, body: null }, ctrl.signal),
    /outside the allowlist/,
  );
  await assert.rejects(
    transport.request(
      { method: "POST", path: "/archives", body: "{}" },
      ctrl.signal,
    ),
    /outside the allowlist/,
  );
  assert.equal(authenticate.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("rejects caller-supplied authentication headers before authentication or fetch", async (t) => {
  const { fetch, authenticate, request } = setup(t);
  await assert.rejects(
    request({ "X-API-Key": "caller-value" }),
    /header is outside the allowlist/,
  );
  assert.equal(authenticate.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

for (const location of ["header", "body"]) {
  test(`rejects a credential echoed in the response ${location}`, async (t) => {
    const { fetch, request } = setup(t);
    fetch.mock.mockImplementation(
      async () =>
        new Response(location === "body" ? token : "{}", {
          headers: location === "header" ? { "X-Mock": token } : {},
        }),
    );

    await assert.rejects(request(), /HTTP response contains credentials/);
  });
}

test("provides a safe error message when authentication throws", async (t) => {
  const { request, fetch } = setup(t, async () => {
    throw new Error("authentication failed for " + token);
  });
  await assert.rejects(request(), { message: "HTTP authentication failed" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("cancels during token acquisition and skips the request after the token arrives", async (t) => {
  const { promise, resolve } = Promise.withResolvers<string>();
  const { request, authenticate, ctrl, fetch } = setup(t, () => promise);
  const result = request();
  await Promise.resolve();
  assert.equal(authenticate.mock.callCount(), 1);

  ctrl.abort();
  await assert.rejects(result, /HTTP request canceled/);
  resolve(token);
  await promise;
  assert.equal(fetch.mock.callCount(), 0);
});

test("disposing the transport cancels pending authentication and blocks new requests", async (t) => {
  const lifetime = new AbortController();
  const { promise, resolve } = Promise.withResolvers<string>();
  const { request, authenticate, fetch } = setup(
    t,
    () => promise,
    lifetime.signal,
  );
  const pending = request();
  await Promise.resolve();
  assert.equal(authenticate.mock.callCount(), 1);

  lifetime.abort();
  await assert.rejects(pending, /HTTP request canceled/);
  await assert.rejects(request(), /HTTP request canceled/);
  resolve(token);
  await promise;
  assert.equal(authenticate.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 0);
});

function brokenStream() {
  return new ReadableStream({
    start(controller) {
      controller.error(new Error("broken stream"));
    },
  });
}

test("preserves status and headers when reading the body fails", async (t) => {
  const { fetch, request } = setup(t);
  assert.equal((await request()).body, "");
  fetch.mock.mockImplementation(
    async () =>
      new Response(brokenStream(), {
        status: 429,
        headers: { "Retry-After": "2" },
      }),
  );
  assert.deepEqual(await request(), {
    status: 429,
    headers: { "retry-after": "2" },
    body: null,
  });
});

test("checks for credential echoes in headers even if the body is unreadable", async (t) => {
  const { fetch, request } = setup(t);
  fetch.mock.mockImplementation(
    async () =>
      new Response(brokenStream(), {
        headers: { "X-Mock": token },
      }),
  );
  await assert.rejects(request(), /HTTP response contains credentials/);
});

test("rejects cancellation while reading the body", async (t) => {
  const { fetch, request, ctrl } = setup(t);
  fetch.mock.mockImplementation(async () => {
    const response = new Response();
    response.text = async () => {
      ctrl.abort();
      throw new Error("aborted");
    };
    return response;
  });
  await assert.rejects(request(), /HTTP request canceled/);
});
