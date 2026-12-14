/// <reference lib="dom" />

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { normalizePath, type Plugin } from 'vite'

export function createIspxWasmPlugin(wasmPath: string, debug: boolean): Plugin {
  return {
    name: 'ispx-wasm',
    apply: 'build',
    async generateBundle(_options, bundle) {
      const originalName = normalizePath(path.relative(this.environment.config.root, wasmPath))
      const wasm = Object.values(bundle).find(
        (asset) => asset.type === 'asset' && asset.originalFileNames.includes(originalName)
      )
      if (wasm?.type !== 'asset' || typeof wasm.source === 'string') {
        const script = debug ? 'build-ispx-debug.sh' : 'build-wasm.sh'
        this.error(`Missing ${path.basename(wasmPath)}. Run ./${script} before building.`)
      }
      if (!debug) {
        return
      }

      const module = await WebAssembly.compile(wasm.source.slice())
      const [section] = WebAssembly.Module.customSections(module, 'sourceMappingURL')
      if (section == null) {
        this.error('Debug ispx Wasm is missing its sourceMappingURL section.')
      }

      // The generated map name fits in a single-byte Wasm string length.
      const bytes = new Uint8Array(section)
      const mapName = new TextDecoder().decode(bytes.subarray(1))
      if (bytes[0] >= 128 || bytes[0] !== bytes.length - 1 || !/^[\w.-]+\.map$/.test(mapName)) {
        this.error('Debug ispx Wasm has an invalid source map filename.')
      }

      this.emitFile({
        type: 'asset',
        fileName: path.posix.join(path.posix.dirname(wasm.fileName), mapName),
        source: await readFile(path.join(path.dirname(wasmPath), mapName))
      })
    }
  }
}
