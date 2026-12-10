/**
 * @desc AIGC-related APIs of spx-backend
 */

import {
  AnimationLoopMode,
  ArtStyle,
  BackdropCategory,
  client,
  type FileCollection,
  Perspective,
  SpriteCategory,
  type UniversalUrl
} from './common'
import type { AssetExtraSettings, AssetType } from './asset'
// TODO: avoid dep from apis to models
import type { State } from '@/models/spx/sprite'

export type ProjectSettings = {
  name: string
  description: string
  artStyle: ArtStyle
  perspective: Perspective
}

export type SpriteSettings = {
  name: string
  category: SpriteCategory
  description: string
  artStyle: ArtStyle
  perspective: Perspective
}

export const enum Facing {
  Front = 'front',
  Back = 'back',
  Left = 'left',
  Right = 'right',
  Unspecified = 'unspecified'
}

export type CostumeSettings = {
  name: string
  description: string
  facing: Facing
  artStyle: ArtStyle
  perspective: Perspective
  referenceImageUrl: UniversalUrl | null
}

export type AnimationSettings = {
  name: string
  description: string
  artStyle: ArtStyle
  perspective: Perspective
  loopMode: AnimationLoopMode
  referenceFrameUrl: UniversalUrl | null
}

export type BackdropSettings = {
  name: string
  category: BackdropCategory
  description: string
  artStyle: ArtStyle
  perspective: Perspective
  referenceImageUrl: UniversalUrl | null
}

export type SoundKind = 'sound' | 'music' | 'effect' | 'speech'

export type SoundAssetSettings = {
  name: string
  description: string
}

export type SpeechTone = 'auto' | 'happy' | 'angry' | 'sad' | 'calm'

export type SoundSettings = {
  kind: SoundKind
  prompt: string
  /** Duration in seconds for music (5..60) and effect (1..10). */
  duration?: number
  /** Speech speed multiplier (0.5..2.0) for speech. */
  speed?: number
  /** Genre (music), style (effect), or voice category / concrete voice ID (speech). */
  style?: string
  /** Optional delivery tone for speech synthesis. */
  tone?: Exclude<SpeechTone, 'auto'>
}

export const enum TaskType {
  RemoveBackground = 'removeBackground',
  GenerateCostume = 'generateCostume',
  GenerateAnimationVideo = 'generateAnimationVideo',
  ExtractVideoFrames = 'extractVideoFrames',
  GenerateBackdrop = 'generateBackdrop',
  GenerateSound = 'generateSound'
}

export const enum TaskStatus {
  Pending = 'pending',
  Processing = 'processing',
  Cancelling = 'cancelling',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Failed = 'failed'
}

export function isTerminalTaskStatus(status: TaskStatus): boolean {
  return status === TaskStatus.Completed || status === TaskStatus.Cancelled || status === TaskStatus.Failed
}

export const enum TaskErrorReason {
  InvalidInput = 'invalidInput',
  ContentPolicyViolation = 'contentPolicyViolation',
  GenerationFailed = 'generationFailed',
  Timeout = 'timeout',
  ServiceUnavailable = 'serviceUnavailable',
  InternalError = 'internalError'
}

export type TaskError = {
  reason: TaskErrorReason
  message: string
}

export type TaskResultRemoveBackground = {
  imageUrl: UniversalUrl
}

export type TaskResultGenerateCostume = {
  imageUrls: UniversalUrl[]
}

export type TaskResultGenerateAnimationVideo = {
  videoUrl: UniversalUrl
}

export type TaskResultExtractVideoFrames = {
  frameUrls: UniversalUrl[]
}

export type TaskResultGenerateBackdrop = {
  imageUrls: UniversalUrl[]
}

export type TaskResultGenerateSound = {
  audioUrls: UniversalUrl[]
}

export type TaskResult<T extends TaskType = TaskType> = {
  [TaskType.RemoveBackground]: TaskResultRemoveBackground
  [TaskType.GenerateCostume]: TaskResultGenerateCostume
  [TaskType.GenerateAnimationVideo]: TaskResultGenerateAnimationVideo
  [TaskType.ExtractVideoFrames]: TaskResultExtractVideoFrames
  [TaskType.GenerateBackdrop]: TaskResultGenerateBackdrop
  [TaskType.GenerateSound]: TaskResultGenerateSound
}[T]

