//go:build js && wasm

package webstorage

import (
	"fmt"
	"syscall/js"

	"github.com/goplus/builder/tools/runstate/store"
)

// Session returns a store that keeps the entries of the project identified by
// projectKey in the session storage of the window, or [store.Unavailable] when
// projectKey is empty or the window has no session storage.
func Session(projectKey string) store.Store {
	if projectKey == "" {
		return store.Unavailable
	}
	storage, ok := sessionStorage()
	if !ok {
		return store.Unavailable
	}
	return New(storage, projectKey)
}

// sessionStorage returns the session storage of the window. Reading it
// throws when the browser denies storage access.
func sessionStorage() (storage jsStorage, ok bool) {
	defer func() {
		if recover() != nil {
			ok = false
		}
	}()
	value := getProperty(js.Global(), "sessionStorage")
	if value.Type() != js.TypeObject {
		return jsStorage{}, false
	}
	return jsStorage{value}, true
}

// getProperty reads a property like [js.Value.Get], but a getter that throws
// panics in Go instead of unwinding through the Go runtime.
func getProperty(v js.Value, name string) js.Value {
	return js.Global().Get("Reflect").Call("get", v, name)
}

// jsStorage adapts a JavaScript Storage object to [Storage].
type jsStorage struct {
	value js.Value
}

// call calls a method of the storage. It returns an error when the method
// throws.
func (s jsStorage) call(method string, args ...any) (result js.Value, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("runstate: %v", r)
		}
	}()
	return s.value.Call(method, args...), nil
}

// Length returns 0 when the storage cannot be read.
func (s jsStorage) Length() (n int) {
	defer func() {
		if recover() != nil {
			n = 0
		}
	}()
	return getProperty(s.value, "length").Int()
}

func (s jsStorage) Key(index int) (string, bool) {
	key, err := s.call("key", index)
	if err != nil || key.Type() != js.TypeString {
		return "", false
	}
	return key.String(), true
}

func (s jsStorage) GetItem(key string) (string, bool) {
	value, err := s.call("getItem", key)
	if err != nil || value.Type() != js.TypeString {
		return "", false
	}
	return value.String(), true
}

func (s jsStorage) SetItem(key, value string) error {
	_, err := s.call("setItem", key, value)
	return err
}

func (s jsStorage) RemoveItem(key string) {
	s.call("removeItem", key)
}
