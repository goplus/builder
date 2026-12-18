import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import type { Lang } from '@/utils/i18n'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import {
  type AnimationSettings,
  createTask,
  enrichAnimationSettings,
  isTerminalTaskStatus,
  type TaskParamsExtractVideoFrames,
  TaskType
} from '@/apis/aigc'
import type { GameProject } from '../project'
import { Sprite, type State } from '../sprite'
import type { File, Files } from '../../common/file'
import { ensureValidAnimationName, validateAnimationName } from '../common/asset-name'
import { createFileWithUniversalUrl, saveFile } from '../../common/cloud'
import { Animation, type RawAnimationConfig } from '../animation'
import { Costume, type RawCostumeConfig } from '../costume'
import type { SpriteGen } from './sprite-gen'
import {
  GenTaskStore,
  GenTaskTracker,
  GenVersions,
  getProjectSettings,
  getSpriteSettings,
  initialPhaseState,
  mapPhaseResult,
  Phase,
  Task,
  type PhaseSerialized,
  type PhaseState,
  type StoredGenVersions,
  type TaskSerialized
} from './common'
import {
  exportReferenceImageSelection,
  loadReferenceImageSelection,
  prepareReferenceImageForAigc,
  resolveInitialReferenceImageSelection,
  resolveReferenceCostume,
  type ReferenceImageSelection,
  type StoredReferenceImageSelection,
  validateAnimationReferenceImage,
  validateReferenceImage
} from './reference-image'

export type FramesConfig = Omit<TaskParamsExtractVideoFrames, 'videoUrl'>

export type AnimationGenVersion = {
  taskId: string
  settings: Omit<AnimationSettings, 'name'>
  referenceImageSelection: ReferenceImageSelection
  framesConfig: FramesConfig | null
}

type StoredAnimationGenVersion = {
  taskId: string
  settings: Omit<AnimationSettings, 'name'>
  reference: StoredReferenceImageSelection
  framesConfig: FramesConfig | null
}

export type AnimationGenSubmitInput = {
  settings: Partial<Omit<AnimationSettings, 'name' | 'referenceFrameUrl'>>
  referenceImageSelection: ReferenceImageSelection
}

export type AnimationGenInits = {
  id?: string
  suggested?: boolean
  boundStates?: State[]
  settings?: Partial<Omit<AnimationSettings, 'referenceFrameUrl'>>
  referenceCostumeId?: string | null
  referenceImageSelection?: ReferenceImageSelection
  video?: File
  framesConfig?: FramesConfig
  versions?: GenVersions<AnimationGenVersion>
  enrichPhase?: Phase<AnimationSettings>
  extractFramesTask?: Task<TaskType.ExtractVideoFrames>
  finishPhase?: Phase<Animation>
}

export type RawAnimationGenConfig = Prettify<
  Omit<
    AnimationGenInits,
    | 'versions'
    | 'enrichPhase'
    | 'extractFramesTask'
    | 'finishPhase'
    | 'video'
    | 'referenceCostumeId'
    | 'referenceImageSelection'
  > & {
    reference?: StoredReferenceImageSelection
    /** Read only for migration; new saves use reference. */
    referenceCostumeId?: string
    versionsSerialized?: StoredGenVersions<StoredAnimationGenVersion>
    enrichPhaseSerialized?: PhaseSerialized<AnimationSettings>
    extractFramesTaskSerialized?: TaskSerialized<TaskType.ExtractVideoFrames>
    finishPhaseSerialized?: PhaseSerialized<{
      animationConfig: RawAnimationConfig
      costumeConfigs: RawCostumeConfig[]
    }>
  }
>

const generateVideoActionName = { en: 'generate animation video', zh: '生成动画视频' }

const animationTaskStore = new GenTaskStore(TaskType.GenerateAnimationVideo, generateVideoActionName, ({ videoUrl }) =>
  createFileWithUniversalUrl(videoUrl)
)

function assetsPathFor(basePath: string, name: string) {
  return `${basePath}/animations/${encodePathSegment(name)}`
}

function sameReferenceSelection(left: ReferenceImageSelection, right: ReferenceImageSelection) {
  if (left?.type !== right?.type) return false
  if (left?.type === 'local-image' && right?.type === 'local-image') return left.file === right.file
  if (left?.type === 'costume' && right?.type === 'costume') return left.costumeId === right.costumeId
  return true
}

