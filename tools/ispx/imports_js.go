//go:build js && wasm

package main

import (
	"path"
	"syscall/js"
)

// Validate project source before it reaches ixgo. Native engine code and ixgo's
// own package patches can continue to use the packages restricted to projects.
func installProjectImportCheck() {
	global := js.Global()
	build := global.Get("ispx_build")
	global.Set("ispx_build", js.FuncOf(func(_ js.Value, args []js.Value) any {
		if len(args) == 0 || args[0].Type() != js.TypeObject {
			return build.Invoke()
		}

		files := args[0]
		keys := global.Get("Object").Call("keys", files)
		uint8Array := global.Get("Uint8Array")
		for i := range keys.Length() {
			filename := keys.Index(i).String()
			switch path.Ext(filename) {
			case ".spx", ".xgo", ".gop", ".gox", ".go":
			default:
				continue
			}
			bytes := files.Get(filename)
			if bytes.InstanceOf(global.Get("ArrayBuffer")) {
				bytes = uint8Array.New(bytes)
			}
			if !bytes.InstanceOf(uint8Array) {
				return global.Get("Error").New("unsupported file value type for " + filename)
			}
			source := make([]byte, bytes.Length())
			js.CopyBytesToGo(source, bytes)
			if err := checkProjectImports(filename, source); err != nil {
				return global.Get("Error").New(err.Error())
			}
		}
		return build.Invoke(files)
	}))
}
