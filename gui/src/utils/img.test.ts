import { afterEach, describe, expect, it, vi } from 'vitest'
import { toPng } from './img'

describe('toPng', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    { fit: 'contain', rect: [0, 10, 20, 20] },
    { fit: 'cover', rect: [-10, 0, 40, 40] },
    { fit: undefined, rect: [0, 0, 20, 40] }
  ] as const)('draws a square image on a portrait canvas with fit=$fit', async ({ fit, rect }) => {
    const drawImage = vi.fn()
    const output = new Blob(['png'], { type: 'image/png' })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 40
        naturalHeight = 40
        onload?: () => void
        set src(_url: string) {
          this.onload?.()
        }
      }
    )
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return { drawImage }
        }
        async convertToBlob() {
          return output
        }
      }
    )
    expect(await toPng(new Blob(), { width: 20, height: 40 }, fit)).toBe(output)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), ...rect)
  })
})
