import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment, extname } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import type { Lang } from '@/utils/i18n'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import {
  type AnimationSettings,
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
  GenVersions,
  getProjectSettings,
  getSpriteSettings,
  mapPhaseResult,
  Phase,
  Task,
  type PhaseSerialized,
  type StoredGenVersions,
  type TaskSerialized
} from './common'
import {
  exportReferenceImageSelection,
  loadReferenceImageSelection,
  prepareReferenceImageForAigc,
  resolveInitialReferenceImageSelection,
  type ReferenceImageSelection,
  type StoredReferenceImageSelection,
  validateAnimationReferenceImage,
  validateReferenceImage
} from './reference-image'

export type FramesConfig = Omit<TaskParamsExtractVideoFrames, 'videoUrl'>

export type AnimationGenVersion = {
  settings: Omit<AnimationSettings, 'name'>
  referenceImageSelection: ReferenceImageSelection
  video: File
  framesConfig: FramesConfig | null
}

type StoredAnimationGenVersion = {
  settings: Omit<AnimationSettings, 'name'>
  reference: StoredReferenceImageSelection
  videoPath: string
  framesConfig: FramesConfig | null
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
  generateVideoTask?: Task<TaskType.GenerateAnimationVideo>
  generateVideoPhase?: Phase<File>
  extractFramesTask?: Task<TaskType.ExtractVideoFrames>
  finishPhase?: Phase<Animation>
}

export type RawAnimationGenConfig = Prettify<
  Omit<
    AnimationGenInits,
    | 'versions'
    | 'enrichPhase'
    | 'generateVideoTask'
    | 'generateVideoPhase'
    | 'extractFramesTask'
    | 'finishPhase'
    | 'video'
    | 'referenceCostumeId'
    | 'referenceImageSelection'
  > & {
    videoPath?: string
    reference?: StoredReferenceImageSelection
    /** Read only for migration; new saves use reference. */
    referenceCostumeId?: string
    versionsSerialized?: StoredGenVersions<StoredAnimationGenVersion>
    enrichPhaseSerialized?: PhaseSerialized<AnimationSettings>
    generateVideoTaskSerialized?: TaskSerialized<TaskType.GenerateAnimationVideo>
    generateVideoPhaseSerialized?: PhaseSerialized<string>
    extractFramesTaskSerialized?: TaskSerialized<TaskType.ExtractVideoFrames>
    finishPhaseSerialized?: PhaseSerialized<{
      animationConfig: RawAnimationConfig
      costumeConfigs: RawCostumeConfig[]
    }>
  }
