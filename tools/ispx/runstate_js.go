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
	value := js.Global().Get("sessionStorage")
	if value.Type() != js.TypeObject {
		return jsStorage{}, false
	}
	return jsStorage{value}, true
}

// jsStorage adapts a JavaScript Storage object to [webStorage].
type jsStorage struct {
	value js.Value
}

func (s jsStorage) Length() int {
	return s.value.Get("length").Int()
}

func (s jsStorage) Key(index int) (string, bool) {
	key := s.value.Call("key", index)
	if key.Type() != js.TypeString {
		return "", false
	}
	return key.String(), true
}

func (s jsStorage) GetItem(key string) (string, bool) {
	value := s.value.Call("getItem", key)
	if value.Type() != js.TypeString {
		return "", false
	}
	return value.String(), true
}

func (s jsStorage) SetItem(key, value string) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("runstate: %v", r)
		}
	}()
	s.value.Call("setItem", key, value)
	return nil
}

func (s jsStorage) RemoveItem(key string) {
	s.value.Call("removeItem", key)
}
