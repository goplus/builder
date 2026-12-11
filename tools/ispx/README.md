# SPX browser runtime

Run `./build.sh` to build `ispx.wasm` and generate `ispx-imports.json` for the
Web Game Project editor. This step uses Node.js through Go's WASM runner.

To inspect the import paths in an existing build, run:

```sh
"$(go env GOROOT)/lib/wasm/go_js_wasm_exec" ispx.wasm --list-imports
```

The command prints a sorted JSON array containing the paths registered with
ixgo and the built-in `unsafe` path, then exits. The editor uses the generated
list to diagnose unsupported direct imports.
