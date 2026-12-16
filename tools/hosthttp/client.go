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

// Request describes an HTTP request to the browser host.
type Request struct {
	// Method and Path must match a request allowed by the host.
	Method string
	Path   string
	// Headers must use names allowed by the host.
	Headers map[string]string
	// Body contains the request text. A nil slice omits the body.
	Body []byte
}

// Response holds the HTTP status, browser-visible headers, and response text.
type Response struct {
	StatusCode int
	Headers    map[string]string
	// Body is nil if reading the response body failed.
	Body *string
}

func NewClient(transport js.Value) *Client {
	return &Client{transport: transport}
}

func (c *Client) Do(ctx context.Context, req Request) (Response, error) {
	if err := ctx.Err(); err != nil {
		return Response{}, err
	}
	controller := js.Global().Get("AbortController").New()
	request := map[string]any{"method": req.Method, "path": req.Path, "body": nil}
	if req.Body != nil {
		request["body"] = string(req.Body)
	}
	if len(req.Headers) > 0 {
		headers := make(map[string]any, len(req.Headers))
		for name, value := range req.Headers {
			headers[name] = value
		}
		request["headers"] = headers
	}
	promise := c.transport.Call("request", request, controller.Get("signal"))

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
	reject = js.FuncOf(func(_ js.Value, args []js.Value) any {
		defer release()
		message := "host HTTP request failed"
		if len(args) > 0 && args[0].Type() == js.TypeObject {
			if value := args[0].Get("message"); value.Type() == js.TypeString && value.String() != "" {
				message = value.String()
			}
		}
		done <- outcome{err: errors.New(message)}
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
	resp := Response{
		StatusCode: value.Get("status").Int(),
		Headers:    headers,
	}
	if body := value.Get("body"); !body.IsNull() {
		resp.Body = new(body.String())
	}
	return resp
}
