// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { client } from './common'
import type { ScratchImport } from './project-conversion'

vi.mock('./common', () => ({ client: { postBinary: vi.fn() } }))

const input = new File(['media'], 'demo.sb3')
const prepared = {
  type: 'compile',
  project: new Blob(['project'], { type: 'application/gzip' }),
  manifest: new Blob(['{}'], { type: 'application/json' })
}
const partial = new Blob(['partial'])
const xbp = new Blob(['complete'])
const module = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))

class ImportWorker {
  onmessage!: (event: { data: unknown }) => void
  onmessageerror!: () => void
  onerror!: (event: { message: string }) => void
  terminate = vi.fn()
  postMessage = vi.fn((data: ScratchImport | Blob) => {
    this.onmessage({ data: data instanceof Blob ? { type: 'done', xbp } : prepared })
  })
}

describe('convertScratchProject', () => {
  let worker: ImportWorker
  let convertScratchProject: typeof import('./project-conversion').convertScratchProject
  let prefetchScratchConverter: typeof import('./project-conversion').prefetchScratchConverter
  beforeEach(async () => {
    vi.resetModules()
    ;({ convertScratchProject, prefetchScratchConverter } = await import('./project-conversion'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
    vi.spyOn(WebAssembly, 'compileStreaming').mockResolvedValue(module)
    worker = new ImportWorker()
    vi.stubGlobal(
      'Worker',
      vi.fn(
        class {
          constructor() {
            return worker
          }
        }
      )
    )
    vi.mocked(client.postBinary).mockReset().mockResolvedValue(partial)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('sends only the two JSON parts and returns the reassembled XBP', async () => {
    const { signal } = new AbortController()
    expect(await convertScratchProject(input, signal)).toBe(xbp)
    expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('sb2xbp.wasm'), { priority: 'auto' })
    expect(worker.postMessage.mock.calls).toEqual([[{ file: input, module }], [partial]])
    expect(client.postBinary).toHaveBeenCalledExactlyOnceWith(
      '/project-conversions/with-manifest',
      expect.any(FormData),
      {
        signal,
        timeout: 60_000
      }
    )
    const form = vi.mocked(client.postBinary).mock.calls[0][1]
    expect([...form.keys()]).toEqual(['project', 'manifest'])
    expect(form.get('project')).toMatchObject({ name: 'project.json', type: 'application/gzip' })
    expect(form.get('manifest')).toMatchObject({ name: 'manifest.json', type: 'application/json' })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('shares an in-flight low priority prefetch and reuses the compiled module across imports', async () => {
    const prefetch = prefetchScratchConverter()
    expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('sb2xbp.wasm'), { priority: 'low' })
    expect(Worker).not.toHaveBeenCalled()
    await Promise.all([prefetch, convertScratchProject(input)])
    await convertScratchProject(input)
    expect(fetch).toHaveBeenCalledOnce()
    expect(WebAssembly.compileStreaming).toHaveBeenCalledOnce()
    expect(Worker).toHaveBeenCalledTimes(2)
    expect(worker.postMessage.mock.calls[2][0]).toMatchObject({ file: input, module })
  })

  it('retries a failed prefetch on demand and reports a missing binary', async () => {
    vi.mocked(fetch)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
    await prefetchScratchConverter()
    await expect(convertScratchProject(input)).rejects.toThrow('Failed to load sb2xbp.wasm (404)')
    expect(Worker).not.toHaveBeenCalled()
    await expect(convertScratchProject(input)).resolves.toBe(xbp)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('allows canceling one import without canceling a shared download', async () => {
    const controller = new AbortController()
    const pending = convertScratchProject(input, controller.signal)
    controller.abort()
    await expect(pending).rejects.toBe(controller.signal.reason)
    expect(Worker).not.toHaveBeenCalled()
    await expect(convertScratchProject(input)).resolves.toBe(xbp)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('propagates API failures without falling back to a file upload', async () => {
    const failure = new Error('Quota exceeded')
    vi.mocked(client.postBinary).mockRejectedValueOnce(failure)
    await expect(convertScratchProject(input)).rejects.toBe(failure)
    expect(client.postBinary).toHaveBeenCalledOnce()
    expect(worker.postMessage).toHaveBeenCalledOnce()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('rejects an empty server response', async () => {
    vi.mocked(client.postBinary).mockResolvedValueOnce(null)
    await expect(convertScratchProject(input)).rejects.toThrow('Empty Scratch conversion response')
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('cancels preprocessing and avoids starting an already canceled import', async () => {
    const controller = new AbortController()
    worker.postMessage.mockImplementationOnce(() => {})
    const pending = convertScratchProject(input, controller.signal)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce())
    controller.abort()
    await expect(pending).rejects.toBe(controller.signal.reason)
    await expect(convertScratchProject(input, controller.signal)).rejects.toBe(controller.signal.reason)
    expect(Worker).toHaveBeenCalledOnce()
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(client.postBinary).not.toHaveBeenCalled()
  })

  it('does not start assembly if canceled during the request', async () => {
    const controller = new AbortController()
    const reason = new Error('Project closed')
    vi.mocked(client.postBinary).mockImplementationOnce(async () => {
      controller.abort(reason)
      return partial
    })
    await expect(convertScratchProject(input, controller.signal)).rejects.toBe(reason)
    expect(worker.postMessage).toHaveBeenCalledOnce()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it.each([
    ['bad archive', () => worker.onmessage({ data: { type: 'error', message: 'bad archive' } })],
    ['worker failed', () => worker.onerror({ message: 'worker failed' })],
    ['Invalid Scratch conversion worker message', () => worker.onmessageerror()],
    ['Expected Scratch project metadata', () => worker.onmessage({ data: { type: 'done', xbp } })]
  ] as const)('handles %s before sending any request', async (message, respond) => {
    worker.postMessage.mockImplementationOnce(respond)
    await expect(convertScratchProject(input)).rejects.toThrow(message)
    expect(client.postBinary).not.toHaveBeenCalled()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('never repeats a conversion request during assembly', async () => {
    worker.postMessage.mockImplementation(() => worker.onmessage({ data: prepared }))
    await expect(convertScratchProject(input)).rejects.toThrow('Expected a complete XBP')
    expect(client.postBinary).toHaveBeenCalledOnce()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})
