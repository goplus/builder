//go:build js && wasm

package wasmtrans

import (
	"errors"
	"strings"
	"syscall/js"
	"testing"
	"time"

	"github.com/goplus/builder/tools/ai"
	"github.com/goplus/builder/tools/hosthttp"
)

func TestUnreadableResponseBody(t *testing.T) {
	response := map[string]any{
		"headers": map[string]any{"retry-after": "2"},
		"body":    nil,
	}
	request := js.FuncOf(func(js.Value, []js.Value) any {
		return js.Global().Get("Promise").Call("resolve", response)
	})
	defer request.Release()
	transport := New(hosthttp.NewClient(js.ValueOf(map[string]any{"request": request})))
	interact := func(status int) error {
		response["status"] = status
		_, err := transport.Interact(t.Context(), ai.Request{})
		return err
	}

	err := interact(429)
	if rateLimit, ok := errors.AsType[*ai.TooManyRequestsError](err); !ok || rateLimit.RetryAfter != 2*time.Second {
		t.Fatalf("expected rate limit with 2s delay, got %v", err)
	}
	err = interact(503)
	if _, ok := errors.AsType[*ai.RetryableError](err); !ok {
		t.Fatalf("expected retryable error, got %v", err)
	}
	if err := interact(200); err == nil || !strings.Contains(err.Error(), "failed to read response body") {
		t.Fatalf("expected body read error, got %v", err)
	}
}
