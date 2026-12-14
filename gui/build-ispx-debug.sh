#!/bin/bash
set -e

cd "$(dirname "$0")/../tools/ispx"
exec go run ./debug -o ../../gui/src/assets/wasm/ispx-debug.wasm
