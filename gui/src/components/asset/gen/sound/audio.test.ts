import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudHelpers } from '@/models/common/cloud'
import { Task } from '@/models/game/gen/common'
import { derivePromptBaseName, generateSoundFiles, generateSpeechFile, getVoicePreviewUrl } from './audio'

describe('sound generation audio helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('derives clean short base names from prompts', () => {
    expect(derivePromptBaseName('清脆的魔法跳跃声，带有星光回响', '声音')).toBe('清脆的魔法跳跃声')
    expect(derivePromptBaseName('   /\\:*?   ', 'sound')).toBe('sound')
    expect(derivePromptBaseName('a very long description that exceeds eighteen chars', 'sound')).toBe(
      'a very long descri'
    )
  })

  it('normalizes generic audio MIME types and resolves generated sound files', async () => {
    vi.spyOn(Task.prototype, 'start').mockResolvedValue(undefined)
    vi.spyOn(Task.prototype, 'untilCompleted').mockResolvedValue({
      audioUrls: ['kodo://bucket/take-1.mp3', 'kodo://bucket/take-2.wav']
    })
    vi.spyOn(cloudHelpers, 'universalUrlToWebUrl').mockImplementation(async (url) => `https://cdn.test/${url}`)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        blob: async () =>
          new Blob(['audio'], { type: url.endsWith('.wav') ? 'audio/x-wav' : 'application/octet-stream' })
      }))
    )

    const ready: number[] = []
    const files = await generateSoundFiles(
      { description: 'jump', category: 'effect', duration: 2000 },
      2,
      new AbortController().signal,
      (i) => ready.push(i)
    )

    expect(files).toHaveLength(2)
    expect(files[0].name).toBe('sound.mp3')
    expect(files[0].type).toBe('audio/mpeg')
    expect(files[1].name).toBe('sound.wav')
    expect(files[1].type).toBe('audio/wav')
    expect(ready).toEqual([0, 1])
  })

  it('cancels backend task when aborted mid-flight', async () => {
    const controller = new AbortController()
    vi.spyOn(Task.prototype, 'start').mockResolvedValue(undefined)
    const cancelSpy = vi.spyOn(Task.prototype, 'tryCancel').mockResolvedValue(undefined)
    vi.spyOn(Task.prototype, 'untilCompleted').mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          controller.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
    )

    const promise = generateSpeechFile({ category: 'speech', text: 'hello' }, controller.signal)
    await Promise.resolve()
    controller.abort()

    await expect(promise).rejects.toThrow()
    expect(cancelSpy).toHaveBeenCalledTimes(1)
  })

  it('builds static voice preview URLs for bundled samples', () => {
    expect(getVoicePreviewUrl('gentle-female')).toContain('voice-gentle-female.mp3')
  })
})
