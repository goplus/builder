#!/bin/bash
set -e
go generate ./...
GOOS=js GOARCH=wasm go build -trimpath -ldflags "-s -w" -o xgoexec.wasm
"$(go env GOROOT)/lib/wasm/go_js_wasm_exec" xgoexec.wasm --list-imports > xgoexec-imports.json
