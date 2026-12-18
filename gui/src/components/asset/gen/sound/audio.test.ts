import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskType } from '@/apis/aigc'
import { cloudHelpers } from '@/models/common/cloud'
import { Task } from '@/models/game/gen/common'
import { derivePromptBaseName, generateSoundSamples, generateSpeechSample } from './audio'

vi.mock('@/models/common/cloud', () => ({
  cloudHelpers: {
    universalUrlToWebUrl: vi.fn((url: string) => Promise.resolve(`https://cdn.example.com/${url}`))
  }
}))

describe('sound audio helpers', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.mocked(cloudHelpers.universalUrlToWebUrl).mockImplementation((url: string) =>
      Promise.resolve(`https://cdn.example.com/${url}`)
    )
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        blob: () => Promise.resolve(new Blob(['mp3-data'], { type: 'audio/mpeg' }))
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('derives a clean base name from the first prompt clause', () => {
    expect(derivePromptBaseName('   ', 'sound')).toBe('sound')
    expect(derivePromptBaseName('清脆的魔法跳跃声，带有轻快尾音', 'sound')).toBe('清脆的魔法跳跃声')
    expect(derivePromptBaseName('hero/sword:slash!', 'sound')).toBe('heroswordslash')
    expect(derivePromptBaseName('a very long prompt exceeding eighteen chars', 'sound')).toBe('a very long prompt')
  })

  it('runs GenerateSound task with millisecond duration and streams ready samples', async () => {
    const startSpy = vi.spyOn(Task.prototype, 'start').mockResolvedValue(undefined)
    const untilSpy = vi.spyOn(Task.prototype, 'untilCompleted').mockResolvedValue({
      audioUrls: ['kodo://a/1.mp3', 'kodo://a/2.mp3']
    })

    const readyIndices: number[] = []
    const controller = new AbortController()
    const samples = await generateSoundSamples(
      { category: 'effect', description: 'coin pickup', duration: 5000 },
      2,
      controller.signal,
      (idx) => readyIndices.push(idx)
    )

    expect(startSpy).toHaveBeenCalledWith({
      settings: { category: 'effect', description: 'coin pickup', duration: 5000 },
      n: 2
    })
    expect(untilSpy).toHaveBeenCalledTimes(1)
    expect(samples).toHaveLength(2)
    expect(samples[0].seconds).toBe(5)
    expect(readyIndices.sort()).toEqual([0, 1])
  })

  it('runs GenerateSpeech task with required speech category and singular audioUrl result', async () => {
    const startSpy = vi.spyOn(Task.prototype, 'start').mockResolvedValue(undefined)
    const untilSpy = vi.spyOn(Task.prototype, 'untilCompleted').mockResolvedValue({
      audioUrl: 'kodo://a/speech.mp3'
    })

    const controller = new AbortController()
    const sample = await generateSpeechSample(
      { category: 'speech', text: 'Let us go!', voice: 'gentle-female', speed: 1, tone: 'happy' },
      controller.signal
    )

    expect(startSpy).toHaveBeenCalledWith({
      settings: { category: 'speech', text: 'Let us go!', voice: 'gentle-female', speed: 1, tone: 'happy' }
    })
    expect(untilSpy).toHaveBeenCalledTimes(1)
    expect(sample.blob.type).toBe('audio/mpeg')
    expect(sample.seconds).toBe(3)
  })

  it('cancels the underlying AIGC task when the caller aborts', async () => {
    const cancelSpy = vi.spyOn(Task.prototype, 'tryCancel').mockResolvedValue(undefined)
    vi.spyOn(Task.prototype, 'start').mockResolvedValue(undefined)
    vi.spyOn(Task.prototype, 'untilCompleted').mockImplementation(() => new Promise(() => undefined))

    const controller = new AbortController()
    const pending = generateSpeechSample(
      { category: 'speech', text: 'Cancel me', voice: 'gentle-female', speed: 1 },
      controller.signal
    )
    await Promise.resolve()
    controller.abort()

    expect(cancelSpy).toHaveBeenCalledTimes(1)
    expect(TaskType.GenerateSpeech).toBe('generateSpeech')
    void pending
  })

  it('normalizes generic MP3 MIME types and only extracts waveform peaks for speech', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        blob: () => Promise.resolve(new Blob(['mp3-data'], { type: 'application/octet-stream' }))
      })
    )
    const decodeAudioData = vi.fn().mockResolvedValue({
      duration: 2.5,
      getChannelData: () => new Float32Array([0.1, 0.5, -0.8, 0.2])
    })
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = decodeAudioData
      }
    )

    vi.spyOn(Task.prototype, 'start').mockResolvedValue(undefined)
    const untilSpy = vi
      .spyOn(Task.prototype, 'untilCompleted')
      .mockResolvedValueOnce({ audioUrls: ['kodo://a/1.mp3'] })
      .mockResolvedValueOnce({ audioUrl: 'kodo://a/speech.mp3' })

    const controller = new AbortController()
    const [soundSample] = await generateSoundSamples({ description: 'jump' }, 1, controller.signal)
    const speechSample = await generateSpeechSample({ category: 'speech', text: 'hello' }, controller.signal)

    expect(untilSpy).toHaveBeenCalledTimes(2)
    expect(soundSample.blob.type).toBe('audio/mpeg')
    expect(soundSample.seconds).toBe(2.5)
    expect(soundSample.peaks).toBeUndefined()

    expect(speechSample.blob.type).toBe('audio/mpeg')
    expect(speechSample.seconds).toBe(2.5)
    expect(speechSample.peaks).toHaveLength(80)
  })
})
