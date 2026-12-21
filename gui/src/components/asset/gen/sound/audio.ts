import { TaskType, type SoundGenSettings, type SpeechSettings, type SpeechVoice } from '@/apis/aigc'
import type { UniversalUrl } from '@/apis/common'
import { cloudHelpers } from '@/models/common/cloud'
import { fromBlob, type File } from '@/models/common/file'
import { Task } from '@/models/game/gen/common'

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const firstClause = prompt
    .trim()
    .split(/[，。！？,.!?\n]/)[0]
    .trim()
  const sanitized = firstClause.replace(/[\\/:*?"<>|]/g, '').trim()
  if (sanitized === '') return defaultBaseName
  return sanitized.length > 18 ? sanitized.slice(0, 18).trim() : sanitized
}

function normalizeAudioBlob(rawBlob: Blob): Blob {
  const mime = rawBlob.type.split(';')[0].trim().toLowerCase()
  const target =
    mime === '' || mime === 'application/octet-stream' || mime === 'audio/mpeg' || mime === 'audio/mp3'
      ? 'audio/mpeg'
      : mime === 'audio/wav' || mime === 'audio/x-wav' || mime === 'audio/wave'
        ? 'audio/wav'
        : null
  return target != null && rawBlob.type !== target ? new Blob([rawBlob], { type: target }) : rawBlob
}

async function fetchAudioFile(universalUrl: UniversalUrl, signal: AbortSignal): Promise<File> {
  const webUrl = await cloudHelpers.universalUrlToWebUrl(universalUrl)
  signal.throwIfAborted()
  const response = await fetch(webUrl, { signal })
  if (!response.ok) throw new Error(`Failed to fetch generated sound (${response.status})`)
  const blob = normalizeAudioBlob(await response.blob())
  signal.throwIfAborted()
  const ext = blob.type === 'audio/mpeg' ? 'mp3' : 'wav'
  return fromBlob(`sound.${ext}`, blob)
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

export function generateSoundFiles(
  settings: SoundGenSettings,
  count: number,
  signal: AbortSignal,
  onFileReady?: (index: number, file: File) => void
): Promise<File[]> {
  return withAbortableTask(TaskType.GenerateSound, signal, async (task) => {
    await task.start({ settings, n: count })
    signal.throwIfAborted()
    const result = await task.untilCompleted()
    signal.throwIfAborted()
    return Promise.all(
      result.audioUrls.map(async (universalUrl, index) => {
        const file = await fetchAudioFile(universalUrl, signal)
        onFileReady?.(index, file)
        return file
      })
    )
  })
}

export function generateSpeechFile(settings: SpeechSettings, signal: AbortSignal): Promise<File> {
  return withAbortableTask(TaskType.GenerateSpeech, signal, async (task) => {
    await task.start({ settings })
    signal.throwIfAborted()
    const result = await task.untilCompleted()
    signal.throwIfAborted()
    return fetchAudioFile(result.audioUrl, signal)
  })
}

export function getVoicePreviewUrl(voiceId: SpeechVoice): string {
  return new URL(`./samples/voice-${voiceId}.mp3`, import.meta.url).href
}
