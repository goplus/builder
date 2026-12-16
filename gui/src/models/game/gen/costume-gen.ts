import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment, extname } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import type { Lang } from '@/utils/i18n'
import { ArtStyle, Perspective } from '@/apis/common'
import { enrichCostumeSettings, Facing, isTerminalTaskStatus, TaskType, type CostumeSettings } from '@/apis/aigc'
import type { File, Files } from '../../common/file'
import { ensureValidCostumeName, validateCostumeName } from '../common/asset-name'
import { createFileWithUniversalUrl, saveFile } from '../../common/cloud'
import type { GameProject } from '../project'
import { Sprite } from '../sprite'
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
  validateReferenceImage
} from './reference-image'

export type CostumeGenVersion = {
  settings: Omit<CostumeSettings, 'name'>
  referenceImageSelection: ReferenceImageSelection
  image: File
}

type StoredCostumeGenVersion = {
  settings: Omit<CostumeSettings, 'name'>
  reference: StoredReferenceImageSelection
  imagePath: string
}

export type CostumeGenInits = {
  id?: string
  suggested?: boolean
  settings?: Partial<Omit<CostumeSettings, 'referenceImageUrl'>>
  referenceCostumeId?: string
  referenceImageSelection?: ReferenceImageSelection
  image?: File
  versions?: GenVersions<CostumeGenVersion>
  enrichPhase?: Phase<CostumeSettings>
  generateTask?: Task<TaskType.GenerateCostume>
  generatePhase?: Phase<File>
  finishPhase?: Phase<Costume>
}

export type RawCostumeGenConfig = Prettify<
  Omit<
    CostumeGenInits,
    | 'versions'
    | 'enrichPhase'
    | 'generateTask'
    | 'generatePhase'
    | 'finishPhase'
    | 'image'
    | 'referenceCostumeId'
    | 'referenceImageSelection'
  > & {
    imagePath?: string
    reference?: StoredReferenceImageSelection
    /** Read only for migration; new saves use reference. */
    referenceCostumeId?: string
    versionsSerialized?: StoredGenVersions<StoredCostumeGenVersion>
    enrichPhaseSerialized?: PhaseSerialized<CostumeSettings>
    generateTaskSerialized?: TaskSerialized<TaskType.GenerateCostume>
    generatePhaseSerialized?: PhaseSerialized<string>
    finishPhaseSerialized?: PhaseSerialized<RawCostumeConfig>
  }
>

function assetsPathFor(basePath: string, name: string) {
  return `${basePath}/costumes/${encodePathSegment(name)}`
}

/** `CostumeGen` tracks the generation process of a costume. */
export class CostumeGen extends Disposable {
  id: string
  /** Whether this generation was auto-suggested after sprite creation. */
  suggested: boolean
  parent: Sprite | SpriteGen | null = null
  setParent(parent: Sprite | SpriteGen | null) {
    this.parent = parent
  }
  get sprite(): Sprite | null {
    if (this.parent == null) return null
    return this.parent instanceof Sprite ? this.parent : this.parent.previewSprite
  }

  private versionHistory: GenVersions<CostumeGenVersion>
  private enrichPhase: Phase<CostumeSettings>
  private generateTask: Task<TaskType.GenerateCostume> | null
  private generatePhase: Phase<File>
  private finishPhase: Phase<Costume>

  constructor(inits: CostumeGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.suggested = inits.suggested ?? false
    this.versionHistory = inits.versions ?? new GenVersions()
    this.enrichPhase = inits.enrichPhase ?? new Phase({ en: 'enrich costume settings', zh: '丰富造型设置' })
    this.generateTask = inits.generateTask ?? null
    if (this.generateTask != null) this.addDisposable(this.generateTask)
    this.generatePhase = inits.generatePhase ?? new Phase({ en: 'generate costume image', zh: '生成造型图片' })
    this.finishPhase = inits.finishPhase ?? new Phase({ en: 'save costume', zh: '保存造型' })
    this.settings = {
      name: '',
      description: '',
      facing: Facing.Unspecified,
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified,
      referenceImageUrl: null,
      ...inits.settings
    }
    this.referenceImageSelection = resolveInitialReferenceImageSelection(
      inits.referenceImageSelection,
      inits.referenceCostumeId
    )
    this.image = inits.image ?? null
    this.addDisposer(() => this.setParent(null))
    return reactive(this) as this
  }

  get name() {
    return this.settings.name
  }
  setName(name: string) {
    if (name === this.name) return
    const err = validateCostumeName(name, this.parent)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.settings.name = name
    this.result?.setName(name)
  }

  /** Whether any enrichment, generation, or finishing work is currently running. */
  get busy() {
    return (
      this.generateState.status === 'running' ||
      this.enrichState.status === 'running' ||
      this.finishState.status === 'running'
    )
  }

