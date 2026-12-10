import { trimAndApplyGainToWavBlob } from '@/utils/audio'
import {
  TaskType,
  type Lang,
  type SoundAssetSettings,
  type SoundKind,
  type SoundSettings,
  type SpeechTone
} from '@/apis/aigc'
import { cloudHelpers } from '@/models/common/cloud'
import { Task } from '@/models/spx/gen/common'
import type { SpxProject } from '@/models/spx/project'
import { SPEECH_VOICES_BY_CATEGORY, type SpeechVoiceCategory } from './SpeechVoiceSelector.vue'
import { derivePromptBaseName } from './audio-preview'

export type { SoundKind }

export type Sample = {
  blob: Blob
  seconds: number
}

export type VoicePreview = {
  blob: Blob
  seconds: number
}

export type GenerateSoundOptions = {
  /** When true, generates candidates locally from bundled audio assets without calling backend APIs. */
  demo?: boolean
}

const DEFAULT_DEMO_VOICE_ID = 'longanlingxin_v3.1'

const VOICE_PREVIEW_DURATIONS: Record<string, number> = {
  'xunanchuan_v3.1': 4.06,
  'longanyang_v3.1': 3.89,
  'longanlang_v3.1': 3.74,
  'longsanshu_v3.1': 5.09,
  'longanlingxin_v3.1': 3.65,
  'longanhuan_v3.1': 4.37,
  'longanfengyue_v3.1': 3.89,
  'longanlingxi_v3.1': 3.65,
  'longjielidou_v3.1': 3.82,
  'longpaopao_v3.1': 4.61,
  'longniuniu_v3.1': 3.17,
  'longhuohuo_v3.1': 3.98
}

const PREVIEW_SAMPLE_RATE = 24000
const DEMO_MUSIC_DURATION_SECONDS = 12
const DEMO_EFFECT_FALLBACK_SECONDS = 1.6
const DEMO_ENRICH_DELAY_MS = 500
const DEMO_TAKE_BASE_DELAY_MS = 520
const DEMO_TAKE_STEP_DELAY_MS = 260

const DEMO_SPEECH_TONE_EFFECTS: Record<SpeechTone, { rate: number; gain: number }> = {
  auto: { rate: 1.0, gain: 1.0 },
  happy: { rate: 1.05, gain: 1.02 },
  angry: { rate: 1.08, gain: 1.06 },
  sad: { rate: 0.9, gain: 0.92 },
  calm: { rate: 0.96, gain: 0.96 }
}

const MUSIC_PROMPT_PATTERN = /音乐|配乐|背景乐|旋律|曲|节奏|伴奏|music|bgm|melody|theme|song|ost|loop/i
const AMBIENCE_PROMPT_PATTERN = /风|雨|森林|海浪|环境|氛围|鸟|溪|夜|篝火|wind|rain|forest|ocean|ambient|nature|fire/i

const voicePreviewCache = new Map<string, VoicePreview>()

export let soundGenDemoEnabled = false

export function setSoundGenDemoEnabled(enabled: boolean) {
  soundGenDemoEnabled = enabled
}

/** Returns true when `project` is the unauthenticated `/editor/~demo/sound-lab` preview project. */
export function isSoundDemoProject(project: SpxProject | null | undefined): boolean {
  return project != null && project.owner == null && project.name === 'sound-lab'
}

/** Returns true when sound enrichment and generation should use local demo simulation instead of backend APIs. */
export function shouldUseSoundDemo(project: SpxProject | null | undefined): boolean {
  return soundGenDemoEnabled || isSoundDemoProject(project)
}

function delayWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function measureAudioDuration(blob: Blob, fallbackSeconds: number): Promise<number> {
  if (typeof OfflineAudioContext !== 'undefined') {
    try {
      const decoder = new OfflineAudioContext(1, 1, PREVIEW_SAMPLE_RATE)
      const audioBuffer = await decoder.decodeAudioData(await blob.arrayBuffer())
      if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
        return audioBuffer.duration
      }
    } catch {
      // Fall back to caller duration below when browser audio decoding fails.
    }
  }
  return fallbackSeconds
}

