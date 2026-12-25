import { createDirectUploadTask } from 'qiniu-js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import { ProgressReporter, type Progress } from '@/utils/progress'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { createFileURLSignatures, createUploadSession, getFileObject } from '@/apis/file'
import { capture } from '@/utils/exception'
import { cloudFileHelpers, createFileWithUniversalUrl, createFileWithWebUrl, saveFile, saveFiles } from './file'
import { File, fromBlob, fromConfig } from '../file'

vi.mock('qiniu-js', () => ({
  createDirectUploadTask: vi.fn()
}))

vi.mock('@/apis/file', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/file')>()),
  createFileURLSignatures: vi.fn(),
  createUploadSession: vi.fn(),
  getFileObject: vi.fn()
}))

vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  capture: vi.fn()
}))

describe('CloudFileHelpers.getFileWebUrl', () => {
  beforeEach(() => cloudFileHelpers.setConfig({ baseUrl: 'https://example.com', bucket: 'bucket' }))
  afterEach(() => vi.restoreAllMocks())

  it('uses saved media without loading bytes or changing its saved identity', async () => {
    const url = 'https://example.com/lesson.mp4'
    const loader = vi.fn(async () => new ArrayBuffer(0))
    const file = new File('lesson.mp4', loader, { meta: { universalUrl: url } })
    await expect(cloudFileHelpers.getFileWebUrl(file)).resolves.toBe(url)
    expect(loader).not.toHaveBeenCalled()
    expect(file.meta.universalUrl).toBe(url)
  })

  it.each([null, 'data:video/mp4;base64,dmlkZW8='])(
    'returns saved WebUrl %s without loading content',
    async (universalUrl) => {
      const loader = vi.fn(async () => new ArrayBuffer(0))
      const file = new File('lesson.mp4', loader, {
        meta: universalUrl == null ? {} : { universalUrl }
      })
      await expect(cloudFileHelpers.getFileWebUrl(file, new AbortController().signal)).resolves.toBe(universalUrl)
      expect(loader).not.toHaveBeenCalled()
    }
  )

  it.each(['', 'cover.jpg'])('uses the inline MIME type for a file named "%s"', (name) => {
    expect(createFileWithUniversalUrl('data:image/png;base64,AA==', name).type).toBe('image/png')
  })

  it('infers the MIME type from the filename when the URL only specifies binary data', () => {
    expect(createFileWithUniversalUrl('data:application/octet-stream;base64,AA==', 'cover.png').type).toBe('image/png')
  })

  it('returns null for an unsaved Web URL file without marking it as saved', async () => {
    const file = createFileWithWebUrl('https://example.com/video.mp4')
    await expect(cloudFileHelpers.getFileWebUrl(file, new AbortController().signal)).resolves.toBeNull()
    expect(file.meta.universalUrl).toBeUndefined()
  })

  it('rejects a URL resolved after cancellation', async () => {
    let resolve!: (url: string) => void
    vi.spyOn(cloudFileHelpers, 'universalUrlToWebUrl').mockImplementation(() => new Promise((done) => (resolve = done)))
    const controller = new AbortController()
    const result = cloudFileHelpers.getFileWebUrl(
      createFileWithUniversalUrl('kodo://bucket/lesson.mp4'),
      controller.signal
    )
    controller.abort(new Error('closed'))
    resolve('https://example.com/lesson.mp4')
    await expect(result).rejects.toThrow('closed')
  })

  it('reports resolution errors without falling back to a full download', async () => {
    vi.spyOn(cloudFileHelpers, 'universalUrlToWebUrl').mockRejectedValue(new Error('offline'))
    const loader = vi.fn(async () => new ArrayBuffer(0))
    const file = new File('lesson.mp4', loader, { meta: { universalUrl: 'kodo://bucket/lesson.mp4' } })
    await expect(cloudFileHelpers.getFileWebUrl(file, new AbortController().signal)).rejects.toThrow('offline')
    expect(loader).not.toHaveBeenCalled()
  })
})