export type Task<T extends TaskType = TaskType> = {
  id: string
  createdAt: string
  updatedAt: string
  type: T
  status: TaskStatus
  result?: TaskResult<T>
  error?: TaskError
}

export type TaskParamsRemoveBackground = {
  /**
   * URL of the image to remove background from.
   * Now supports images in format: JPEG, JPG, PNG, BMP, WEBP.
   */
  imageUrl: UniversalUrl
}

export const taskRemoveBackgroundSupportedImgExts = ['jpeg', 'jpg', 'png', 'bmp', 'webp']

export type TaskParamsGenerateCostume = {
  settings: CostumeSettings
  /** Number of costume images to generate. Defaults to 1. */
  n: number
}

export type TaskParamsGenerateAnimationVideo = {
  settings: AnimationSettings
}

export type TaskParamsExtractVideoFrames = {
  videoUrl: UniversalUrl
  /** Duration (in milliseconds) of the segment to extract frames from. Precision is 100ms. */
  duration: number
  /** Start time (in milliseconds) from which to extract frames. Precision is 100ms. */
  startTime?: number
  /** Interval between frames in milliseconds. Precision is 100ms. */
  interval?: number
}

export type TaskParamsGenerateBackdrop = {
  settings: BackdropSettings
  /** Number of backdrop images to generate. Defaults to 1. */
  n: number
}

export type TaskParamsGenerateSound = {
  settings: SoundSettings
  /** Number of sound takes to generate. Defaults to 1. */
  n: number
}

export type TaskParams<T extends TaskType = TaskType> = {
  [TaskType.RemoveBackground]: TaskParamsRemoveBackground
  [TaskType.GenerateCostume]: TaskParamsGenerateCostume
  [TaskType.GenerateAnimationVideo]: TaskParamsGenerateAnimationVideo
  [TaskType.ExtractVideoFrames]: TaskParamsExtractVideoFrames
  [TaskType.GenerateBackdrop]: TaskParamsGenerateBackdrop
  [TaskType.GenerateSound]: TaskParamsGenerateSound
}[T]

export function createTask<T extends TaskType>(type: T, params: TaskParams<T>, signal?: AbortSignal): Promise<Task<T>> {
  return client.post('/aigc/tasks', { type, parameters: params }, { signal }) as Promise<Task<T>>
}

export function getTask(taskID: string, signal?: AbortSignal): Promise<Task> {
  return client.get(`/aigc/tasks/${encodeURIComponent(taskID)}`, undefined, { signal }) as Promise<Task>
}

export function cancelTask(taskID: string, signal?: AbortSignal): Promise<Task> {
  return client.put(`/aigc/tasks/${encodeURIComponent(taskID)}/cancellation`, undefined, { signal }) as Promise<Task>
}

export const enum TaskEventType {
  Snapshot = 'snapshot',
  Cancelling = 'cancelling',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Failed = 'failed'
}

export type TaskEventSnapshot<T extends TaskType = TaskType> = {
  type: TaskEventType.Snapshot
  data: Task<T>
}

export type TaskEventCancelling = {
  type: TaskEventType.Cancelling
  data: Record<string, never>
}

export type TaskEventCompleted<T extends TaskType = TaskType> = {
  type: TaskEventType.Completed
  data: {
    result: TaskResult<T>
  }
}

export type TaskEventCancelled = {
  type: TaskEventType.Cancelled
  data: Record<string, never>
}

export type TaskEventFailed = {
  type: TaskEventType.Failed
  data: {
    error: TaskError
  }
}

export type TaskEvent<T extends TaskType = TaskType> =
  | TaskEventSnapshot<T>
  | TaskEventCancelling
  | TaskEventCompleted<T>
  | TaskEventCancelled
  | TaskEventFailed

export function subscribeTaskEvents(taskID: string, signal?: AbortSignal): AsyncGenerator<TaskEvent> {
  return client.getJSONSSE(`/aigc/tasks/${encodeURIComponent(taskID)}/events`, undefined, {
    signal
  }) as AsyncGenerator<TaskEvent>
}

export async function generateProjectDescription(content: string, knowledge: string, signal?: AbortSignal) {
  const result = (await client.post(
    '/aigc/project-descriptions',
    { content, knowledge },
    { signal, timeout: 60 * 1000 }
  )) as {
    description: string
  }
  return result.description
}

