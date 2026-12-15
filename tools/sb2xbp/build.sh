#!/bin/bash
set -e
cd "$(dirname "$0")"
GOOS=js GOARCH=wasm go build -trimpath -ldflags "-s -w" -o sb2xbp.wasm .
