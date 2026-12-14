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
	"time"

	"github.com/goplus/builder/tools/ai"
	"github.com/goplus/builder/tools/hosthttp"
)

type wasmTransport struct {
	client *hosthttp.Client
}

// New creates an AI transport using the given non-nil host HTTP client.
// The host must allow POST /turns and POST /archives relative to its AI API base.
func New(client *hosthttp.Client) ai.Transport {
	return &wasmTransport{client: client}
}

// Interact implements [ai.Transport].
func (t *wasmTransport) Interact(ctx context.Context, req ai.Request) (ai.Response, error) {
	reqBody, err := json.Marshal(req)
	if err != nil {
		return ai.Response{}, fmt.Errorf("failed to marshal request: %w", err)
	}

	var resp ai.Response
	if err := t.request(ctx, "/turns", reqBody, &resp); err != nil {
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
	if err := t.request(ctx, "/archives", reqBody, &resp); err != nil {
		return ai.ArchivedHistory{}, err
	}
	return resp, nil
}

func (t *wasmTransport) request(ctx context.Context, path string, body []byte, result any) error {
	resp, err := t.client.Do(ctx, hosthttp.Request{Method: "POST", Path: path, Body: body})
	if err != nil {
		return fmt.Errorf("failed to request AI interaction: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		retryAfter := ai.RetryAfterFromHeader(resp.Headers["retry-after"])
		var apiError struct {
			Code int    `json:"code"`
			Msg  string `json:"msg"`
		}
		err := fmt.Errorf("AI interaction request failed with HTTP status %d", resp.StatusCode)
		if resp.Body == nil {
			err = fmt.Errorf("%w: failed to read response body", err)
		} else if json.Unmarshal([]byte(*resp.Body), &apiError) == nil && apiError.Code/100 == resp.StatusCode && apiError.Msg != "" {
			err = fmt.Errorf("%w (code %d): %s", err, apiError.Code, apiError.Msg)
		}
		return classifyResponseError(resp.StatusCode, retryAfter, err)
	}

	if resp.Body == nil {
		return fmt.Errorf("failed to read response body")
	}
	decoder := json.NewDecoder(strings.NewReader(*resp.Body))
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