/** Locally enriches a sound prompt for the unauthenticated `/editor/~demo/sound-lab` preview. */
export async function enrichDemoSoundSettings(
  input: string,
  lang: Lang,
  signal: AbortSignal,
  soundType: 'auto' | 'effect' | 'ambience' | 'music' = 'auto'
): Promise<SoundAssetSettings> {
  await delayWithAbort(DEMO_ENRICH_DELAY_MS, signal)
  const trimmed = input.trim()
  const name = derivePromptBaseName(trimmed, lang === 'zh' ? '声音' : 'sound')

  const isMusic = soundType === 'music' || (soundType === 'auto' && MUSIC_PROMPT_PATTERN.test(trimmed))
  if (isMusic) {
    return {
      name,
      description:
        lang === 'zh'
          ? `${trimmed}，主旋律层次清晰，配器轻巧饱满，节奏稳定富有律动感，收尾自然干净。`
          : `${trimmed}, with a clear melodic lead, balanced game instrumentation, steady rhythmic pulse, and a clean tail fade.`
    }
  }

  const isAmbience = soundType === 'ambience' || (soundType === 'auto' && AMBIENCE_PROMPT_PATTERN.test(trimmed))
  if (isAmbience) {
    return {
      name,
      description:
        lang === 'zh'
          ? `${trimmed}，空间感自然柔和，远近环境细节层次分明，听感舒缓沉浸且无杂音。`
          : `${trimmed}, with gentle spatial depth, layered natural ambient textures, and a smooth clean tail.`
    }
  }

  return {
    name,
    description:
      lang === 'zh'
        ? `${trimmed}，起音干脆利落，中频质感清晰饱满，尾音短促干净不拖沓，适合游戏即时反馈。`
        : `${trimmed}, with a crisp immediate attack, clear focused timbre, and a tight clean decay suited for responsive game feedback.`
  }
}