export class AnimationGen extends Disposable {
  id: string
  /** Whether this generation was auto-suggested after sprite creation. */
  suggested: boolean
  /** Sprite animation states to bind automatically when this animation generation is adopted. */
  boundStates: State[]
  parent: Sprite | SpriteGen | null = null
  setParent(parent: Sprite | SpriteGen | null) {
    this.parent = parent
  }
  get sprite(): Sprite | null {
    if (this.parent == null) return null
    return this.parent instanceof Sprite ? this.parent : this.parent.previewSprite
  }

  private versionHistory: GenVersions<AnimationGenVersion>
  private enrichPhase: Phase<AnimationSettings>
  private taskTracker: GenTaskTracker<TaskType.GenerateAnimationVideo, File>
  private presetVideo: File | null = null
  /** Trim range for a pre-supplied video before any version exists; versioned trims live on the versions. */
  private draftFramesConfig: FramesConfig | null = null
  private extractFramesTask: Task<TaskType.ExtractVideoFrames> | null
  private finishPhase: Phase<Animation>

  constructor(inits: AnimationGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.suggested = inits.suggested ?? false
    this.boundStates = [...(inits.boundStates ?? [])]
    this.versionHistory = inits.versions ?? new GenVersions()
    this.settings = {
      name: '',
      description: '',
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified,
      loopMode: AnimationLoopMode.NonLoopable,
      referenceFrameUrl: null,
      ...inits.settings
    }
    this.referenceImageSelection = resolveInitialReferenceImageSelection(
      inits.referenceImageSelection,
      inits.referenceCostumeId
    )
    this.enrichPhase = inits.enrichPhase ?? new Phase({ en: 'enrich animation settings', zh: '丰富动画设置' })
    this.taskTracker = new GenTaskTracker(animationTaskStore, this.getSignal())
    this.presetVideo = inits.video ?? null
    this.draftFramesConfig = inits.framesConfig ?? null
    this.extractFramesTask = inits.extractFramesTask ?? null
    if (this.extractFramesTask != null) this.addDisposable(this.extractFramesTask)
    this.finishPhase =
      inits.finishPhase ?? new Phase({ en: 'extract frames and save animation', zh: '提取帧并保存动画' })
    const reactiveThis = reactive(this) as this
    reactiveThis.taskTracker.observe(reactiveThis.currentTaskId)
    this.addDisposer(() => {
      reactiveThis.taskTracker.dispose()
      reactiveThis.setParent(null)
    })
    return reactiveThis
  }

  get name() {
    return this.settings.name
  }
  setName(name: string) {
    if (name === this.name) return
    const err = validateAnimationName(name, this.parent)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.settings.name = name
    this.result?.setName(name)
  }

  /** Whether any enrichment, video generation, or finishing work is currently running. */
  get busy() {
    return (
      this.generateVideoState.status === 'running' ||
      this.enrichState.status === 'running' ||
      this.finishState.status === 'running'
    )
  }

  /** Whether this generation currently has a previewable video. */
  get hasMedia() {
    return this.video != null
  }

  /** Generation snapshots available for version switching, ordered oldest to newest. */
  get versions(): readonly AnimationGenVersion[] {
    return this.versionHistory.items
  }

  /** Index of the currently selected version in `versions`, or `-1` when there are no versions. */
  get versionIndex() {
    return this.versionHistory.index
  }

  /** The currently selected version, or `null` when there are no versions. */
  get currentVersion() {
    return this.versionHistory.current
  }

  /** Task ID of the currently selected version, or `null` when there is no version. */
  get currentTaskId() {
    return this.versionHistory.current?.taskId ?? null
  }

  /** Reference costume recorded on the currently selected version, used for pivot alignment when finishing. */
  get versionReferenceCostume() {
    return resolveReferenceCostume(this.sprite, this.versionHistory.current?.referenceImageSelection)
  }

  /** Whether navigating back to a previous version (or dismissing a pre-task error) is currently available. */
  get canGoPreviousVersion() {
    if (this.busy) return false
    return this.taskTracker.isStartFailed ? this.versionIndex >= 0 : this.versionIndex > 0
  }

  // Version switching only moves the browsing cursor and resets transient state; the viewed
  // version's settings, reference and frames config are read from the version itself, keeping
  // version navigation out of the persisted draft fields.
  private applyVersion() {
    this.taskTracker.resetStart()
    this.enrichPhase.reset()
    this.resetFinishState()
    this.resetExtractFramesTask()
    this.presetVideo = null
    this.taskTracker.observe(this.currentTaskId)
  }

