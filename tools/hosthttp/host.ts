/** An HTTP request sent through the host. */
export interface HostHTTPRequest {
  /** HTTP method as configured in the host's allowlist. */
  method: string;
  /** Path appended verbatim to the configured API base. */
  path: string;
  /** Text body, or null to send no body. */
  body: string | null;
  /** Request headers whose names the host has allowed. */
  headers?: Readonly<Record<string, string>>;
}

/** The HTTP response returned by the host. */
export interface HostHTTPResponse {
  /** HTTP status code, including non-2xx responses. */
  status: number;
  /** Browser-visible response headers with lowercase names. */
  headers: Record<string, string>;
  /** Response text, or null if reading the body failed. */
  body: string | null;
}

export interface HostHTTPTransport {
  /**
   * Sends a request and resolves with the response.
   * Host failures reject with an Error whose message is safe to expose to the caller.
   * Implementations must reject the returned promise promptly when the signal is aborted.
   */
  request(
    /** Method, API path, body and caller-supplied headers. */
    request: HostHTTPRequest,
    /** Cancels authentication wait, fetch and response body reading. */
    signal: AbortSignal,
  ): Promise<HostHTTPResponse>;
}

/** Host configuration for one API service. */
export interface HostHTTPOptions {
  /** Aborting this signal disposes the transport, canceling pending requests and rejecting future ones. */
  signal?: AbortSignal;
  /** Base URL whose `href` is concatenated with each allowed path. */
  baseUrl: URL;
  /** Adds authentication headers and returns the secret values to check for in responses. */
  authenticate(
    /** Request headers to update before sending. */
    headers: Headers,
    /** Signal for the current request. */
    signal: AbortSignal,
  ): Promise<readonly string[]>;
  /** Exact HTTP method and API path pairs the caller can use. */
  allowedRequests: readonly {
    /** HTTP method. */
    method: string;
    /** Path appended verbatim to `baseUrl.href`. */
    path: string;
  }[];
  /** Header names callers may supply, matched case-insensitively. Defaults to none. */
  allowedRequestHeaders?: readonly string[];
}

/** Creates a transport scoped to the host's configured requests. */
export function createHostHTTPTransport({
  signal: transportSignal,
  baseUrl,
  authenticate,
  allowedRequests,
  allowedRequestHeaders = [],
}: HostHTTPOptions): HostHTTPTransport {
  const targets = new Map(
    allowedRequests.map(({ method, path }) => [
      requestKey(method, path),
      baseUrl.href + path,
    ]),
  );

  const allowedHeaders = new Set(
    allowedRequestHeaders.map((name) => name.toLowerCase()),
  );

  return {
    async request({ method, path, body, headers: requestHeaders }, signal) {
      const url =
        typeof method === "string" && typeof path === "string"
          ? targets.get(requestKey(method, path))
          : null;
      if (url == null) throw new Error("HTTP request is outside the allowlist");

      const headers = new Headers();
      for (const [name, value] of Object.entries(requestHeaders ?? {})) {
        if (!allowedHeaders.has(name.toLowerCase())) {
          throw new Error("HTTP request header is outside the allowlist");
        }
        headers.set(name, value);
      }
      if (body != null && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      if (transportSignal != null) {
        signal = AbortSignal.any([transportSignal, signal]);
      }
      const secrets = await authenticateRequest(authenticate, headers, signal);
      if (signal.aborted) throw new Error("HTTP request canceled");
      let response: Response;
      try {
        response = await fetch(url, {
          method,
          headers,
          body,
          signal,
          redirect: "error",
          credentials: "omit",
        });
      } catch {
        if (signal.aborted) throw new Error("HTTP request canceled");
        throw new Error("HTTP request failed");
      }

      const responseBody = await response.text().catch(() => null);
      if (signal.aborted) throw new Error("HTTP request canceled");

      const entries = Array.from(response.headers.entries());
      if (
        secrets.some(
          (secret) =>
            secret !== "" &&
            (responseBody?.includes(secret) ||
              entries.some(
                ([name, value]) =>
                  name.includes(secret) || value.includes(secret),
              )),
        )
      ) {
        throw new Error("HTTP response contains credentials");
      }
      return {
        status: response.status,
        headers: Object.fromEntries(
          entries.map(([name, value]) => [name.toLowerCase(), value]),
        ),
        body: responseBody,
      };
    },
  };
}

function requestKey(method: string, path: string) {
  return JSON.stringify([method, path]);
}

function authenticateRequest(
  authenticate: HostHTTPOptions["authenticate"],
  headers: Headers,
  signal: AbortSignal,
) {
  return new Promise<readonly string[]>((resolve, reject) => {
    const cancel = () => reject(new Error("HTTP request canceled"));
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener("abort", cancel, { once: true });
    Promise.resolve()
      .then(() => {
        if (signal.aborted) return [];
        return authenticate(headers, signal);
      })
      .then(resolve, () => reject(new Error("HTTP authentication failed")))
      .finally(() => signal.removeEventListener("abort", cancel));
  });
}