  /** Whether this generation currently has a previewable image. */
  get hasMedia() {
    return this.image != null
  }

  /** Completed generation snapshots available for version switching, ordered oldest to newest. */
  get versions(): readonly CostumeGenVersion[] {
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

  private recordVersion(image: File) {
    if (this.versionHistory.current?.image === image) return
    const { name: _, ...settings } = this.settings
    this.versionHistory.push({
      settings,
      referenceImageSelection: this.referenceImageSelection,
      image
    })
  }

  private applyVersion(version: CostumeGenVersion, withMedia: boolean) {
    this.enrichPhase.reset()
    this.resetFinishState()
    this.generateTask?.tryCancel()
    this.generateTask?.dispose()
    this.generateTask = null
    this.setSettings(version.settings)
    this.referenceImageSelection = version.referenceImageSelection
    this.setImage(withMedia ? version.image : null)
    if (withMedia) this.generatePhase.setResult(version.image)
    else this.generatePhase.reset()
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
      enrichCostumeSettings(
        this.settings.description,
        this.settings,
        getSpriteSettings(sprite),
        getProjectSettings(project),
        lang
      )
    )
    this.setSettings(enriched)
  }

  settings: CostumeSettings
  /**
   * Update multiple settings at once.
   * NOTE: the name in updates may be altered to avoid conflict
   */
  setSettings(updates: Partial<CostumeSettings>) {
    if (updates.name != null && updates.name !== this.settings.name) {
      const newName = ensureValidCostumeName(updates.name, this.parent)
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
    this.referenceImageSelection = selection
  }

  image: File | null = null
  setImage(file: File | null) {
    this.image = file
  }

  private async uploadReferenceImage(signal: AbortSignal) {
    let file: File | null = null
    if (this.referenceImageSelection?.type === 'local-image') {
      file = this.referenceImageSelection.file
    } else if (this.referenceCostume != null) {
      file = this.referenceCostume.img
    }
    if (file == null) return null
    const prepared = await prepareReferenceImageForAigc(file, signal)
    signal.throwIfAborted()
    return saveFile(prepared, { signal })
  }

  get generateState() {
    return this.generatePhase.state
  }
  async generate(options?: {
    /** Wraps starting the backend task (e.g. inside `History.doAction`) without holding it while waiting for completion. */
    onStart?: (fn: () => Promise<void>) => Promise<void>
  }) {
    const runStart = options?.onStart ?? ((fn) => fn())
    let completionPromise!: Promise<File>
    await runStart(async () => {
      if (this.finishState.status === 'running') {
        throw new Error('cannot regenerate costume while saving')
      }
      this.resetFinishState()
      this.setImage(null)
      this.generateTask?.tryCancel()
      this.generateTask?.dispose()
      this.generateTask = new Task(TaskType.GenerateCostume)
      const task = this.generateTask
      this.addDisposable(task)
      const signal = task.getSignal()
      let resolveStarted!: () => void
      let rejectStarted!: (err: unknown) => void
      const started = new Promise<void>((resolve, reject) => {
        resolveStarted = resolve
        rejectStarted = reject
      })
      completionPromise = this.generatePhase.run(async (reporter) => {
        try {
          const referenceImageUrl = await this.uploadReferenceImage(signal)
          signal.throwIfAborted()
          await task.start({ settings: { ...this.settings, referenceImageUrl }, n: 1 })
          resolveStarted()
        } catch (err) {
          rejectStarted(err)
          throw err
        }
        const { imageUrls } = await task.untilCompleted(reporter)
        if (imageUrls.length < 1) throw new Error('no costume image generated')
        return createFileWithUniversalUrl(imageUrls[0])
      })
      completionPromise.catch(() => {})
      await started
    })
    const image = await completionPromise
    if (this.isDisposed) return
    this.setImage(image)
    this.recordVersion(image)
  }
  restoreGenerateTask() {
    const task = this.generateTask
    if (task?.data == null || isTerminalTaskStatus(task.data?.status)) return
    this.generatePhase
      .run(async (reporter) => {
        const { imageUrls } = await task.untilCompleted(reporter)
        if (imageUrls.length < 1) throw new Error('no costume image generated')
        const image = createFileWithUniversalUrl(imageUrls[0])
        if (!this.isDisposed) {
          this.setImage(image)
          this.recordVersion(image)
        }
        return image
      })
      // Errors are already handled by `Phase`; suppress unhandled rejection in background recovery.
      .catch(() => {})
  }

  get finishState() {
    return this.finishPhase.state
  }
  get result() {
    return this.finishPhase.state.result
  }
  resetFinishState() {
    this.finishPhase.reset()
  }

  async finish(id?: string) {
    const image = this.image
    if (image == null) throw new Error('Costume not generated yet')
    return this.finishPhase.run(async () => {
      const costume = await Costume.create(this.settings.name, image, id == null ? undefined : { id })
      await costume.autoFit()
      return costume
    })
  }

  /**
   * Cancel the ongoing generation if any.
   * Note:
   * - The cancellation requests will not be aborted even if this gen instance is disposed.
   * - No exception will be thrown even if the cancellation requests fail.
   */
  cancel() {
    const task = this.generateTask
    if (this.generateState.status === 'running') this.generateTask = null
    task?.dispose()
    return task?.tryCancel()
  }

  export(basePath = 'gen/assets', options?: { includeFinishResult?: boolean }): [RawCostumeGenConfig, Files] {
    const files: Files = {}
    const assetsPath = assetsPathFor(basePath, this.name)
    const image = this.image
    const imagePath = image != null ? `${assetsPath}/image${extname(image.name)}` : null
    if (image != null && imagePath != null) {
      files[imagePath] = image
    }
    const finishPhaseSerialized =
      options?.includeFinishResult === false
        ? undefined
        : mapPhaseResult(this.finishPhase.export(), (result) => {
            const [resultConfig, resultFiles] = result.export({ basePath: `${assetsPath}/result` })
            Object.assign(files, resultFiles)
            return resultConfig
          })
    const versionsSerialized =
      this.versions.length > 0
        ? this.versionHistory.export((version, i) => {
            const versionBasePath = `${assetsPath}/versions/${i}`
            const reference = exportReferenceImageSelection(version.referenceImageSelection, files, versionBasePath)
            const versionImagePath = `${versionBasePath}/image${extname(version.image.name)}`
            files[versionImagePath] = version.image
            return {
              settings: version.settings,
              reference,
              imagePath: versionImagePath
            }
          })
        : undefined
    const config: RawCostumeGenConfig = {
      id: this.id,
      suggested: this.suggested || undefined,
      settings: this.settings,
      reference: exportReferenceImageSelection(this.referenceImageSelection, files, assetsPath),
      versionsSerialized,
      enrichPhaseSerialized: this.enrichPhase.export(),
      generateTaskSerialized: this.generateTask?.export(),
      generatePhaseSerialized: mapPhaseResult(this.generatePhase.export(), (result) => {
        const filePath = `${assetsPath}/generated${extname(result.name)}`
        files[filePath] = result
        return filePath
      }),
      finishPhaseSerialized
    }
    if (imagePath != null) config.imagePath = imagePath
    return [config, files]
  }

  static load(config: RawCostumeGenConfig, files: Files, basePath = 'gen/assets') {
    const {
      id,
      suggested,
      settings,
      imagePath,
      reference,
      versionsSerialized,
      enrichPhaseSerialized,
      generateTaskSerialized,
      generatePhaseSerialized,
      finishPhaseSerialized,
      referenceCostumeId
    } = config
    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in costume gen config')
    const assetsPath = assetsPathFor(basePath, settings.name)
    const inits: CostumeGenInits = { id: genId, suggested: Boolean(suggested) }
    if (settings != null) inits.settings = settings
    inits.referenceImageSelection = loadReferenceImageSelection(reference, referenceCostumeId, files)
    if (versionsSerialized != null) {
      inits.versions = GenVersions.load(versionsSerialized, (stored) => {
        const image = files[stored.imagePath]
        if (image == null) throw new Error(`version image ${stored.imagePath} not found for costume gen ${genId}`)
        return {
          settings: stored.settings,
          referenceImageSelection: loadReferenceImageSelection(stored.reference, null, files),
          image
        }
      })
    }
    if (enrichPhaseSerialized != null) inits.enrichPhase = Phase.load(enrichPhaseSerialized)
    if (generateTaskSerialized != null) inits.generateTask = Task.load(generateTaskSerialized)
    if (generatePhaseSerialized != null) {
      inits.generatePhase = Phase.load(
        mapPhaseResult(generatePhaseSerialized, (filePath) => {
          const file = files[filePath]
          if (file == null) throw new Error(`file ${filePath} not found for costume gen ${genId}`)
          return file
        })
      )
    }
    if (imagePath != null) {
      const image = files[imagePath]
      if (image == null) throw new Error(`file ${imagePath} not found for costume gen ${genId}`)
      inits.image = image
    }
    if (finishPhaseSerialized != null) {
      inits.finishPhase = Phase.load(
        mapPhaseResult(finishPhaseSerialized, (costumeConfig) => {
          return Costume.load(costumeConfig, files, { basePath: `${assetsPath}/result`, includeId: true })
        })
      )
    }
    const gen = new CostumeGen(inits)
    gen.restoreGenerateTask()
    return gen
  }
}