  /** Moves to the previous version, or restores the current version after a pre-task generation error. */
  previousVersion() {
    if (!this.canGoPreviousVersion) return
    if (this.taskTracker.isStartFailed && this.versionHistory.current != null) {
      this.taskTracker.resetStart()
      return
    }
    if (this.versionHistory.previous() != null) this.applyVersion()
  }

  /** Moves to the next generated version when available. */
  nextVersion() {
    if (this.busy) return
    if (this.versionHistory.next() != null) this.applyVersion()
  }

  /** Discards all generated versions and resets to the initial input of the first version. */
  discard() {
    if (this.busy) return
    const initial = this.versionHistory.discard()
    if (initial == null) return
    this.setSettings(initial.settings)
    this.referenceImageSelection = initial.referenceImageSelection
    this.draftFramesConfig = null
    this.applyVersion()
  }

  get enrichState() {
    return this.enrichPhase.state
  }
  async enrich(project: GameProject, lang: Lang) {
    const sprite = this.sprite
    if (sprite == null) throw new Error('parent sprite expected')
    const enriched = await this.enrichPhase.track(
      enrichAnimationSettings(
        this.settings.description,
        this.settings,
        getSpriteSettings(sprite),
        getProjectSettings(project),
        lang
      )
    )
    this.setSettings(enriched)
  }

  settings: AnimationSettings
  /**
   * Update multiple settings at once.
   * NOTE: the name in updates may be altered to avoid conflict
   */
  setSettings(updates: Partial<AnimationSettings>) {
    if (updates.name != null && updates.name !== this.settings.name) {
      const newName = ensureValidAnimationName(updates.name, this.parent)
      updates = { ...updates, name: newName }
    }
    Object.assign(this.settings, updates)
  }

  referenceImageSelection: ReferenceImageSelection
  get referenceCostume() {
    return resolveReferenceCostume(this.sprite, this.referenceImageSelection)
  }
  setReferenceCostume(costumeId: string | null) {
    this.setReferenceImageSelection(costumeId == null ? null : { type: 'costume', costumeId })
  }

  private invalidateInFlightGeneration() {
    if (this.taskTracker.isStarting) {
      void this.taskTracker.cancel()
      this.taskTracker.resetStart()
    }
    if (this.taskTracker.isObservedRunning) {
      void this.taskTracker.cancel()
      this.versionHistory.popCurrent()
      this.taskTracker.observe(this.currentTaskId)
    }
  }

  setReferenceImageSelection(selection: ReferenceImageSelection) {
    if (selection?.type === 'local-image') validateReferenceImage(selection.file)
    if (!sameReferenceSelection(selection, this.referenceImageSelection)) {
      this.invalidateInFlightGeneration()
    }
    this.referenceImageSelection = selection
  }

  private async uploadReferenceImage(selection: ReferenceImageSelection, signal: AbortSignal) {
    const image =
      selection?.type === 'local-image' ? selection.file : resolveReferenceCostume(this.sprite, selection)?.img
    if (image == null) throw new Error('reference image or costume expected')
    const prepared = await prepareReferenceImageForAigc(image, signal)
    signal.throwIfAborted()
    await validateAnimationReferenceImage(prepared)
    signal.throwIfAborted()
    return saveFile(prepared, { signal })
  }

  get generateVideoState(): PhaseState<File> {
    const state = this.taskTracker.state
    if (state.status !== 'initial') return state
    if (this.presetVideo != null) return { status: 'finished', result: this.presetVideo }
    return initialPhaseState
  }

  private async startGenerateVideoTask(
    input?: AnimationGenSubmitInput,
    runCommit: (commit: () => void) => void | Promise<void> = (commit) => commit()
  ) {
    if (this.finishState.status === 'running') {
      throw new Error('cannot regenerate video while extracting frames')
    }
    const nextReference = input != null ? input.referenceImageSelection : this.referenceImageSelection
    if (nextReference?.type === 'local-image') validateReferenceImage(nextReference.file)
    const nextSettings: AnimationSettings = {
      ...this.settings,
      ...(input?.settings ?? {})
    }
    return this.taskTracker.start(
      async (signal) => {
        const referenceFrameUrl = await this.uploadReferenceImage(nextReference, signal)
        signal.throwIfAborted()
        return createTask(TaskType.GenerateAnimationVideo, { settings: { ...nextSettings, referenceFrameUrl } }, signal)
      },
      (taskId, replaceCurrent) =>
        runCommit(() => {
          this.resetFinishState()
          this.resetExtractFramesTask()
          this.presetVideo = null
          if (input != null) {
            this.setSettings(input.settings)
            this.referenceImageSelection = nextReference
          }
          const { name: _, ...versionSettings } = this.settings
          this.versionHistory.push(
            {
              taskId,
              settings: versionSettings,
              referenceImageSelection: this.referenceImageSelection,
              framesConfig: null
            },
            replaceCurrent
          )
        })
    )
  }

