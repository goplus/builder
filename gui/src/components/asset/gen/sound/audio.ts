import { onBeforeUnmount, ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import { registerPlayer } from '@/utils/player-registry'
import { TaskType, type SoundGenSettings, type SpeechSettings, type SpeechVoice } from '@/apis/aigc'
import type { UniversalUrl } from '@/apis/common'
import { cloudHelpers } from '@/models/common/cloud'
import { Task } from '@/models/game/gen/common'

export type SoundSample = {
  blob: Blob
  seconds: number
  /** Normalized amplitude peaks in range `[0, 1]` for waveform visualization. */
  peaks?: number[]
}

export type SoundPreviewPlayer<TKey> = {
  playing: ShallowRef<TKey | null>
  playingProgress: Ref<number>
  startPlayback: (blob: Blob, seconds: number, key: TKey, startRatio?: number) => Promise<void>
  seekPlayback: (ratio: number) => boolean
  stopPlayback: () => void
}

const PREVIEW_SAMPLE_RATE = 24000
const WAVEFORM_POINT_COUNT = 80
const DEFAULT_FALLBACK_SECONDS = 3

const voicePreviewCache = new Map<SpeechVoice, Promise<SoundSample>>()

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const trimmed = prompt.trim()
  if (trimmed === '') return defaultBaseName
  const firstClause = trimmed.split(/[，。！？,.!?\n]/)[0].trim()
  const sanitized = firstClause.replace(/[\\/:*?"<>|]/g, '').trim()
  if (sanitized === '') return defaultBaseName
  return sanitized.length > 18 ? sanitized.slice(0, 18).trim() : sanitized
}

function normalizeAudioBlob(rawBlob: Blob): Blob {
  const mime = rawBlob.type.split(';')[0].trim().toLowerCase()
  if (mime === '' || mime === 'application/octet-stream' || mime === 'audio/mpeg' || mime === 'audio/mp3') {
    return rawBlob.type === 'audio/mpeg' ? rawBlob : new Blob([rawBlob], { type: 'audio/mpeg' })
  }
  if (mime === 'audio/wav' || mime === 'audio/x-wav' || mime === 'audio/wave') {
    return rawBlob.type === 'audio/wav' ? rawBlob : new Blob([rawBlob], { type: 'audio/wav' })
  }
  return rawBlob
}

function extractWaveformPeaks(audioBuffer: AudioBuffer, pointCount = WAVEFORM_POINT_COUNT): number[] {
  const channel = audioBuffer.getChannelData(0)
  if (channel.length === 0 || pointCount <= 0) return []
  const samplesPerPoint = Math.max(1, Math.floor(channel.length / pointCount))
  const raw = new Array<number>(pointCount)
  let maxVal = 0
  for (let i = 0; i < pointCount; i++) {
    const start = i * samplesPerPoint
    const end = i === pointCount - 1 ? channel.length : Math.min(channel.length, start + samplesPerPoint)
    let sumSq = 0
    for (let j = start; j < end; j++) {
      const v = channel[j]
      sumSq += v * v
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start))
    raw[i] = rms
    if (rms > maxVal) maxVal = rms
  }
  if (maxVal <= 1e-6) return raw.map(() => 0.06)
  // Smooth adjacent envelope points lightly so the quadratic curve renders organically.
  const normalized = raw.map((v) => Math.pow(v / maxVal, 0.7))
  return normalized.map((val, i) => {
    const prev = i > 0 ? normalized[i - 1] : val
    const next = i < normalized.length - 1 ? normalized[i + 1] : val
    return Math.max(0.04, Math.min(1, prev * 0.2 + val * 0.6 + next * 0.2))
  })
}

async function measureAudioInfo(
  blob: Blob,
  fallbackSeconds: number,
  extractPeaks = false
): Promise<{ seconds: number; peaks?: number[] }> {
  if (typeof OfflineAudioContext !== 'undefined') {
    try {
      const decoder = new OfflineAudioContext(1, 1, PREVIEW_SAMPLE_RATE)
      const audioBuffer = await decoder.decodeAudioData(await blob.arrayBuffer())
      if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
        return {
          seconds: audioBuffer.duration,
          ...(extractPeaks ? { peaks: extractWaveformPeaks(audioBuffer) } : {})
        }
      }
    } catch {
      // Fall back to caller duration when browser audio decoding fails.
    }
  }
  return { seconds: fallbackSeconds }
}

async function fetchAudioSample(
  universalUrl: UniversalUrl,
  fallbackSeconds: number,
  signal: AbortSignal,
  extractPeaks = false
): Promise<SoundSample> {
  const webUrl = await cloudHelpers.universalUrlToWebUrl(universalUrl)
  signal.throwIfAborted()
  const response = await fetch(webUrl, { signal })
  if (!response.ok) {
    throw new Error(`Failed to fetch generated sound (${response.status})`)
  }
  const rawBlob = await response.blob()
  signal.throwIfAborted()
  const blob = normalizeAudioBlob(rawBlob)
  const { seconds, peaks } = await measureAudioInfo(blob, fallbackSeconds, extractPeaks)
  signal.throwIfAborted()
  return { blob, seconds, ...(peaks != null ? { peaks } : {}) }
}

async function withAbortableTask<T extends TaskType.GenerateSound | TaskType.GenerateSpeech, R>(
  taskType: T,
  signal: AbortSignal,
  run: (task: Task<T>) => Promise<R>
): Promise<R> {
  signal.throwIfAborted()
  const task = new Task(taskType)
  const onAbort = () => {
    void task.tryCancel()
    task.dispose()
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await run(task)
  } finally {
    signal.removeEventListener('abort', onAbort)
    task.dispose()
  }
}

