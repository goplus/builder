# spxls

Builds XBuilder's shared browser-side XGo language server from `github.com/goplus/xgolsw`.
The directory and artifact names are historical: the same WASM server serves SPX, Tutorial, and ordinary XGo
workspaces. Classfile registration is supplied per server instance by the caller.

The application-specific part is the package-data archive: it bundles the SPX SDK and engine, the AI and run state
extensions, and the Tutorial SDK. The archive is shared by every workspace, so lesson programs also see the run state
extension, though only the game runtime (`../ispx`) can run it. Standard language features for another class framework
require its package data and classfile registration. Framework-specific semantics may require an upstream adapter. The
upstream server includes an SPX semantic adapter, activated only when the workspace registers the SPX framework.

## Upgrade

Steps to upgrade the `xgolsw` module:

```bash
go get github.com/goplus/xgolsw
go mod tidy
XGOLSW_DIR="$(GOOS=js GOARCH=wasm go list -f '{{.Dir}}' github.com/goplus/xgolsw)"
cp "${XGOLSW_DIR}/index.d.ts" ./xgolsw.d.ts
```

Review changes to `xgolsw.d.ts` against the public exports in `index.ts`. Check xgolsw's server implementation
for changes to the custom commands and notifications described in `protocol.ts`.

The GUI imports the WASM declarations, transport-independent JSON-RPC client, and XGo's LSP extensions from
`@xbuilder/spxls`. The GUI owns the Worker, project synchronization, and conversion between LSP and editor coordinates.

`build.sh` packages the spx SDK, its engine package, XBuilder's AI and run state extensions, and the Tutorial SDK. Standard and XGo builtin package data
are embedded in xgolsw. The frontend Worker supplies the additional archive and classfile registration to each language
server instance. Keep SPX registration aligned with `../ispx/main.go` and Tutorial registration aligned with
`../tutorial/gox.mod` when changing the SDKs or auto-imported packages.

Rebuild the WASM assets, check the tool and GUI types, and run the Worker integration tests from `gui`:

```bash
cd ../../gui
pnpm install --frozen-lockfile
./build-wasm.sh
pnpm run type-check
pnpm exec vitest --run src/components/xgo-code-editor/lsp/worker.test.ts \
  src/components/editor/game/spx-code-editor/lsp/worker.test.ts src/components/editor/playground-lesson/lsp.test.ts
```
