export interface HostHTTPResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface HostHTTPTransport {
  request(
    method: string,
    path: string,
    body: string | null,
    signal: AbortSignal,
  ): Promise<HostHTTPResponse>;
}

interface HostHTTPOptions {
  baseUrl: URL;
  getAccessToken(): Promise<string | null>;
  allowedRequests: readonly { method: string; path: string }[];
}

export function createHostHTTPTransport({
  baseUrl,
  getAccessToken,
  allowedRequests,
}: HostHTTPOptions): HostHTTPTransport {
  const base = baseUrl.href.replace(/\/$/, "");
  const targets = new Map(
    allowedRequests.map(({ method, path }) => [
      requestKey(method, path),
      base + path,
    ]),
  );

  return {
    async request(method, path, body, signal) {
      const url =
        typeof method === "string" && typeof path === "string"
          ? targets.get(requestKey(method, path))
          : null;
      if (url == null) throw new Error("HTTP request is outside the allowlist");

      const token = await getToken(getAccessToken, signal);
      if (signal.aborted) throw new Error("HTTP request canceled");
      if (token == null || token === "")
        throw new Error("HTTP authentication is unavailable");
      let response: Response;
      let responseBody: string;
      try {
        const headers = new Headers({ Authorization: "Bearer " + token });
        if (body != null) headers.set("Content-Type", "application/json");
        response = await fetch(url, {
          method,
          headers,
          body,
          signal,
          redirect: "error",
          credentials: "omit",
        });
        responseBody = await response.text();
      } catch {
        if (signal.aborted) throw new Error("HTTP request canceled");
        throw new Error("HTTP request failed");
      }

      const entries = Array.from(response.headers.entries());
      if (
        responseBody.includes(token) ||
        entries.some(
          ([name, value]) => name.includes(token) || value.includes(token),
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

function getToken(
  getAccessToken: HostHTTPOptions["getAccessToken"],
  signal: AbortSignal,
) {
  return new Promise<string | null>((resolve, reject) => {
    const cancel = () => reject(new Error("HTTP request canceled"));
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener("abort", cancel, { once: true });
    Promise.resolve()
      .then(() => {
        if (signal.aborted) return null;
        return getAccessToken();
      })
      .then(resolve, () => reject(new Error("HTTP authentication failed")))
      .finally(() => signal.removeEventListener("abort", cancel));
  });
}