export function generateSoundSamples(
  settings: SoundGenSettings,
  count: number,
  signal: AbortSignal,
  onSampleReady?: (index: number, sample: SoundSample) => void
): Promise<SoundSample[]> {
  const fallbackSeconds = settings.duration != null ? settings.duration / 1000 : DEFAULT_FALLBACK_SECONDS
  return withAbortableTask(TaskType.GenerateSound, signal, async (task) => {
    await task.start({ settings, n: count })
    signal.throwIfAborted()
    const result = await task.untilCompleted()
    signal.throwIfAborted()
    return Promise.all(
      result.audioUrls.map(async (universalUrl, index) => {
        const sample = await fetchAudioSample(universalUrl, fallbackSeconds, signal)
        onSampleReady?.(index, sample)
        return sample
      })
    )
  })
}

export function generateSpeechSample(settings: SpeechSettings, signal: AbortSignal): Promise<SoundSample> {
  return withAbortableTask(TaskType.GenerateSpeech, signal, async (task) => {
    await task.start({ settings })
    signal.throwIfAborted()
    const result = await task.untilCompleted()
    signal.throwIfAborted()
    return fetchAudioSample(result.audioUrl, DEFAULT_FALLBACK_SECONDS, signal, true)
  })
}

export function getVoicePreview(voiceId: SpeechVoice): Promise<SoundSample> {
  const cached = voicePreviewCache.get(voiceId)
  if (cached != null) return cached

  const pending = (async () => {
    const url = new URL(`./samples/voice-${voiceId}.mp3`, import.meta.url).href
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not load voice preview ${voiceId}: ${response.status}`)
    const blob = normalizeAudioBlob(await response.blob())
    const { seconds } = await measureAudioInfo(blob, DEFAULT_FALLBACK_SECONDS)
    return { blob, seconds }
  })().catch((error) => {
    voicePreviewCache.delete(voiceId)
    throw error
  })

  voicePreviewCache.set(voiceId, pending)
  return pending
}

function resolveDuration(audio: HTMLAudioElement, fallbackSeconds: number): number {
  return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallbackSeconds
}

export function useSoundPreviewPlayer<TKey>(): SoundPreviewPlayer<TKey> {
  const playing = shallowRef<TKey | null>(null)
  const playingProgress = ref(0)

  let playbackAudio: HTMLAudioElement | null = null
  let playbackSeconds = 0
  let playbackObjectUrl: string | null = null
  let playbackRafId: number | null = null
  const player = registerPlayer(stopPlayback)

  function stopRaf() {
    if (playbackRafId != null) {
      cancelAnimationFrame(playbackRafId)
      playbackRafId = null
    }
  }

  function startRaf(audio: HTMLAudioElement, fallbackSeconds: number) {
    stopRaf()
    const tick = () => {
      if (playbackAudio !== audio || audio.paused || audio.ended) return
      const duration = resolveDuration(audio, fallbackSeconds) || 1
      playingProgress.value = Math.max(0, Math.min(1, audio.currentTime / duration))
      playbackRafId = requestAnimationFrame(tick)
    }
    playbackRafId = requestAnimationFrame(tick)
  }

  function stopPlayback() {
    stopRaf()
    if (playbackAudio != null) {
      playbackAudio.pause()
      playbackAudio.onended = null
      playbackAudio.onerror = null
      playbackAudio = null
    }
    playbackSeconds = 0
    if (playbackObjectUrl != null) {
      URL.revokeObjectURL(playbackObjectUrl)
      playbackObjectUrl = null
    }
    playing.value = null
    playingProgress.value = 0
    player.onStopped()
  }

  async function startPlayback(blob: Blob, seconds: number, key: TKey, startRatio = 0) {
    const clampedRatio = Math.max(0, Math.min(1, startRatio))
    stopPlayback()
    player.onStart()

    const objectUrl = URL.createObjectURL(blob)
    const audio = new Audio(objectUrl)
    playbackAudio = audio
    playbackSeconds = seconds
    playbackObjectUrl = objectUrl
    playing.value = key
    playingProgress.value = clampedRatio

    const handleStopIfCurrent = () => {
      if (playbackAudio === audio) stopPlayback()
    }
    audio.onended = handleStopIfCurrent
    audio.onerror = handleStopIfCurrent

    try {
      if (clampedRatio > 0 && seconds > 0) {
        audio.currentTime = clampedRatio * seconds
      }
      await audio.play()
      if (playbackAudio !== audio) return
      if (clampedRatio > 0) {
        const target = clampedRatio * resolveDuration(audio, seconds)
        if (Number.isFinite(target) && Math.abs(audio.currentTime - target) > 0.1) {
          audio.currentTime = target
        }
      }
      startRaf(audio, seconds)
    } catch (error) {
      if (playbackAudio !== audio) return
      stopPlayback()
      throw error
    }
  }

  function seekPlayback(ratio: number): boolean {
    if (playbackAudio == null || playing.value == null) return false
    const clampedRatio = Math.max(0, Math.min(1, ratio))
    const duration = resolveDuration(playbackAudio, playbackSeconds)
    if (duration > 0) {
      playbackAudio.currentTime = clampedRatio * duration
    }
    playingProgress.value = clampedRatio
    return true
  }

  onBeforeUnmount(() => {
    stopPlayback()
  })

  return {
    playing,
    playingProgress,
    startPlayback,
    seekPlayback,
    stopPlayback
  }
}
