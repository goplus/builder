import { describe, expect, it, vi } from 'vitest'
import { extractAudioClip, hasAudibleAudio } from './audio'

const channelCount = 2
const sampleRate = 1000

class TestAudioBuffer {
  private channels: Float32Array[]
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number
  ) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
  }
  getChannelData(channel: number) {
    return this.channels[channel]
  }
}

/** Decodes test media made of interleaved 32-bit float samples of 2 channels at 1000 Hz. */
class TestAudioContext {
  async decodeAudioData(data: ArrayBuffer) {
    // Detach the given buffer as browsers do.
    const samples = new Float32Array(structuredClone(data, { transfer: [data] }))
    if (samples.length === 0) throw new Error('Unable to decode audio data')
    const buffer = new TestAudioBuffer(channelCount, samples.length / channelCount, sampleRate)
    for (let channel = 0; channel < channelCount; channel++) {
      const channelData = buffer.getChannelData(channel)
      for (let i = 0; i < buffer.length; i++) channelData[i] = samples[i * channelCount + channel]
    }
    return buffer
  }
  createBuffer(numberOfChannels: number, length: number, sampleRate: number) {
    return new TestAudioBuffer(numberOfChannels, length, sampleRate)
  }
}

vi.stubGlobal('AudioContext', TestAudioContext)

function makeMedia(duration: number, getSample: (channel: number, time: number) => number) {
  const length = duration * sampleRate
  const samples = new Float32Array(length * channelCount)
  for (let i = 0; i < length; i++) {
    for (let channel = 0; channel < channelCount; channel++) {
      samples[i * channelCount + channel] = getSample(channel, i / sampleRate)
    }
  }
  return samples.buffer
}

async function readWav(blob: Blob) {
  const view = new DataView(await blob.arrayBuffer())
  const channels = view.getUint16(22, true)
  return {
    channels,
    sampleRate: view.getUint32(24, true),
    frameCount: (view.byteLength - 44) / (2 * channels),
    getSample: (frame: number, channel: number) => view.getInt16(44 + (frame * channels + channel) * 2, true) / 32767
  }
}

describe('hasAudibleAudio', () => {
  it('returns true when any channel contains audible samples', async () => {
    const media = makeMedia(1, (channel, time) => (channel === 1 && time >= 0.5 ? 0.2 : 0))

    expect(await hasAudibleAudio(media)).toBe(true)
    expect(media.byteLength).toBe(1000 * channelCount * 4)
  })

  it('returns false when all samples stay below the silence threshold', async () => {
    const media = makeMedia(1, () => 0.0005)

    expect(await hasAudibleAudio(media)).toBe(false)
  })

  it('returns false when the media has no decodable audio track', async () => {
    expect(await hasAudibleAudio(new ArrayBuffer(0))).toBe(false)
  })
})

describe('extractAudioClip', () => {
  it('extracts the clip in the time range as WAV', async () => {
    const media = makeMedia(3, (channel, time) => (channel === 0 ? time / 10 : -time / 10))

    const clip = await extractAudioClip(media, 1, 1.2)

    expect(clip?.type).toBe('audio/wav')
    const wav = await readWav(clip!)
    expect(wav.channels).toBe(2)
    expect(wav.sampleRate).toBe(1000)
    expect(wav.frameCount).toBe(1200)
    expect(wav.getSample(100, 0)).toBeCloseTo(0.11, 3)
    expect(wav.getSample(600, 0)).toBeCloseTo(0.16, 3)
    expect(wav.getSample(600, 1)).toBeCloseTo(-0.16, 3)
  })

  it('fades in and out at both ends of the clip', async () => {
    const media = makeMedia(2, () => 0.5)

    const wav = await readWav((await extractAudioClip(media, 0.5, 1))!)

    expect(wav.getSample(0, 0)).toBe(0)
    expect(wav.getSample(999, 0)).toBe(0)
    expect(Math.abs(wav.getSample(2, 0))).toBeLessThan(0.5)
    expect(wav.getSample(500, 0)).toBeCloseTo(0.5, 3)
  })

  it('fills the part past the end of the audio with silence', async () => {
    const media = makeMedia(2, () => 0.5)

    const wav = await readWav((await extractAudioClip(media, 1.5, 1))!)

    expect(wav.frameCount).toBe(1000)
    expect(wav.getSample(200, 0)).toBeCloseTo(0.5, 3)
    expect(wav.getSample(600, 0)).toBe(0)
    expect(wav.getSample(999, 1)).toBe(0)
  })

  it('returns null for a silent clip', async () => {
    const media = makeMedia(3, (_, time) => (time < 1 ? 0.5 : 0.0001))

    expect(await extractAudioClip(media, 1.5, 1)).toBeNull()
  })

  it('keeps the source content usable', async () => {
    const media = makeMedia(1, () => 0.5)

    await extractAudioClip(media, 0, 0.5)

    expect(media.byteLength).toBe(1000 * channelCount * 4)
  })

  it('throws when the media has no decodable audio', async () => {
    await expect(extractAudioClip(new ArrayBuffer(0), 0, 1)).rejects.toThrow('Unable to decode audio data')
  })
})
