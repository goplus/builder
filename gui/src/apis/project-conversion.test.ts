import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as sb2xbp from '@xgo-pkgs/sb2xbp'
import { client } from './common'
import { convertScratchProject, prefetchScratchConverter } from './project-conversion'

vi.mock('@xgo-pkgs/sb2xbp', () => ({ setup: vi.fn(), preload: vi.fn(), convert: vi.fn() }))
vi.mock('./common', () => ({ client: { postBinary: vi.fn() } }))

describe('Scratch project conversion', () => {
  beforeEach(() => {
    vi.mocked(sb2xbp.preload).mockReset()
    vi.mocked(sb2xbp.convert).mockReset()
    vi.mocked(client.postBinary).mockReset()
  })

  it('forwards the prepared form and abort signal to the shared client', async () => {
    expect(sb2xbp.setup).toHaveBeenCalledOnce()
    const [{ convertWithManifest }] = vi.mocked(sb2xbp.setup).mock.calls[0]
    const form = new FormData()
    const { signal } = new AbortController()
    const partial = new Blob(['partial'])
    vi.mocked(client.postBinary).mockResolvedValue(partial)

    await expect(convertWithManifest(form, signal)).resolves.toBe(partial)
    expect(client.postBinary).toHaveBeenCalledExactlyOnceWith('/project-conversions/with-manifest', form, {
      signal,
      timeout: 60_000
    })
  })

  it('still imports the selected file after a failed preload', async () => {
    vi.mocked(sb2xbp.preload).mockRejectedValue(new Error('offline'))
    await prefetchScratchConverter()
    expect(sb2xbp.preload).toHaveBeenCalledOnce()

    const file = new File(['media'], 'demo.sb3')
    const { signal } = new AbortController()
    const xbp = new Blob(['complete'])
    vi.mocked(sb2xbp.convert).mockResolvedValue(xbp)
    await expect(convertScratchProject(file, signal)).resolves.toBe(xbp)
    expect(sb2xbp.convert).toHaveBeenCalledExactlyOnceWith(file, signal)
  })

  it('propagates conversion errors without retrying with the original archive', async () => {
    const failure = new Error('conversion denied')
    vi.mocked(sb2xbp.convert).mockRejectedValue(failure)
    await expect(convertScratchProject(new File([], 'demo.sb2'))).rejects.toBe(failure)
    expect(client.postBinary).not.toHaveBeenCalled()
  })
})
