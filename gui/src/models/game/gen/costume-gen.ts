import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment, extname } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import type { I18n } from '@/utils/i18n'
import { ArtStyle, Perspective } from '@/apis/common'
import { enrichCostumeSettings, Facing, isTerminalTaskStatus, TaskType, type CostumeSettings } from '@/apis/aigc'
import type { File, Files } from '../../common/file'
import { ensureValidCostumeName, validateCostumeName } from '../common/asset-name'
import { createFileWithUniversalUrl, saveFile } from '../../common/cloud'
import type { GameProject } from '../project'
import { Sprite } from '../sprite'
import { Costume, type RawCostumeConfig } from '../costume'
import {
  getProjectSettings,
  getSpriteSettings,
  mapPhaseResult,
  Phase,
  Task,
  type PhaseSerialized,
  type SpriteResourceOwner,
  type TaskSerialized
} from './common'
import {
  exportReferenceImageSelection,
  loadReferenceImageSelection,
  resolveInitialReferenceImageSelection,
  type ReferenceImageSelection,
  type StoredReferenceImageSelection,
  validateReferenceImage
} from './reference-image'

export type CostumeGenInits = {
  id?: string
  settings?: Partial<Omit<CostumeSettings, 'referenceImageUrl'>>
  referenceCostumeId?: string
  referenceImageSelection?: ReferenceImageSelection
  image?: File
  enrichPhase?: Phase<CostumeSettings>
  generateTask?: Task<TaskType.GenerateCostume>
  generatePhase?: Phase<File>
  finishPhase?: Phase<Costume>
}

export type RawCostumeGenConfig = Prettify<
  Omit<
    CostumeGenInits,
    | 'result'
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
  private i18n: I18n
  parent: Sprite | SpriteResourceOwner
  get sprite(): Sprite {
    if (this.parent instanceof Sprite) return this.parent
    return this.parent.previewSprite
  }
  private project: GameProject
  private enrichPhase: Phase<CostumeSettings>
  private generateTask: Task<TaskType.GenerateCostume> | null
  private generatePhase: Phase<File>
  private finishPhase: Phase<Costume>

  constructor(i18n: I18n, parent: Sprite | SpriteResourceOwner, project: GameProject, inits: CostumeGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.i18n = i18n
    this.parent = parent
    this.project = project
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

  get enrichState() {
    return this.enrichPhase.state
  }
  async enrich() {
    const enriched = await this.enrichPhase.track(
      enrichCostumeSettings(
        this.settings.description,
        this.settings,
        getSpriteSettings(this.sprite),
        getProjectSettings(this.project),
        this.i18n.lang.value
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
    return this.sprite.costumes.find((costume) => costume.id === selection.costumeId) ?? null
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

  get generateState() {
    return this.generatePhase.state
  }
  async generate() {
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
    const image = await this.generatePhase.run(async (reporter) => {
      let referenceImageUrl: string | null = null
      if (this.referenceImageSelection?.type === 'local-image') {
        referenceImageUrl = await saveFile(this.referenceImageSelection.file, { signal })
      } else if (this.referenceCostume != null) {
        referenceImageUrl = await saveFile(this.referenceCostume.img, { signal })
      }
      signal.throwIfAborted()
      await task.start({ settings: { ...this.settings, referenceImageUrl }, n: 1 })
      const { imageUrls } = await task.untilCompleted(reporter)
      if (imageUrls.length < 1) throw new Error('no costume image generated')
      return createFileWithUniversalUrl(imageUrls[0])
    })
    this.setImage(image)
  }
  restoreGenerateTask() {
    const task = this.generateTask
    if (task?.data == null || isTerminalTaskStatus(task.data?.status)) return
    this.generatePhase
      .run(async (reporter) => {
        const { imageUrls } = await task.untilCompleted(reporter)
        if (imageUrls.length < 1) throw new Error('no costume image generated')
        const image = createFileWithUniversalUrl(imageUrls[0])
        this.setImage(image)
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

  applySnapshot(snapshot: {
    settings: Omit<CostumeSettings, 'name'>
    referenceImageSelection: ReferenceImageSelection
    image: File | null
  }) {
    this.enrichPhase.reset()
    this.resetFinishState()
    this.generateTask?.tryCancel()
    this.generateTask?.dispose()
    this.generateTask = null
    this.setSettings(snapshot.settings)
    this.referenceImageSelection = snapshot.referenceImageSelection
    this.setImage(snapshot.image)
    if (snapshot.image == null) this.generatePhase.reset()
    else this.generatePhase.setResult(snapshot.image)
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
    const config: RawCostumeGenConfig = {
      id: this.id,
      settings: this.settings,
      reference: exportReferenceImageSelection(this.referenceImageSelection, files, assetsPath),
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

  static load(
    i18n: I18n,
    parent: Sprite | SpriteResourceOwner,
    project: GameProject,
    config: RawCostumeGenConfig,
    files: Files,
    basePath = 'gen/assets'
  ) {
    const {
      id,
      settings,
      imagePath,
      reference,
      enrichPhaseSerialized,
      generateTaskSerialized,
      generatePhaseSerialized,
      finishPhaseSerialized,
      referenceCostumeId
    } = config
    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in costume gen config')
    const assetsPath = assetsPathFor(basePath, settings.name)
    const inits: CostumeGenInits = { id: genId }
    if (settings != null) inits.settings = settings
    inits.referenceImageSelection = loadReferenceImageSelection(reference, referenceCostumeId, files)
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
    const gen = new CostumeGen(i18n, parent, project, inits)
    gen.restoreGenerateTask()
    return gen
  }
}