>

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
  private generateVideoTask: Task<TaskType.GenerateAnimationVideo> | null
  private generateVideoPhase: Phase<File>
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
    this.generateVideoTask = inits.generateVideoTask ?? null
    if (this.generateVideoTask != null) this.addDisposable(this.generateVideoTask)
    this.generateVideoPhase =
      inits.generateVideoPhase ?? new Phase({ en: 'generate animation video', zh: '生成动画视频' })
    this.video = inits.video ?? null
    this.framesConfig = inits.framesConfig ?? null
    this.extractFramesTask = inits.extractFramesTask ?? null
    if (this.extractFramesTask != null) this.addDisposable(this.extractFramesTask)
    this.finishPhase =
      inits.finishPhase ?? new Phase({ en: 'extract frames and save animation', zh: '提取帧并保存动画' })
    this.addDisposer(() => this.setParent(null))
    return reactive(this) as this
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

  /** Completed generation snapshots available for version switching, ordered oldest to newest. */
  get versions(): readonly AnimationGenVersion[] {
    return this.versionHistory.items
  }

  /** Index of the currently selected version in `versions`, or `-1` when there are no versions. */
  get versionIndex() {
    return this.versionHistory.index
  }

  /** Reference costume recorded on the currently selected version, used for pivot alignment when finishing. */
  get versionReferenceCostume() {
    const selection = this.versionHistory.current?.referenceImageSelection
    if (selection?.type !== 'costume') return null
    return this.sprite?.costumes.find((c) => c.id === selection.costumeId) ?? null
  }

  private recordVersion(video: File) {
    if (this.versionHistory.current?.video === video) return
    const { name: _, ...settings } = this.settings
    this.versionHistory.push({
      settings,
      referenceImageSelection: this.referenceImageSelection,
      video,
      framesConfig: this.framesConfig == null ? null : { ...this.framesConfig }
    })
  }

  private applyVersion(version: AnimationGenVersion, withMedia: boolean) {
    this.enrichPhase.reset()
    this.resetFinishState()
    this.resetExtractFramesTask()
    this.resetGenerateVideoTasks()
    this.setSettings(version.settings)
    this.referenceImageSelection = version.referenceImageSelection
    this.setVideo(withMedia ? version.video : null)
    this.framesConfig = withMedia ? (version.framesConfig == null ? null : { ...version.framesConfig }) : null
    if (withMedia) this.generateVideoPhase.setResult(version.video)
    else this.generateVideoPhase.reset()
  }

  /** Moves to the previous version, or restores the current version after a failed regeneration. */
  previousVersion() {
    if (this.busy) return
    const version = this.versionHistory.previous(this.hasMedia)
    if (version != null) this.applyVersion(version, true)
  }

  /** Moves to the next generated version when available. */
  nextVersion() {
    if (this.busy) return
    const version = this.versionHistory.next()
    if (version != null) this.applyVersion(version, true)
  }

  /** Selects an existing version by index. */
  selectVersion(index: number) {
    if (this.busy) return
    const version = this.versionHistory.select(index)
    if (version != null) this.applyVersion(version, true)
  }

  /** Discards all generated versions and resets to the initial input of the first version. */
  discard() {
    if (this.busy) return
    const initial = this.versionHistory.discard()
    if (initial != null) this.applyVersion(initial, false)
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
    const selection = this.referenceImageSelection
    if (selection?.type !== 'costume') return null
    return this.sprite?.costumes.find((costume) => costume.id === selection.costumeId) ?? null
  }
  setReferenceCostume(costumeId: string | null) {
    this.setReferenceImageSelection(costumeId == null ? null : { type: 'costume', costumeId })
  }

  setReferenceImageSelection(selection: ReferenceImageSelection) {
    if (selection?.type === 'local-image') validateReferenceImage(selection.file)
    if (!sameReferenceSelection(selection, this.referenceImageSelection)) this.resetGenerateVideoTasks()
    this.referenceImageSelection = selection
  }

  private async uploadReferenceImage(signal: AbortSignal) {
    const image =
      this.referenceImageSelection?.type === 'local-image'
        ? this.referenceImageSelection.file
        : this.referenceCostume?.img
    if (image == null) throw new Error('reference image or costume expected')
    await validateAnimationReferenceImage(image)
    signal.throwIfAborted()
    const prepared = await prepareReferenceImageForAigc(image, signal)
    signal.throwIfAborted()
    return saveFile(prepared, { signal })
  }

  get generateVideoState() {
    return this.generateVideoPhase.state
  }
  async generateVideo(options?: {
    /** Wraps starting the backend task (e.g. inside `History.doAction`) without holding it while waiting for completion. */
    onStart?: (fn: () => Promise<void>) => Promise<void>
  }) {
    const runStart = options?.onStart ?? ((fn) => fn())
    let completionPromise!: Promise<File>
    await runStart(async () => {
      if (this.finishState.status === 'running') {
        throw new Error('cannot regenerate video while extracting frames')
      }
      this.resetFinishState()
      this.resetExtractFramesTask()
      this.setVideo(null)
      this.framesConfig = null
      this.resetGenerateVideoTasks()
      this.generateVideoTask = new Task(TaskType.GenerateAnimationVideo)
      const task = this.generateVideoTask
      this.addDisposable(task)
      const signal = task.getSignal()
      let resolveStarted!: () => void
      let rejectStarted!: (err: unknown) => void
      const started = new Promise<void>((resolve, reject) => {
        resolveStarted = resolve
        rejectStarted = reject
      })
      completionPromise = this.generateVideoPhase.run(async (reporter) => {
        try {
          const referenceFrameUrl = await this.uploadReferenceImage(signal)
          signal.throwIfAborted()
          await task.start({ settings: { ...this.settings, referenceFrameUrl } })
          resolveStarted()
        } catch (err) {
          rejectStarted(err)
          throw err
        }
        const { videoUrl } = await task.untilCompleted(reporter)
        return createFileWithUniversalUrl(videoUrl)
      })
      completionPromise.catch(() => {})
      await started
    })
    const video = await completionPromise
    if (this.isDisposed) return
    this.setVideo(video)
    this.recordVersion(video)
  }
  private resetGenerateVideoTasks() {
    this.generateVideoTask?.tryCancel()
    this.generateVideoTask?.dispose()
    this.generateVideoTask = null
  }
  restoreGenerateVideoTask() {
    const task = this.generateVideoTask
    if (task?.data == null || isTerminalTaskStatus(task.data.status)) return
    this.generateVideoPhase
      .run(async (reporter) => {
        const { videoUrl } = await task.untilCompleted(reporter)
        const video = createFileWithUniversalUrl(videoUrl)
        if (!this.isDisposed) {
          this.setVideo(video)
          this.recordVersion(video)
        }
        return video
      })
      // Errors are already handled by `Phase`; suppress unhandled rejection in background recovery.
      .catch(() => {})
  }

  video: File | null
  setVideo(video: File | null) {
    this.video = video
  }

  framesConfig: FramesConfig | null
  setFramesConfig(config: FramesConfig | null) {
    this.framesConfig = config
    if (this.video != null && this.versionHistory.current != null) {
      this.versionHistory.current.framesConfig = config == null ? null : { ...config }
      if (this.result != null) this.resetFinishState()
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
  async finish(id?: string) {
    const { video, framesConfig } = this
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
      await task.start({ videoUrl, ...framesConfig })
      const { frameUrls } = await task.untilCompleted(reporter)
      const animation = await this.createAnimationFromFrames(frameUrls, framesConfig.duration, id)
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
  cancel() {
    // TODO: Simplify generation cancellation (see https://github.com/goplus/builder/issues/3586)
    const task = this.generateVideoTask
    if (this.generateVideoState.status === 'running') this.generateVideoTask = null
    task?.dispose()
    const extractTask = this.extractFramesTask
    if (this.finishState.status === 'running') this.extractFramesTask = null
    extractTask?.dispose()
    return Promise.all([task?.tryCancel(), extractTask?.tryCancel()])
  }

  export(basePath = 'gen/assets', options?: { includeFinishResult?: boolean }): [RawAnimationGenConfig, Files] {
    const files: Files = {}
    const assetsPath = assetsPathFor(basePath, this.name)
    const includeFinishResult = options?.includeFinishResult !== false

    const versionsSerialized =
      this.versions.length > 0
        ? this.versionHistory.export((version, i) => {
            const versionBasePath = `${assetsPath}/versions/${i}`
            const reference = exportReferenceImageSelection(version.referenceImageSelection, files, versionBasePath)
            const versionVideoPath = `${versionBasePath}/video${extname(version.video.name)}`
            files[versionVideoPath] = version.video
            return {
              settings: version.settings,
              reference,
              videoPath: versionVideoPath,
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
      framesConfig: this.framesConfig ?? undefined,
      versionsSerialized,
      enrichPhaseSerialized: this.enrichPhase.export(),
      generateVideoTaskSerialized: this.generateVideoTask?.export(),
      generateVideoPhaseSerialized: mapPhaseResult(this.generateVideoPhase.export(), (result) => {
        const filePath = `${assetsPath}/generated_video${extname(result.name)}`
        files[filePath] = result
        return filePath
      }),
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

    if (this.video != null) {
      const videoPath = `${assetsPath}/video${extname(this.video.name)}`
      files[videoPath] = this.video
      config.videoPath = videoPath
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
      videoPath,
      versionsSerialized,
      enrichPhaseSerialized,
      generateVideoTaskSerialized,
      generateVideoPhaseSerialized,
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
      inits.versions = GenVersions.load(versionsSerialized, (stored) => {
        const video = files[stored.videoPath]
        if (video == null) throw new Error(`version video ${stored.videoPath} not found for animation gen ${genId}`)
        return {
          settings: stored.settings,
          referenceImageSelection: loadReferenceImageSelection(stored.reference, null, files),
          video,
          framesConfig: stored.framesConfig ?? null
        }
      })
    }
    if (enrichPhaseSerialized != null) inits.enrichPhase = Phase.load(enrichPhaseSerialized)
    if (generateVideoTaskSerialized != null) inits.generateVideoTask = Task.load(generateVideoTaskSerialized)
    if (generateVideoPhaseSerialized != null) {
      inits.generateVideoPhase = Phase.load(
        mapPhaseResult(generateVideoPhaseSerialized, (filePath) => {
          const file = files[filePath]
          if (file == null) throw new Error(`file ${filePath} not found for animation gen ${genId}`)
          return file
        })
      )
    }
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
    if (videoPath != null) {
      const videoFile = files[videoPath]
      if (videoFile == null) throw new Error(`file ${videoPath} not found for animation gen ${genId}`)
      inits.video = videoFile
    }

    const gen = new AnimationGen(inits)
    gen.restoreGenerateVideoTask()
    gen.restoreExtractFramesTask()
    return gen
  }
}
