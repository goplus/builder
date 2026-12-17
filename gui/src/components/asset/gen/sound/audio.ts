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

export type VoicePreview = {
  blob: Blob
  seconds: number
}

export type SoundPreviewPlayer<TKey> = {
  playing: ShallowRef<TKey | null>
  playingProgress: Ref<number>
  startPlayback: (blob: Blob, seconds: number, key: TKey, startRatio?: number) => Promise<void>
  seekPlayback: (seconds: number, key: TKey, ratio: number, isSameKey: (a: TKey, b: TKey) => boolean) => boolean
  stopPlayback: () => void
}

const PREVIEW_SAMPLE_RATE = 24000
const WAVEFORM_POINT_COUNT = 80
const DEFAULT_FALLBACK_SECONDS = 3

const VOICE_PREVIEW_DURATIONS: Record<SpeechVoice, number> = {
  'deep-male': 4.06,
  'sunny-youth': 3.89,
  'crisp-youth': 3.74,
  'steady-uncle': 5.09,
  'gentle-female': 3.65,
  'lively-female': 4.37,
  'warm-female': 3.89,
  'sweet-girl': 3.65,
  'playful-boy': 3.82,
  'sweet-child': 4.61,
  'sunny-boy': 3.17,
  'lively-kid': 3.98
}

const voicePreviewCache = new Map<SpeechVoice, VoicePreview>()

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const trimmed = prompt.trim()
  if (trimmed === '') return defaultBaseName
  const firstClause = trimmed.split(/[，。！？,.!?\n]/)[0].trim()
  const sanitized = firstClause.replace(/[\\/:*?"<>|]/g, '').trim()
  if (sanitized === '') return defaultBaseName
  return sanitized.length > 18 ? sanitized.slice(0, 18).trim() : sanitized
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

async function measureAudioInfo(blob: Blob, fallbackSeconds: number): Promise<{ seconds: number; peaks?: number[] }> {
  if (typeof OfflineAudioContext !== 'undefined') {
    try {
      const decoder = new OfflineAudioContext(1, 1, PREVIEW_SAMPLE_RATE)
      const audioBuffer = await decoder.decodeAudioData(await blob.arrayBuffer())
      if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
        return {
          seconds: audioBuffer.duration,
          peaks: extractWaveformPeaks(audioBuffer)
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
  signal: AbortSignal
): Promise<SoundSample> {
  const webUrl = await cloudHelpers.universalUrlToWebUrl(universalUrl)
  signal.throwIfAborted()
  const response = await fetch(webUrl, { signal })
  if (!response.ok) {
    throw new Error(`Failed to fetch generated sound (${response.status})`)
  }
  const rawBlob = await response.blob()
  signal.throwIfAborted()
  const blob = rawBlob.type === '' ? new Blob([rawBlob], { type: 'audio/mpeg' }) : rawBlob
  const { seconds, peaks } = await measureAudioInfo(blob, fallbackSeconds)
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
    return fetchAudioSample(result.audioUrl, DEFAULT_FALLBACK_SECONDS, signal)
  })
}

export async function getVoicePreview(voiceId: SpeechVoice): Promise<VoicePreview> {
  const cached = voicePreviewCache.get(voiceId)
  if (cached != null) return cached

  const fallbackDuration = VOICE_PREVIEW_DURATIONS[voiceId]
  if (fallbackDuration == null) {
    throw new Error(`Unknown speech voice preview: ${voiceId}`)
  }

  const url = new URL(`./samples/voice-${voiceId}.mp3`, import.meta.url).href
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load voice preview ${voiceId}: ${response.status}`)
  const rawBlob = await response.blob()
  const blob = rawBlob.type === '' ? new Blob([rawBlob], { type: 'audio/mpeg' }) : rawBlob
  const { seconds } = await measureAudioInfo(blob, fallbackDuration)
  const preview: VoicePreview = { blob, seconds }
  voicePreviewCache.set(voiceId, preview)
  return preview
}

export function useSoundPreviewPlayer<TKey>(): SoundPreviewPlayer<TKey> {
  const playing = shallowRef<TKey | null>(null)
  const playingProgress = ref(0)

  let playbackAudio: HTMLAudioElement | null = null
  let playbackObjectUrl: string | null = null
  let playbackRafId: number | null = null
  const player = registerPlayer(stopPlayback)

  function stopRaf() {
    if (playbackRafId != null) {
      cancelAnimationFrame(playbackRafId)
      playbackRafId = null
    }
  }

  function startRaf(audio: HTMLAudioElement, totalSeconds: number) {
    stopRaf()
    const tick = () => {
      if (playbackAudio !== audio || audio.paused || audio.ended) return
      const denominator = totalSeconds > 0 ? totalSeconds : audio.duration || 1
      playingProgress.value = Math.max(0, Math.min(1, audio.currentTime / denominator))
      playbackRafId = requestAnimationFrame(tick)
    }
    playbackRafId = requestAnimationFrame(tick)
  }

  function stopPlayback() {
    stopRaf()
    if (playbackAudio != null) {
      playbackAudio.pause()
      playbackAudio.ontimeupdate = null
      playbackAudio.onended = null
      playbackAudio = null
    }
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
    playbackObjectUrl = objectUrl
    playing.value = key
    playingProgress.value = clampedRatio

    audio.onended = () => {
      if (playbackAudio === audio) stopPlayback()
    }

    try {
      if (clampedRatio > 0 && seconds > 0) {
        audio.currentTime = clampedRatio * seconds
      }
      await audio.play()
      if (playbackAudio !== audio) return
      if (clampedRatio > 0) {
        const target = clampedRatio * (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : seconds)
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

  function seekPlayback(seconds: number, key: TKey, ratio: number, isSameKey: (a: TKey, b: TKey) => boolean): boolean {
    const clampedRatio = Math.max(0, Math.min(1, ratio))
    if (playbackAudio != null && playing.value != null && isSameKey(playing.value, key)) {
      const duration =
        Number.isFinite(playbackAudio.duration) && playbackAudio.duration > 0 ? playbackAudio.duration : seconds
      if (duration > 0) {
        playbackAudio.currentTime = clampedRatio * duration
      }
      playingProgress.value = clampedRatio
      return true
    }
    return false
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
