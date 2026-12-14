#!/bin/bash
set -e
go generate ./...
GOOS=js GOARCH=wasm go build -trimpath -ldflags "-s -w" -o xgoexec.wasm
# Generate the import manifest. Pass only PATH to stay within Go WASM's startup size limit.
env -i PATH="$PATH" "$(go env GOROOT)/lib/wasm/go_js_wasm_exec" xgoexec.wasm --list-imports > xgoexec-imports.json