async function loadDemoSoundSample(settings: SoundSettings, takeIndex: number, signal: AbortSignal): Promise<Sample> {
  const isMusic = settings.kind === 'music' || (settings.kind === 'sound' && MUSIC_PROMPT_PATTERN.test(settings.prompt))
  const variant = (takeIndex % 4) + 1
  const file = `${isMusic ? 'music' : 'effect'}-${variant}`
  const targetSeconds = settings.duration ?? (isMusic ? DEMO_MUSIC_DURATION_SECONDS : DEMO_EFFECT_FALLBACK_SECONDS)

  const url = new URL(`./samples/${file}.mp3`, import.meta.url).href
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Could not load demo sound sample ${file}: ${response.status}`)
  }

  const rawBlob = await response.blob()
  signal.throwIfAborted()
  const mp3Blob = rawBlob.type === '' ? new Blob([rawBlob], { type: 'audio/mpeg' }) : rawBlob

  if (typeof OfflineAudioContext === 'undefined') {
    return { blob: mp3Blob, seconds: targetSeconds }
  }

  try {
    const decoder = new OfflineAudioContext(1, 1, PREVIEW_SAMPLE_RATE)
    const audio = await decoder.decodeAudioData(await mp3Blob.arrayBuffer())
    signal.throwIfAborted()

    const maxSamples =
      settings.duration != null
        ? Math.min(Math.round(settings.duration * audio.sampleRate), audio.length)
        : isMusic
          ? Math.min(Math.round(DEMO_MUSIC_DURATION_SECONDS * audio.sampleRate), audio.length)
          : audio.length
    const fade = Math.min(maxSamples, Math.round(0.03 * audio.sampleRate))
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const pcm = audio.getChannelData(channel)
      for (let i = 0; i < fade; i++) {
        pcm[maxSamples - fade + i] *= 1 - i / fade
      }
    }

    const wavBlob = await trimAndApplyGainToWavBlob(audio, 0, maxSamples / audio.length, 1)
    signal.throwIfAborted()
    return {
      blob: wavBlob,
      seconds: maxSamples / audio.sampleRate
    }
  } catch (error) {
    if (signal.aborted) throw error
    return { blob: mp3Blob, seconds: targetSeconds }
  }
}

function resolveDemoSpeechVoiceId(style: string | undefined, takeIndex: number): string {
  if (style === 'male' || style === 'female' || style === 'child') {
    const actors = SPEECH_VOICES_BY_CATEGORY[style as SpeechVoiceCategory]
    return actors[takeIndex % actors.length].value
  }
  if (style != null && VOICE_PREVIEW_DURATIONS[style] != null) {
    return style
  }
  const defaultActors = SPEECH_VOICES_BY_CATEGORY.female
  return defaultActors[takeIndex % defaultActors.length]?.value ?? DEFAULT_DEMO_VOICE_ID
}

async function loadDemoSpeechSample(
  style: string | undefined,
  tone: SoundSettings['tone'],
  speed: number | undefined,
  takeIndex: number,
  signal: AbortSignal
): Promise<Sample> {
  const resolvedVoiceId = resolveDemoSpeechVoiceId(style, takeIndex)
  const safeSpeed = speed != null && speed > 0 ? speed : 1
  const { rate: rateFactor, gain } = DEMO_SPEECH_TONE_EFFECTS[tone ?? 'auto']
  const effectiveRate = Math.max(0.5, Math.min(2.0, safeSpeed * rateFactor))
  const fallbackSeconds = Math.round((VOICE_PREVIEW_DURATIONS[resolvedVoiceId] / effectiveRate) * 100) / 100

  const preview = await getVoicePreview(resolvedVoiceId)
  signal.throwIfAborted()

  if (typeof OfflineAudioContext === 'undefined') {
    return { blob: preview.blob, seconds: fallbackSeconds }
  }

  try {
    const decoder = new OfflineAudioContext(1, 1, PREVIEW_SAMPLE_RATE)
    const decoded = await decoder.decodeAudioData(await preview.blob.arrayBuffer())
    signal.throwIfAborted()

    const renderedLength = Math.max(1, Math.ceil(decoded.length / effectiveRate))
    const renderCtx = new OfflineAudioContext(decoded.numberOfChannels, renderedLength, decoded.sampleRate)
    const source = renderCtx.createBufferSource()
    source.buffer = decoded
    source.playbackRate.value = effectiveRate
    source.connect(renderCtx.destination)
    source.start(0)
    const rendered = await renderCtx.startRendering()
    signal.throwIfAborted()

    const wavBlob = await trimAndApplyGainToWavBlob(rendered, 0, 1, gain)
    signal.throwIfAborted()
    return {
      blob: wavBlob,
      seconds: rendered.duration
    }
  } catch (error) {
    if (signal.aborted) throw error
    return { blob: preview.blob, seconds: fallbackSeconds }
  }
}

async function generateDemoTakes(
  settings: SoundSettings,
  count: number,
  signal: AbortSignal,
  onTakeReady?: (index: number, sample: Sample) => void
): Promise<Sample[]> {
  signal.throwIfAborted()
  return Promise.all(
    Array.from({ length: count }, async (_, index) => {
      await delayWithAbort(DEMO_TAKE_BASE_DELAY_MS + index * DEMO_TAKE_STEP_DELAY_MS, signal)
      const sample =
        settings.kind === 'speech'
          ? await loadDemoSpeechSample(settings.style, settings.tone, settings.speed, index, signal)
          : await loadDemoSoundSample(settings, index, signal)
      signal.throwIfAborted()
      onTakeReady?.(index, sample)
      return sample
    })
  )
}

export async function generateSoundTakes(
  settings: SoundSettings,
  count: number,
  signal: AbortSignal,
  onTakeReady?: (index: number, sample: Sample) => void,
  options?: GenerateSoundOptions
): Promise<Sample[]> {
  if (options?.demo === true) {
    return generateDemoTakes(settings, count, signal, onTakeReady)
  }

  signal.throwIfAborted()

  const task = new Task(TaskType.GenerateSound)
  const onAbort = () => {
    void task.tryCancel()
    task.dispose()
  }
  signal.addEventListener('abort', onAbort, { once: true })

  try {
    await task.start({ settings, n: count })
    signal.throwIfAborted()
    const result = await task.untilCompleted()
    signal.throwIfAborted()

    const fallbackSeconds = settings.kind === 'speech' ? 3 : settings.duration ?? 3
    const takes = await Promise.all(
      result.audioUrls.map(async (universalUrl, index) => {
        const webUrl = await cloudHelpers.universalUrlToWebUrl(universalUrl)
        signal.throwIfAborted()
        const response = await fetch(webUrl, { signal })
        if (!response.ok) {
          throw new Error(`Failed to fetch generated sound (${response.status})`)
        }
        const rawBlob = await response.blob()
        signal.throwIfAborted()
        const blob = rawBlob.type === '' ? new Blob([rawBlob], { type: 'audio/mpeg' }) : rawBlob
        const seconds = await measureAudioDuration(blob, fallbackSeconds)
        signal.throwIfAborted()
        const sample: Sample = { blob, seconds }
        onTakeReady?.(index, sample)
        return sample
      })
    )
    return takes
  } finally {
    signal.removeEventListener('abort', onAbort)
    task.dispose()
  }
}

export async function getVoicePreview(voiceId: string): Promise<VoicePreview> {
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
  const seconds = await measureAudioDuration(blob, fallbackDuration)
  const preview: VoicePreview = { blob, seconds }
  voicePreviewCache.set(voiceId, preview)
  return preview
}