describe('universalUrlToWebUrl', () => {
  const batchDelay = 15 + 1 // 15ms + 1ms
  const cacheTtl = 60 * 60 * 1000 + 1 // 1 hour in milliseconds + 1ms

  beforeEach(() => {
    vi.useFakeTimers()
    cloudFileHelpers.setConfig({
      baseUrl: 'https://bucket.example.com',
      bucket: 'bucket'
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    cloudFileHelpers.clearUniversalUrlCache()
  })

  it('should return original URL for non-kodo protocol', async () => {
    const httpUrl = 'https://example.com/image.jpg'
    const result = await cloudFileHelpers.universalUrlToWebUrl(httpUrl)
    expect(result).toBe(httpUrl)
    expect(createFileURLSignatures).not.toHaveBeenCalled()
  })

  it('should transform kodo URL correctly', async () => {
    const mockObjectUrls = {
      'kodo://bucket/key1': 'https://bucket.example.com/key1'
    }
    vi.mocked(createFileURLSignatures).mockResolvedValue(mockObjectUrls)

    const universalUrl = 'kodo://bucket/key1'
    const promise = cloudFileHelpers.universalUrlToWebUrl(universalUrl)
    vi.advanceTimersByTime(batchDelay)
    const webUrl = await promise

    expect(createFileURLSignatures).toHaveBeenCalledWith([universalUrl], {
      baseUrl: 'https://bucket.example.com',
      bucket: 'bucket'
    })
    expect(webUrl).toBe(mockObjectUrls[universalUrl])
  })

  it('should use cache for repeated calls', async () => {
    const mockObjectUrls = {
      'kodo://bucket/key1': 'https://bucket.example.com/key1'
    }
    vi.mocked(createFileURLSignatures).mockResolvedValue(mockObjectUrls)

    const universalUrl = 'kodo://bucket/key1'

    const promise1 = cloudFileHelpers.universalUrlToWebUrl(universalUrl)
    vi.advanceTimersByTime(batchDelay)
    const webUrl1 = await promise1

    const promise2 = cloudFileHelpers.universalUrlToWebUrl(universalUrl)
    vi.advanceTimersByTime(batchDelay)
    const webUrl2 = await promise2

    expect(createFileURLSignatures).toHaveBeenCalledTimes(1)
    expect(webUrl1).toBe(webUrl2)
  })

  it('refreshes a saved file URL after TTL', async () => {
    const universalUrl = 'kodo://bucket/lesson.mp4'
    vi.mocked(createFileURLSignatures)
      .mockResolvedValueOnce({ [universalUrl]: 'https://bucket.example.com/lesson.mp4?version=1' })
      .mockResolvedValueOnce({ [universalUrl]: 'https://bucket.example.com/lesson.mp4?version=2' })
    const file = createFileWithUniversalUrl(universalUrl)
    const first = cloudFileHelpers.getFileWebUrl(file)
    await vi.advanceTimersByTimeAsync(batchDelay)
    await expect(first).resolves.toBe('https://bucket.example.com/lesson.mp4?version=1')
    await vi.advanceTimersByTimeAsync(cacheTtl)
    const second = cloudFileHelpers.getFileWebUrl(file)
    await vi.advanceTimersByTimeAsync(batchDelay)
    await expect(second).resolves.toBe('https://bucket.example.com/lesson.mp4?version=2')
    expect(createFileURLSignatures).toHaveBeenCalledTimes(2)
  })

  it('should batch multiple calls', async () => {
    const mockObjectUrls = {
      'kodo://bucket/key1': 'https://bucket.example.com/key1',
      'kodo://bucket/key2': 'https://bucket.example.com/key2'
    }
    vi.mocked(createFileURLSignatures).mockResolvedValue(mockObjectUrls)

    const universalUrl1 = 'kodo://bucket/key1'
    const universalUrl2 = 'kodo://bucket/key2'
    const promise1 = cloudFileHelpers.universalUrlToWebUrl(universalUrl1)
    const promise2 = cloudFileHelpers.universalUrlToWebUrl(universalUrl2)
    vi.advanceTimersByTime(batchDelay)
    const webUrl1 = await promise1
    const webUrl2 = await promise2

    expect(createFileURLSignatures).toHaveBeenCalledTimes(1)
    expect(createFileURLSignatures).toHaveBeenCalledWith([universalUrl1, universalUrl2], {
      baseUrl: 'https://bucket.example.com',
      bucket: 'bucket'
    })
    expect(webUrl1).toBe(mockObjectUrls[universalUrl1])
    expect(webUrl2).toBe(mockObjectUrls[universalUrl2])
  })

  it('should handle errors correctly', async () => {
    const error = new Error('network error')
    vi.mocked(createFileURLSignatures).mockRejectedValue(error)

    const universalUrl = 'kodo://bucket/key1'
    const promise = cloudFileHelpers.universalUrlToWebUrl(universalUrl)
    vi.advanceTimersByTime(batchDelay)

    await expect(promise).rejects.toThrow(error)
  })
})

describe('saveFile', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(createUploadSession).mockResolvedValue({
      token: 'token',
      expiresAt: '2099-01-01T00:00:00Z',
      maxSize: 20 * 1024 * 1024,
      bucket: 'bucket',
      region: 'z0'
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reuses an existing content-addressed Kodo object', async () => {
    vi.mocked(getFileObject).mockResolvedValue({
      url: 'kodo://bucket/files/lm4W-B9xRnQqLLX9MP8Yafji4gmr-4194305.ttf'
    })
    const file = fromBlob('font.ttf', new Blob([new Uint8Array(4 * 1024 * 1024 + 1).fill(1)], { type: 'font/ttf' }))

    await expect(saveFile(file)).resolves.toBe('kodo://bucket/files/lm4W-B9xRnQqLLX9MP8Yafji4gmr-4194305.ttf')
    expect(getFileObject).toHaveBeenCalledWith(
      'lm4W-B9xRnQqLLX9MP8Yafji4gmr',
      4 * 1024 * 1024 + 1,
      'font.ttf',
      undefined
    )
    expect(createUploadSession).not.toHaveBeenCalled()
    expect(createDirectUploadTask).not.toHaveBeenCalled()
  })

  it('uploads the file when the content-addressed object is unavailable', async () => {
    const error = new Error('not found')
    vi.mocked(getFileObject).mockRejectedValue(error)
    vi.mocked(createDirectUploadTask).mockReturnValue({
      start: vi.fn(),
      cancel: vi.fn(),
      onProgress: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn((callback) => callback('{"key":"files/uploaded.png","hash":"hash"}'))
    } as unknown as ReturnType<typeof createDirectUploadTask>)
    const file = fromBlob('asset.png', new Blob([new Uint8Array(1024 * 1024).fill(1)], { type: 'image/png' }))

    await expect(saveFile(file)).resolves.toBe('kodo://bucket/files/uploaded.png')
    expect(getFileObject).toHaveBeenCalledWith('FlndqgEuxWByGI9JFdTZ9rM1JLMX', 1024 * 1024, 'asset.png', undefined)
    expect(capture).toHaveBeenCalledWith(error, 'Failed to get existing Kodo file object')
    expect(createDirectUploadTask).toHaveBeenCalledOnce()
  })

  it('uploads the file without reporting an expected lookup miss', async () => {
    vi.mocked(getFileObject).mockRejectedValue(
      new ApiException(ApiExceptionCode.errorNotFound, 'not found', {
        req: new Request('https://example.com/file-objects/hash')
      })
    )
    vi.mocked(createDirectUploadTask).mockReturnValue({
      start: vi.fn(),
      cancel: vi.fn(),
      onProgress: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn((callback) => callback('{"key":"files/uploaded.png","hash":"hash"}'))
    } as unknown as ReturnType<typeof createDirectUploadTask>)
    const file = fromBlob('asset.png', new Blob([new Uint8Array(1024 * 1024).fill(1)], { type: 'image/png' }))

    await expect(saveFile(file)).resolves.toBe('kodo://bucket/files/uploaded.png')
    expect(capture).not.toHaveBeenCalled()
  })

  it('reports progress by the number of saved files', async () => {
    let completeUpload!: (respBody: string) => void
    vi.mocked(createDirectUploadTask).mockReturnValue({
      start: vi.fn(),
      cancel: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn((callback) => (completeUpload = callback))
    } as unknown as ReturnType<typeof createDirectUploadTask>)
    const progress: Progress[] = []
    const saving = saveFiles(
      {
        // Inlined, as a small text file
        'index.json': fromBlob('index.json', new Blob(['{}'], { type: 'application/json' })),
        'assets/step.mp4': fromBlob('step.mp4', new Blob([new Uint8Array(1000)], { type: 'video/mp4' }))
      },
      undefined,
      new ProgressReporter((p) => progress.push(p))
    )

    await vi.waitFor(() => {
      expect(completeUpload).toBeDefined()
      expect(progress.map(({ percentage }) => percentage)).toEqual([0.5])
    })
    completeUpload('{"key":"files/step.mp4","hash":"hash"}')
    await saving

    expect(progress.at(-1)).toEqual({ percentage: 1, desc: null, timeLeft: null })
  })

  it.each([0, 1, 2])('saves %i remote files without loading their contents', async (count) => {
    const load = vi.fn(async () => new ArrayBuffer(0))
    const files = Object.fromEntries(
      Array.from({ length: count }, (_, index) => {
        const name = `remote-${index}.png`
        return [name, new File(name, load, { meta: { universalUrl: `kodo://bucket/${name}` } })]
      })
    )
    const progress: Progress[] = []

    const saved = await saveFiles(files, undefined, new ProgressReporter((p) => progress.push(p)))

    expect(saved.fileCollection).toEqual(
      Object.fromEntries(Object.keys(files).map((name) => [name, `kodo://bucket/${name}`]))
    )
    expect(load).not.toHaveBeenCalled()
    expect(progress.at(-1)?.percentage).toBe(1)
    if (count === 2) expect(progress[0].percentage).toBe(0.5)
  })

  it('uploads a small file without checking for reuse', async () => {
    vi.mocked(createDirectUploadTask).mockReturnValue({
      start: vi.fn(),
      cancel: vi.fn(),
      onProgress: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn((callback) => callback('{"key":"files/uploaded.png","hash":"hash"}'))
    } as unknown as ReturnType<typeof createDirectUploadTask>)
    const file = fromBlob('asset.png', new Blob([new Uint8Array(1024 * 1024 - 1)], { type: 'image/png' }))

    await expect(saveFile(file)).resolves.toBe('kodo://bucket/files/uploaded.png')
    expect(getFileObject).not.toHaveBeenCalled()
    expect(createDirectUploadTask).toHaveBeenCalledOnce()
  })

  it('uploads a small text file to Kodo when inlining is disabled, even if it was inlined before', async () => {
    vi.mocked(createDirectUploadTask).mockReturnValue({
      start: vi.fn(),
      cancel: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn((callback) => callback('{"key":"files/config.json","hash":"hash"}'))
    } as unknown as ReturnType<typeof createDirectUploadTask>)
    const file = fromConfig('config.json', { name: 'Rocket' })

    await expect(saveFile(file)).resolves.toMatch(/^data:/)
    await expect(saveFile(file, { inlineable: false })).resolves.toBe('kodo://bucket/files/config.json')
    expect(createDirectUploadTask).toHaveBeenCalledOnce()
  })
})
