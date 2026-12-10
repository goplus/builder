#!/bin/bash
set -e

GOOS=js GOARCH=wasm go build -trimpath -ldflags "-s -w" -o ispx.wasm
"$(go env GOROOT)/lib/wasm/go_js_wasm_exec" ispx.wasm --list-imports > ispx-imports.json
