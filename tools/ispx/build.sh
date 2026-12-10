#!/bin/bash
set -e

GOOS=js GOARCH=wasm go build -trimpath -ldflags "-s -w" -o ispx.wasm
# Generate the import manifest. Pass only PATH to stay within Go WASM's startup size limit.
env -i PATH="$PATH" "$(go env GOROOT)/lib/wasm/go_js_wasm_exec" ispx.wasm --list-imports > ispx-imports.json
