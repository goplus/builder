import { describe, expect, it, vi } from 'vitest'
import { extractAudioClip, trimAndApplyGainToWavBlob } from './audio'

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
  get duration() {
    return this.length / this.sampleRate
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
    // Browsers reject empty buffers.
    if (length < 1) throw new Error('NotSupportedError')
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

describe('trimAndApplyGainToWavBlob', () => {
  it('keeps the samples between the two ratios', async () => {
    const media = makeMedia(2, (_, time) => time / 10)

    const audioBuffer = await new TestAudioContext().decodeAudioData(media)
    const wav = await readWav(await trimAndApplyGainToWavBlob(audioBuffer as unknown as AudioBuffer, 0.25, 0.75, 1))

    expect(wav.frameCount).toBe(1000)
    expect(wav.getSample(0, 0)).toBeCloseTo(0.05, 3)
    expect(wav.getSample(999, 1)).toBeCloseTo(0.1499, 3)
  })
})

describe('extractAudioClip', () => {
  it('extracts the time range as WAV and keeps the source usable', async () => {
    const media = makeMedia(3, (channel, time) => (channel === 0 ? time / 10 : -time / 10))

    const clip = await extractAudioClip(media, 1, 2.2)

    expect(clip?.type).toBe('audio/wav')
    const wav = await readWav(clip!)
    expect(wav.channels).toBe(2)
    expect(wav.sampleRate).toBe(1000)
    expect(wav.frameCount).toBe(1200)
    expect(wav.getSample(0, 0)).toBeCloseTo(0.1, 3)
    expect(wav.getSample(600, 1)).toBeCloseTo(-0.16, 3)
    expect(media.byteLength).toBe(3000 * channelCount * 4)
  })

  it('extracts the whole audio when no range is given', async () => {
    const media = makeMedia(2, (channel, time) => (channel === 1 && time >= 1.5 ? 0.2 : 0))

    const wav = await readWav((await extractAudioClip(media))!)

    expect(wav.frameCount).toBe(2000)
  })

  it('fills the part past the end of the audio with silence', async () => {
    const media = makeMedia(2, () => 0.5)

    const wav = await readWav((await extractAudioClip(media, 1.5, 2.5))!)

    expect(wav.frameCount).toBe(1000)
    expect(wav.getSample(200, 0)).toBeCloseTo(0.5, 3)
    expect(wav.getSample(600, 0)).toBe(0)
  })

  it.each([
    ['the range is silent', makeMedia(3, (_, time) => (time < 1 ? 0.5 : 0.0001)), 2.5],
    ['the range is empty', makeMedia(3, () => 0.5), 1.5],
    ['there is no decodable audio track', new ArrayBuffer(0), 2.5]
  ])('returns null when %s', async (_, media, endTime) => {
    expect(await extractAudioClip(media, 1.5, endTime)).toBeNull()
  })
})
