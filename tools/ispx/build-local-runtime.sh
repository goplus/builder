#!/bin/bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
    echo "Usage: $0 <spx-source-directory>" >&2
    exit 2
fi

spx_dir="$(cd -- "$1" && pwd -P)"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/xbuilder-spx-runtime.XXXXXX")"
keep_output=false
trap 'if [ "$keep_output" = false ]; then rm -rf -- "$build_dir"; fi' EXIT

spx_module=github.com/goplus/spx/v4
modfile="$build_dir/ispx.mod"
cp "$script_dir/go.mod" "$modfile"
cp "$script_dir/go.sum" "$build_dir/ispx.sum"
export GOWORK=off
go -C "$script_dir" mod edit -modfile "$modfile" "-replace=$spx_module=$spx_dir"
resolved_spx_dir="$(go -C "$script_dir" list -m -modfile "$modfile" -f '{{.Dir}}' "$spx_module")"
if [ "$resolved_spx_dir" != "$spx_dir" ]; then
    echo "Failed to resolve $spx_module to $spx_dir" >&2
    exit 1
fi

runtime_dir="$build_dir/runtime"
mkdir "$runtime_dir"
# Select the generic interpreter when exporting from revisions that still offer build profiles.
SPX_ISPX_PROFILE=base make -C "$spx_dir" export-web MODE=normal >&2
unzip -q "$spx_dir/spx_web.zip" -d "$runtime_dir"

goroot="$(go -C "$script_dir" env GOROOT)"
GOTOOLCHAIN=local GOOS=js GOARCH=wasm "$goroot/bin/go" -C "$script_dir" build -mod=mod -modfile "$modfile" \
    -trimpath -ldflags "-s -w" -o "$runtime_dir/ispx.wasm" .
cp "$goroot/lib/wasm/wasm_exec.js" "$runtime_dir/go.wasm.exec.js"
rm -f "$modfile" "$build_dir/ispx.sum" "$runtime_dir/ispx.wasm.br"

keep_output=true
printf '%s\n' "$runtime_dir"
