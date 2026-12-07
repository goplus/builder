//go:build js && wasm

package main

import (
	"fmt"
	"syscall/js"

	"github.com/goplus/builder/tools/runstate/store"
)

func init() {
	store.Use(store.Unavailable)
	js.Global().Set("xbuilder_set_run_identity", js.FuncOf(setRunIdentity))
}

// setRunIdentity sets the run identity from JavaScript. Entries of runstate
// belong to it until it is set again. An empty identity leaves the run without
// storage.
func setRunIdentity(this js.Value, args []js.Value) any {
	identity := ""
	if len(args) > 0 && args[0].Type() == js.TypeString {
		identity = args[0].String()
	}
	store.Use(runStateStoreFor(identity))
	return nil
}

func runStateStoreFor(identity string) store.Store {
	if identity == "" {
		return store.Unavailable
	}
	storage, ok := sessionStorage()
	if !ok {
		return store.Unavailable
	}
	return newRunStateStore(storage, identity)
}

// sessionStorage returns the session storage of the runner window. Reading it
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

// jsStorage adapts a JavaScript Storage object to [webStorage].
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
