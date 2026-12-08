import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadLocalSpxRuntime } from './local-runtime'

const runtimePaths = ['runner.html', 'engine.wasm', 'engine.zip', 'ispx.wasm']

function runtimeFile(path: string) {
  const file = new File(['test content'], path)
  Object.defineProperty(file, 'webkitRelativePath', { value: 'runtime/' + path })
  return file
}

beforeEach(() => {
  vi.stubGlobal('navigator', {
    serviceWorker: { register: vi.fn().mockResolvedValue({ active: { state: 'activated' } }) }
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('loadLocalSpxRuntime', () => {
  it('rejects a folder missing required files before mounting it', async () => {
    await expect(loadLocalSpxRuntime([runtimeFile('index.html')])).rejects.toThrow()
  })

  it('rejects files without folder paths before mounting a runtime', async () => {
    const files = runtimePaths.map((path) => new File(['test content'], path))

    await expect(loadLocalSpxRuntime(files)).rejects.toThrow('could not read file paths')

    expect(navigator.serviceWorker.register).not.toHaveBeenCalled()
  })

  it('serves additional runtime files and deletes the cache on disposal', async () => {
    const stored = new Map<string, Response>()
    const remove = vi.fn().mockResolvedValue(true)
    const open = vi.fn().mockResolvedValue({
      put: async (path: string, response: Response) => stored.set(path, response)
    })
    vi.stubGlobal('caches', { open, delete: remove })
    const runtime = await loadLocalSpxRuntime([...runtimePaths, 'assets/a b.js'].map(runtimeFile))

    expect(runtime.baseUrl).toMatch(/^\/spx-runtime-preview\//)
    expect(stored.get(runtime.baseUrl + '/runner.html')?.headers.get('Cross-Origin-Embedder-Policy')).toBe(
      'require-corp'
    )
    expect(stored.get(runtime.baseUrl + '/ispx.wasm')?.headers.get('Content-Type')).toBe('application/wasm')
    expect(stored.has(runtime.baseUrl + '/assets/a%20b.js')).toBe(true)
    await runtime.dispose()
    expect(remove).toHaveBeenCalledWith(open.mock.calls[0][0])
  })

  it('keeps cached files until each owner releases its reference once', async () => {
    const remove = vi.fn().mockResolvedValue(true)
    const open = vi.fn().mockResolvedValue({ put: vi.fn() })
    vi.stubGlobal('caches', { open, delete: remove })

    const runtime = await loadLocalSpxRuntime(runtimePaths.map(runtimeFile))
    const releaseFirstRunner = runtime.retain()
    const releaseSecondRunner = runtime.retain()
    await releaseFirstRunner()
    await releaseFirstRunner()
    await runtime.dispose()
    await runtime.dispose()
    expect(remove).not.toHaveBeenCalled()

    await releaseSecondRunner()
    await releaseSecondRunner()
    expect(remove).toHaveBeenCalledExactlyOnceWith(open.mock.calls[0][0])
  })

  it.each(['opening', 'writing'])('deletes the cache when the page closes during %s', async (phase) => {
    const closePage = () => window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }))
    const remove = vi.fn().mockResolvedValue(true)
    const put = vi
      .fn()
      .mockResolvedValue(undefined)
      .mockImplementationOnce(async () => {
        if (phase === 'writing') closePage()
      })
    const open = vi.fn(async (_cacheName: string) => {
      await Promise.resolve()
      if (phase === 'opening') closePage()
      return { put }
    })
    vi.stubGlobal('caches', { open, delete: remove })

    await loadLocalSpxRuntime(runtimePaths.map(runtimeFile))

    expect(remove).toHaveBeenCalledWith(open.mock.calls[0][0])
  })
})
