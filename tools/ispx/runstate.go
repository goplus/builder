//go:build js && wasm

package main

import (
	"syscall/js"

	"github.com/goplus/builder/tools/runstate/store"
	"github.com/goplus/builder/tools/runstate/webstorage"
)

func init() {
	store.Use(store.Unavailable)
	js.Global().Set("xbuilder_set_project_key", js.FuncOf(setProjectKey))
}

// setProjectKey sets the key of the project being run from JavaScript. Entries
// of runstate belong to that project until it is set again. An empty key leaves
// the run without storage.
func setProjectKey(this js.Value, args []js.Value) any {
	key := ""
	if len(args) > 0 && args[0].Type() == js.TypeString {
		key = args[0].String()
	}
	store.Use(webstorage.Session(key))
	return nil
}
