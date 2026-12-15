import { promiseForSignal } from '@/utils/disposable'
import { memoizeAsync } from '@/utils/utils'
import { client } from './common'

export type ScratchImport = { file: File; module: WebAssembly.Module }
type Prepared = { type: 'compile'; project: Blob; manifest: Blob }
type Completed = { type: 'done'; xbp: Blob }
type ConversionMessage = Prepared | Completed | { type: 'error'; message: string }

// Share the in-flight download and compiled code, never a project's Go runtime.
const loadConverter = memoizeAsync(
  async (priority: RequestPriority) => {
    const url = new URL('@/assets/wasm/sb2xbp.wasm', import.meta.url).href
    const response = await fetch(url, { priority })
    if (!response.ok) throw new Error(`Failed to load sb2xbp.wasm (${response.status})`)
    return WebAssembly.compileStreaming(response)
  },
  () => 'sb2xbp'
)

export function prefetchScratchConverter() {
  return loadConverter('low').catch(() => {
    // A failed prefetch is evicted by memoizeAsync. Retry on the next import.
  })
}

function exchange(worker: Worker, input: ScratchImport | Blob, signal?: AbortSignal) {
  signal?.throwIfAborted()
  let abort: () => void
  return new Promise<Prepared | Completed>((resolve, reject) => {
    abort = () => reject(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => reject(new Error(event.message))
    worker.onmessageerror = () => reject(new Error('Invalid Scratch conversion worker message'))
    worker.onmessage = ({ data }: MessageEvent<ConversionMessage>) => {
      if (data.type === 'error') reject(new Error(data.message))
      else resolve(data)
    }
    worker.postMessage(input)
  }).finally(() => signal?.removeEventListener('abort', abort))
}

/** Convert one SB2/SB3 file. Only the two JSON parts leave the browser. */
export async function convertScratchProject(file: File, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted()
  const pending = loadConverter('auto')
  const module = await (signal == null ? pending : Promise.race([pending, promiseForSignal(signal)]))
  const worker = new Worker(new URL('./project-conversion.worker.ts', import.meta.url), { type: 'module' })
  try {
    const prepared = await exchange(worker, { file, module }, signal)
    if (prepared.type !== 'compile') throw new Error('Expected Scratch project metadata')

    // Use the shared client for credentials, tracing and API errors.
    const form = new FormData()
    form.append('project', prepared.project, 'project.json')
    form.append('manifest', prepared.manifest, 'manifest.json')
    const partial = await client.postBinary('/project-conversions/with-manifest', form, { signal, timeout: 60_000 })
    if (partial == null) throw new Error('Empty Scratch conversion response')

    const result = await exchange(worker, partial, signal)
    if (result.type !== 'done') throw new Error('Expected a complete XBP')
    return result.xbp
  } finally {
    worker.terminate()
  }
}
