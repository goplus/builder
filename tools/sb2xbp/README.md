# Scratch import worker

The editor calls `convertScratchProject(file, signal)` in
[`gui/src/apis/project-conversion.ts`](../../gui/src/apis/project-conversion.ts).
Once the language server and preview engine are ready, the editor fetches
`sb2xbp.wasm` at low priority and compiles it in the background. Imports can
start earlier and share the same download and compiled module. A failed
prefetch is retried on demand. Each import uses a fresh Web Worker and Go
instance and keeps the SB2 or SB3 archive open until assembly finishes.

1. Go reads the original `project.json` bytes and inspects referenced media once.
   It detects file formats, repairs SVGs, adjusts Scratch 2 text and view boxes,
   and converts IMA ADPCM sounds to PCM. The manifest keys are ZIP entry names.
2. The GUI's authenticated API client posts the `project` and `manifest` parts
   to `/project-conversions/with-manifest`. Each part uses JSON or gzip,
   whichever is smaller. Type inference and script conversion run on the server.
3. The server returns a partial XBP with scripts, configuration, any required
   fonts and a temporary `asset-manifest.json`. Its `assets` object maps each
   XBP destination to one local ZIP entry. Several destinations can share a source.
4. Go validates the mapping, replaces it with the prepared media and returns
   an XBP Blob. It copies unchanged ZIP members without recompressing them.
   Cancellation terminates the worker and aborts any pending request.

Deploy the [manifest endpoint](../../docs/openapi.yaml) before enabling this GUI.
A failed import never retries by uploading the original archive.

## Build and test

Run from the repository root with the GUI dependencies installed and the same
Go toolchain for the worker and `wasm_exec.js`.

```sh
(cd tools/sb2xbp && go test ./...)
(cd gui && ./build-wasm.sh)
(cd gui && pnpm exec vitest run src/apis/project-conversion*.test.ts src/models/common/xbp.test.ts)
```

The worker test executes the built WASM. For a quick rebuild of this module
alone, run `./build.sh` here and copy `sb2xbp.wasm` to `../../gui/src/assets/wasm/`.
The checked-in text measurements come from the Scratch render fonts.
`genmetrics.go` documents how to regenerate them from the font files.
The worker estimates non-ASCII text widths and font fallback coverage.

## Limits

The endpoint accepts up to 32 MiB of decoded JSON across both parts.
The worker limits each archive and expanded content to 1 GiB, with up to
50,000 entries, 32 MiB per SVG and 64 MiB per ADPCM data chunk. It uses
`FileReaderSync` in a dedicated worker for range reads. Browser memory still
limits the final import because the editor expands the completed XBP.
