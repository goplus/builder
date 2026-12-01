# Building WebAssembly

Run `./build-wasm.sh` from `gui` to build the language server, SPX interpreter,
and tutorial executor with the Go SDK on `PATH`. The default interpreter uses icall.

## Patch mode

The interpreter can instead use a Go SDK rebuilt with reflectx's `iface_patch`:

```sh
cd gui
SPX_PATCH_GOROOT=/opt/go-patched ./build-wasm.sh
```

This also works with `tools/ispx/build.sh` and `pnpm dev`. The patched SDK and
`goplus.ifacefuncval` tag apply only to `ispx.wasm`; other modules and
`wasm_exec.js` continue to use the default SDK.

The pinned SPX module backports the icall guard onto v4.0.3 to keep its runtime
bindings compatible with the `@xgo-pkgs/spx` 4.0.3 assets.

Prepare a separate SDK following SPX's
[patch mode instructions](https://github.com/goplus/spx/blob/dev/cmd/ispx/README.md#patch-mode).
Use the same Go version for both SDKs (Go 1.26.10 for Docker and Vercel),
including the full `make.bash` rebuild after applying `iface_patch`.

The build checks compiler/assembler support and matching versions, and sets
`GOTOOLCHAIN=local` for the patched command. Patch mode requires `GOFLAGS` without
`-tags`; other flags are preserved. A global patch tag would affect modules
using different reflectx versions.

## Docker

Create an SDK-image directory containing the prepared Linux SDK as `go-patched`
and this `Dockerfile`:

```dockerfile
FROM golang:1.26.10
COPY go-patched /opt/go-patched
```

Build the SDK image, then run the Builder build from the repository root:

```sh
docker build -t builder-go-patched:1.26.10 /path/to/sdk-image
docker build -f gui/build/Dockerfile \
  --build-arg GO_BASE_IMAGE=builder-go-patched:1.26.10 \
  --build-arg SPX_PATCH_GOROOT=/opt/go-patched .
```

Omit `SPX_PATCH_GOROOT` for the default build. The Account image needs no patched SDK.

## Vercel

The default install script installs only stock Go. Customize the install command
after `vercel-install.sh` to prepare a separate patched Go 1.26.10 SDK, keeping
`/usr/local/go` unchanged, and set `SPX_PATCH_GOROOT` for the build phase.
The SDK must exist at that path in the build environment; an install-phase
temporary directory may not survive a change of environment. A missing or
unpatched SDK fails the build instead of installing one or falling back to icall.