  /** Start animation video generation and track completion in the background. */
  async startGenerateVideo(input?: AnimationGenSubmitInput, runCommit?: (commit: () => void) => void | Promise<void>) {
    const { completion } = await this.startGenerateVideoTask(input, runCommit)
    // Errors are already handled by `Phase`; suppress unhandled rejection in background tracking.
    completion.catch(() => {})
  }

  /** Start animation video generation and wait for completion. */
  async generateVideo(input?: AnimationGenSubmitInput) {
    const { completion } = await this.startGenerateVideoTask(input)
    await completion
  }

  /** Current generated video derived from the active task, or a pre-supplied fallback video. */
  get video(): File | null {
    return this.generateVideoState.status === 'finished' ? this.generateVideoState.result : null
  }
  /** Trim range for the currently selected version's video (or the pre-supplied video), or `null` when not trimmed yet. */
  get framesConfig(): FramesConfig | null {
    const current = this.versionHistory.current
    return current != null ? current.framesConfig : this.draftFramesConfig
  }
  setFramesConfig(config: FramesConfig | null) {
    const current = this.versionHistory.current
    if (current != null) {
      this.versionHistory.updateCurrent({ framesConfig: config == null ? null : { ...config } })
      if (this.result != null) this.resetFinishState()
    } else {
      this.draftFramesConfig = config
    }
  }

  get finishState() {
    return this.finishPhase.state
  }
  resetFinishState() {
    this.finishPhase.reset()
  }

  get result() {
    return this.finishPhase.state.result
  }
  private async createAnimationFromFrames(frameUrls: string[], durationInMs: number, id?: string) {
    const frameImgs = frameUrls.map((url) => createFileWithUniversalUrl(url))
    const costumes = await Promise.all(
      frameImgs.map(async (img, i) => {
        const costumeName = `${this.settings.name}_frame_${i + 1}`
        const costume = await Costume.create(costumeName, img)
        await costume.autoFit()
        return costume
      })
    )
    return Animation.create(this.settings.name, costumes, {
      id,
      duration: durationInMs / 1000
    })
  }
  private resetExtractFramesTask() {
    this.extractFramesTask?.tryCancel()
    this.extractFramesTask?.dispose()
    this.extractFramesTask = null
  }
  async finish(id?: string | null, framesConfig: FramesConfig | null = this.framesConfig) {
    const video = this.video
    if (video == null) throw new Error('video not ready yet')
    if (framesConfig == null) throw new Error('frames config not set')
    this.resetExtractFramesTask()
    this.extractFramesTask = new Task(TaskType.ExtractVideoFrames)
    const task = this.extractFramesTask
    this.addDisposable(task)
    const signal = task.getSignal()
    return this.finishPhase.run(async (reporter) => {
      const videoUrl = await saveFile(video, { signal })
      signal.throwIfAborted()
      const duration = framesConfig.duration > 0 ? Math.max(100, Math.floor(framesConfig.duration / 100) * 100) : 0
      await task.start({ videoUrl, ...framesConfig, duration })
      const { frameUrls } = await task.untilCompleted(reporter)
      const animation = await this.createAnimationFromFrames(frameUrls, framesConfig.duration, id ?? undefined)
      if (signal.aborted) {
        animation.dispose()
        signal.throwIfAborted()
      }
      return animation
    })
  }
  restoreExtractFramesTask() {
    const task = this.extractFramesTask
    const framesConfig = this.framesConfig
    if (task?.data == null || isTerminalTaskStatus(task.data.status) || framesConfig == null) return
    const signal = task.getSignal()
    this.finishPhase
      .run(async (reporter) => {
        const { frameUrls } = await task.untilCompleted(reporter)
        const animation = await this.createAnimationFromFrames(frameUrls, framesConfig.duration, this.id)
        if (signal.aborted) {
          animation.dispose()
          signal.throwIfAborted()
        }
        return animation
      })
      // Errors are already handled by `Phase`; suppress unhandled rejection in background recovery.
      .catch(() => {})
  }

