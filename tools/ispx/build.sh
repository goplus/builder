#!/bin/bash
set -euo pipefail

patch_root="${SPX_PATCH_GOROOT:-}"
if [ -n "$patch_root" ]; then
    patch_root="$(cd -- "$patch_root" && pwd)"
fi
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

go_cmd=(go)
build_flags=(-trimpath -ldflags "-s -w")
if [ -n "$patch_root" ]; then
    go_cmd=(env GOROOT="$patch_root" GOTOOLCHAIN=local "$patch_root/bin/go")
    for tool in compile asm; do
        if ! "${go_cmd[@]}" tool "$tool" -ifacefuncval -V >/dev/null 2>&1; then
            echo "SPX_PATCH_GOROOT has no patched $tool; rebuild the SDK with reflectx/iface_patch." >&2
            exit 1
        fi
    done
    go_version="$(go env GOVERSION)"
    patch_version="$("${go_cmd[@]}" env GOVERSION)"
    if [ "$go_version" != "$patch_version" ]; then
        echo "Patched Go version $patch_version must match $go_version used by the other WASM assets." >&2
        exit 1
    fi
    case "$(go env GOFLAGS)" in
        *-tags*) echo "Patch mode requires GOFLAGS without -tags." >&2; exit 1 ;;
    esac
    build_flags+=(-tags=goplus.ifacefuncval)
fi

GOOS=js GOARCH=wasm "${go_cmd[@]}" build "${build_flags[@]}" -o ispx.wasm
