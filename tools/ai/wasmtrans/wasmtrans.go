//go:build js && wasm

// Package wasmtrans provides a Transport implementation for AI interactions
// within a WebAssembly (Wasm) environment, typically running in a browser.
package wasmtrans

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"syscall/js"
	"time"

	"github.com/goplus/builder/tools/ai"
)

type wasmTransport struct {
	request js.Value
}

// New creates a transport backed by a host function that takes a path, a JSON
// body and an AbortSignal, and returns a Promise for the HTTP response.
func New(request js.Value) ai.Transport {
	return &wasmTransport{request: request}
}

// Interact implements [ai.Transport].
func (t *wasmTransport) Interact(ctx context.Context, req ai.Request) (ai.Response, error) {
	reqBody, err := json.Marshal(req)
	if err != nil {
		return ai.Response{}, fmt.Errorf("failed to marshal request: %w", err)
	}

	var resp ai.Response
	if err := t.fetchAndParse(ctx, "/turns", reqBody, &resp); err != nil {
		return ai.Response{}, err
	}
	return resp, nil
}

// Archive implements [ai.Transport].
func (t *wasmTransport) Archive(ctx context.Context, turns []ai.Turn, existingArchive string) (ai.ArchivedHistory, error) {
	reqBody, err := json.Marshal(map[string]any{
		"turns":           turns,
		"existingArchive": existingArchive,
	})
	if err != nil {
		return ai.ArchivedHistory{}, fmt.Errorf("failed to marshal archive request: %w", err)
	}

	var resp ai.ArchivedHistory
	if err := t.fetchAndParse(ctx, "/archives", reqBody, &resp); err != nil {
		return ai.ArchivedHistory{}, err
	}
	return resp, nil
}

// fetchAndParse calls the host and parses the JSON response into the target.
func (t *wasmTransport) fetchAndParse(ctx context.Context, path string, body []byte, result any) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	jsAbortController := js.Global().Get("AbortController").New()
	defer context.AfterFunc(ctx, func() {
		jsAbortController.Call("abort")
	})()

	jsResp, err := awaitPromise(ctx, t.request.Invoke(path, string(body), jsAbortController.Get("signal")))
	if err != nil {
		return fmt.Errorf("failed to fetch: %w", err)
	}

	if !jsResp.Get("ok").Bool() {
		status := jsResp.Get("status").Int()
		statusText := jsResp.Get("statusText").String()
		var retryAfter time.Duration
		if headers := jsResp.Get("headers"); headers.Truthy() {
			headerValue := headers.Call("get", "Retry-After")
			if headerValue.Truthy() {
				retryAfter = ai.RetryAfterFromHeader(headerValue.String())
			}
		}

		bodyTextVal, bodyErr := awaitPromise(ctx, jsResp.Call("text"))
		if bodyErr != nil {
			return classifyResponseError(status, retryAfter, fmt.Errorf("failed to fetch with status %d %s (and failed to read error body: %w)", status, statusText, bodyErr))
		}

		return classifyResponseError(status, retryAfter, fmt.Errorf("failed to fetch with status %d %s: %s", status, statusText, bodyTextVal.String()))
	}

	bodyTextValue, err := awaitPromise(ctx, jsResp.Call("text"))
	if err != nil {
		return fmt.Errorf("failed to read response body: %w", err)
	}

	decoder := json.NewDecoder(strings.NewReader(bodyTextValue.String()))
	decoder.UseNumber()
	if err := decoder.Decode(result); err != nil {
		return fmt.Errorf("failed to unmarshal response json: %w", err)
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		if err == nil {
			return fmt.Errorf("failed to unmarshal response json: unexpected trailing data at byte %d", decoder.InputOffset())
		}
		return fmt.Errorf("failed to unmarshal response json: %w", err)
	}
	return nil
}

// classifyResponseError classifies a failed fetch response for retry handling.
func classifyResponseError(status int, retryAfter time.Duration, err error) error {
	switch {
	case status == 429:
		return &ai.TooManyRequestsError{RetryAfter: retryAfter, Err: err}
	case status >= 400 && status < 500:
		return &ai.ClientError{StatusCode: status, RetryAfter: retryAfter, Err: err}
	case status >= 500:
		return &ai.RetryableError{Err: err}
	default:
		return err
	}
}
