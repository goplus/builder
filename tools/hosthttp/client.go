//go:build js && wasm

// Package hosthttp calls an HTTP transport provided by the browser host.
package hosthttp

import (
	"context"
	"errors"
	"syscall/js"
)

type Client struct {
	transport js.Value
}

type Response struct {
	StatusCode int
	Headers    map[string]string
	Body       []byte
}

func NewClient(transport js.Value) *Client {
	return &Client{transport: transport}
}

func (c *Client) Do(ctx context.Context, method, path string, body []byte) (Response, error) {
	if err := ctx.Err(); err != nil {
		return Response{}, err
	}
	controller := js.Global().Get("AbortController").New()
	var payload any
	if body != nil {
		payload = string(body)
	}
	promise := c.transport.Call("request", method, path, payload, controller.Get("signal"))

	type outcome struct {
		response js.Value
		err      error
	}
	done := make(chan outcome, 1)
	var resolve, reject js.Func
	release := func() {
		resolve.Release()
		reject.Release()
	}
	resolve = js.FuncOf(func(_ js.Value, args []js.Value) any {
		defer release()
		done <- outcome{response: args[0]}
		return nil
	})
	reject = js.FuncOf(func(_ js.Value, _ []js.Value) any {
		defer release()
		done <- outcome{err: errors.New("host HTTP request failed")}
		return nil
	})
	promise.Call("then", resolve, reject)

	select {
	case <-ctx.Done():
		// The host settles the promise on abort. Keep callbacks registered until then.
		controller.Call("abort")
		return Response{}, ctx.Err()
	case result := <-done:
		if err := ctx.Err(); err != nil {
			controller.Call("abort")
			return Response{}, err
		}
		if result.err != nil {
			return Response{}, result.err
		}
		return readResponse(result.response), nil
	}
}

func readResponse(value js.Value) Response {
	headers := make(map[string]string)
	headerObject := value.Get("headers")
	keys := js.Global().Get("Object").Call("keys", headerObject)
	for i := 0; i < keys.Length(); i++ {
		name := keys.Index(i).String()
		headers[name] = headerObject.Get(name).String()
	}
	return Response{
		StatusCode: value.Get("status").Int(),
		Headers:    headers,
		Body:       []byte(value.Get("body").String()),
	}
}
