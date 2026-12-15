/// <reference lib="webworker" />

import { inflateSync } from 'fflate'
import '@/assets/wasm/wasm_exec.js'
import type { ScratchImport } from './project-conversion'

declare const self: DedicatedWorkerGlobalScope & {
  scratchFile: File
  inflateScratch(offset: number, length: number, size: number): Uint8Array
}
declare class Go {
  importObject: WebAssembly.Imports
  exit(code: number): void
  run(instance: WebAssembly.Instance): Promise<void>
}

// One Go instance per import. Go installs the handler for the partial XBP
// before posting the compile request, then exits once assembly is complete.
self.onmessage = async ({ data: { file, module } }: MessageEvent<ScratchImport>) => {
  try {
    self.scratchFile = file
    // Inflate large SVGs directly from the File. The extra byte lets Go
    // distinguish a size mismatch from an exactly full output buffer.
    const reader = new FileReaderSync()
    self.inflateScratch = (offset, length, size) => {
      const bytes = reader.readAsArrayBuffer(file.slice(offset, offset + length))
      return inflateSync(new Uint8Array(bytes), { out: new Uint8Array(size + 1) })
    }
    const go = new Go()
    go.exit = (code) => {
      if (code !== 0) self.postMessage({ type: 'error', message: `Scratch converter exited with code ${code}` })
    }
    const instance = await WebAssembly.instantiate(module, go.importObject)
    await go.run(instance)
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
