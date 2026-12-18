import { afterEach, describe, expect, it, vi } from 'vitest'
import * as sb2xbp from '@xgo-pkgs/sb2xbp'
import * as exceptions from '@/utils/exception'
import { client } from '@/apis/common'
import { convertScratchProject, convertWithManifest, prefetchScratchConverter } from '@/apis/project-conversion'
import { setupXBuilder } from './setup'

vi.mock('@xgo-pkgs/sb2xbp', () => ({ setup: vi.fn(), preload: vi.fn(), convert: vi.fn() }))
vi.mock('@/setup', () => ({ setup: vi.fn() }))

function scratchFile(size: number) {
  const file = new File([], 'demo.sb3')
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('Scratch project conversion', () => {
  afterEach(() => {
    vi.mocked(sb2xbp.preload).mockReset()
    vi.mocked(sb2xbp.convert).mockReset()
    vi.restoreAllMocks()
  })

  it('registers the manifest handler during XBuilder setup without preloading WASM', () => {
    expect(sb2xbp.setup).not.toHaveBeenCalled()
    setupXBuilder()
    expect(sb2xbp.setup).toHaveBeenCalledExactlyOnceWith({ convertWithManifest })
    expect(sb2xbp.preload).not.toHaveBeenCalled()
  })

  it('forwards the prepared form and abort signal to the shared client', async () => {
    const form = new FormData()
    const { signal } = new AbortController()
    const partial = new Blob(['partial'])
    const postBinary = vi.spyOn(client, 'postBinary').mockResolvedValue(partial)

    await expect(convertWithManifest(form, signal)).resolves.toBe(partial)
    expect(postBinary).toHaveBeenCalledExactlyOnceWith('/project-conversions/with-manifest', form, {
      signal,
      timeout: 60_000
    })
  })

  it('reports a failed preload and still imports the selected file', async () => {
    const capture = vi.spyOn(exceptions, 'capture')
    const failure = new Error('download failed')
    vi.mocked(sb2xbp.preload).mockRejectedValue(failure)
    await prefetchScratchConverter()
    expect(capture).toHaveBeenCalledExactlyOnceWith(failure)

    const file = new File(['media'], 'demo.sb3')
    const { signal } = new AbortController()
    const xbp = new Blob(['complete'])
    vi.mocked(sb2xbp.convert).mockResolvedValue(xbp)
    await expect(convertScratchProject(file, signal)).resolves.toBe(xbp)
    expect(sb2xbp.convert).toHaveBeenCalledExactlyOnceWith(file, signal)
  })

  it('allows archives up to the 1 GiB WASM limit', async () => {
    const file = scratchFile(1024 ** 3)
    const xbp = new Blob(['complete'])
    vi.mocked(sb2xbp.convert).mockResolvedValue(xbp)
    await expect(convertScratchProject(file)).resolves.toBe(xbp)
  })

  it('reports the size limit in both languages before starting conversion', async () => {
    await expect(convertScratchProject(scratchFile(1024 ** 3 + 1))).rejects.toMatchObject({
      name: 'DefaultException',
      userMessage: { en: 'file size exceeds the 1 GB limit', zh: '文件大小超过 1 GB 上限' }
    })
    expect(sb2xbp.convert).not.toHaveBeenCalled()
  })

  it('preserves cancellation even when the selected archive is too large', async () => {
    const signal = AbortSignal.abort(new exceptions.Cancelled())
    await expect(convertScratchProject(scratchFile(1024 ** 3 + 1), signal)).rejects.toBe(signal.reason)
    expect(sb2xbp.convert).not.toHaveBeenCalled()
  })

  it('propagates a failed manifest request without uploading the archive', async () => {
    const form = new FormData()
    vi.mocked(sb2xbp.convert).mockImplementation(async () => {
      await convertWithManifest(form)
      return new Blob()
    })
    const failure = new Error('conversion denied')
    const postBinary = vi.spyOn(client, 'postBinary').mockRejectedValue(failure)
    await expect(convertScratchProject(new File([], 'demo.sb2'))).rejects.toBe(failure)
    expect(postBinary).toHaveBeenCalledOnce()
    expect(postBinary.mock.calls[0][1]).toBe(form)
  })
})