// TODO: merge with `AssetType`
export const enum AIGCAssetType {
  Sprite = 'sprite',
  Costume = 'costume',
  Animation = 'animation',
  Backdrop = 'backdrop',
  Sound = 'sound'
}

export type Lang = 'en' | 'zh'

export type EnrichAssetSettingsParams = {
  assetType: AIGCAssetType
  input: string
  settings?: SpriteSettings | CostumeSettings | AnimationSettings | BackdropSettings | SoundAssetSettings
  spriteSettings?: SpriteSettings
  projectSettings?: ProjectSettings
  lang?: Lang
}

export type EnrichAssetSettingsResult =
  | SpriteSettings
  | CostumeSettings
  | AnimationSettings
  | BackdropSettings
  | SoundAssetSettings

export function enrichAssetSettings(
  params: EnrichAssetSettingsParams,
  signal?: AbortSignal
): Promise<EnrichAssetSettingsResult> {
  return client.post('/aigc/asset-settings-enrichments', params, {
    signal,
    timeout: 60 * 1000
  }) as Promise<EnrichAssetSettingsResult>
}

export type SpriteContentSettings = {
  costumes: CostumeSettings[]
  animations: AnimationSettings[]
  animationBindings: Partial<Record<State, string>>
}

export function generateSpriteContentSettings(
  settings: SpriteSettings,
  lang?: Lang,
  signal?: AbortSignal
): Promise<SpriteContentSettings> {
  return client.post(
    '/aigc/sprite-content-settings',
    { settings, lang },
    { signal, timeout: 60 * 1000 }
  ) as Promise<SpriteContentSettings>
}

export function enrichBackdropSettings(
  input: string,
  settings?: BackdropSettings,
  projectSettings?: ProjectSettings,
  lang?: Lang,
  signal?: AbortSignal
): Promise<BackdropSettings> {
  return enrichAssetSettings(
    {
      assetType: AIGCAssetType.Backdrop,
      input,
      settings,
      projectSettings,
      lang
    },
    signal
  ) as Promise<BackdropSettings>
}

export function enrichCostumeSettings(
  input: string,
  settings?: CostumeSettings,
  spriteSettings?: SpriteSettings,
  projectSettings?: ProjectSettings,
  lang?: Lang,
  signal?: AbortSignal
): Promise<CostumeSettings> {
  return enrichAssetSettings(
    {
      assetType: AIGCAssetType.Costume,
      input,
      settings,
      spriteSettings,
      projectSettings,
      lang
    },
    signal
  ) as Promise<CostumeSettings>
}

export function enrichAnimationSettings(
  input: string,
  settings?: AnimationSettings,
  spriteSettings?: SpriteSettings,
  projectSettings?: ProjectSettings,
  lang?: Lang,
  signal?: AbortSignal
): Promise<AnimationSettings> {
  return enrichAssetSettings(
    {
      assetType: AIGCAssetType.Animation,
      input,
      settings,
      spriteSettings,
      projectSettings,
      lang
    },
    signal
  ) as Promise<AnimationSettings>
}

export function enrichSpriteSettings(
  input: string,
  settings?: SpriteSettings,
  projectSettings?: ProjectSettings,
  lang?: Lang,
  signal?: AbortSignal
): Promise<SpriteSettings> {
  return enrichAssetSettings(
    {
      assetType: AIGCAssetType.Sprite,
      input,
      settings,
      projectSettings,
      lang
    },
    signal
  ) as Promise<SpriteSettings>
}

export function enrichSoundSettings(
  input: string,
  settings?: SoundAssetSettings,
  projectSettings?: ProjectSettings,
  lang?: Lang,
  signal?: AbortSignal
): Promise<SoundAssetSettings> {
  return enrichAssetSettings(
    {
      assetType: AIGCAssetType.Sound,
      input,
      settings,
      projectSettings,
      lang
    },
    signal
  ) as Promise<SoundAssetSettings>
}

export type AssetAdoptionParams = {
  taskIds: string[]
  asset: {
    displayName: string
    type: AssetType
    description: string
    extraSettings: AssetExtraSettings
    filesHash?: string
    files: FileCollection
  }
}

export function adoptAsset(params: AssetAdoptionParams, signal?: AbortSignal) {
  return client.post('/aigc/asset-adoptions', params, { signal }) as Promise<void>
}