  /**
   * Cancel the ongoing generation/extraction if any.
   * Note:
   * - The cancellation requests will not be aborted even if this gen instance is disposed.
   * - No exception will be thrown even if the cancellation requests fail.
   */
  async cancel() {
    // TODO: Simplify generation cancellation (see https://github.com/goplus/builder/issues/3586)
    const videoCancel = this.taskTracker.cancel()
    const extractTask = this.extractFramesTask
    if (this.finishState.status === 'running') this.extractFramesTask = null
    extractTask?.dispose()
    await Promise.all([videoCancel, extractTask?.tryCancel()])
  }

  export(basePath = 'gen/assets', options?: { includeFinishResult?: boolean }): [RawAnimationGenConfig, Files] {
    const files: Files = {}
    const assetsPath = assetsPathFor(basePath, this.name)
    const includeFinishResult = options?.includeFinishResult !== false

    const versionsSerialized =
      this.versions.length > 0
        ? this.versionHistory.export((version, i) => {
            const versionBasePath = `${assetsPath}/versions/${i}`
            return {
              taskId: version.taskId,
              settings: version.settings,
              reference: exportReferenceImageSelection(version.referenceImageSelection, files, versionBasePath),
              framesConfig: version.framesConfig
            }
          })
        : undefined

    const config: RawAnimationGenConfig = {
      id: this.id,
      suggested: this.suggested || undefined,
      boundStates: this.boundStates.length > 0 ? this.boundStates : undefined,
      settings: this.settings,
      reference: exportReferenceImageSelection(this.referenceImageSelection, files, assetsPath),
      framesConfig: this.versionHistory.current == null ? this.draftFramesConfig ?? undefined : undefined,
      versionsSerialized,
      enrichPhaseSerialized: this.enrichPhase.export(),
      extractFramesTaskSerialized: includeFinishResult ? this.extractFramesTask?.export() : undefined,
      finishPhaseSerialized: includeFinishResult
        ? mapPhaseResult(this.finishPhase.export(), (result) => {
            const [animationConfig, costumeConfigs, animationFiles] = result.export(`${assetsPath}/result`, {
              sounds: [],
              includeId: true
            })
            Object.assign(files, animationFiles)
            return { animationConfig, costumeConfigs }
          })
        : undefined
    }

    return [config, files]
  }

  static load(config: RawAnimationGenConfig, files: Files, basePath = 'gen/assets') {
    const {
      id,
      suggested,
      boundStates,
      settings,
      reference,
      referenceCostumeId,
      framesConfig,
      versionsSerialized,
      enrichPhaseSerialized,
      extractFramesTaskSerialized,
      finishPhaseSerialized
    } = config

    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in animation gen config')
    const settingsName = settings.name
    const assetsPath = assetsPathFor(basePath, settingsName)

    const inits: AnimationGenInits = {
      id: genId,
      suggested: Boolean(suggested),
      boundStates: Array.isArray(boundStates) ? boundStates : []
    }
    inits.settings = settings
    inits.referenceImageSelection = loadReferenceImageSelection(reference, referenceCostumeId, files)
    if (framesConfig != null) inits.framesConfig = framesConfig
    if (versionsSerialized != null) {
      inits.versions = GenVersions.load(versionsSerialized, (stored) => ({
        taskId: stored.taskId,
        settings: stored.settings,
        referenceImageSelection: loadReferenceImageSelection(stored.reference, null, files),
        framesConfig: stored.framesConfig ?? null
      }))
    }
    if (enrichPhaseSerialized != null) inits.enrichPhase = Phase.load(enrichPhaseSerialized)
    if (extractFramesTaskSerialized != null) inits.extractFramesTask = Task.load(extractFramesTaskSerialized)
    if (finishPhaseSerialized != null) {
      inits.finishPhase = Phase.load(
        mapPhaseResult(finishPhaseSerialized, ({ animationConfig, costumeConfigs }) => {
          const costumes = costumeConfigs.map((costumeConfig) =>
            Costume.load(costumeConfig, files, { basePath: `${assetsPath}/result`, includeId: true })
          )
          const [animation] = Animation.load(settingsName, animationConfig, costumes, { sounds: [], includeId: true })
          return animation
        })
      )
    }

    const gen = new AnimationGen(inits)
    gen.restoreExtractFramesTask()
    return gen
  }
}
