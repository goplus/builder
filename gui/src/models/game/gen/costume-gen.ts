import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import type { Lang } from '@/utils/i18n'
import { ArtStyle, Perspective } from '@/apis/common'
import { createTask, enrichCostumeSettings, Facing, TaskType, type CostumeSettings } from '@/apis/aigc'
import type { File, Files } from '../../common/file'
import { ensureValidCostumeName, validateCostumeName } from '../common/asset-name'
import { createFileWithUniversalUrl, saveFile } from '../../common/cloud'
import type { GameProject } from '../project'
import { Sprite } from '../sprite'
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
  type PhaseSerialized,
  type PhaseState,
  type StoredGenVersions
} from './common'
import {
  exportReferenceImageSelection,
  loadReferenceImageSelection,
  prepareReferenceImageForAigc,
  resolveInitialReferenceImageSelection,
  resolveReferenceCostume,
  type ReferenceImageSelection,
  type StoredReferenceImageSelection,
  validateReferenceImage
} from './reference-image'

export type CostumeGenVersion = {
  taskId: string
  settings: Omit<CostumeSettings, 'name'>
  referenceImageSelection: ReferenceImageSelection
}

type StoredCostumeGenVersion = {
  taskId: string
  settings: Omit<CostumeSettings, 'name'>
  reference: StoredReferenceImageSelection
}

export type CostumeGenSubmitInput = {
  settings: Partial<Omit<CostumeSettings, 'name' | 'referenceImageUrl'>>
  referenceImageSelection: ReferenceImageSelection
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
  finishPhase?: Phase<Costume>
}

export type RawCostumeGenConfig = Prettify<
  Omit<
    CostumeGenInits,
    'versions' | 'enrichPhase' | 'finishPhase' | 'image' | 'referenceCostumeId' | 'referenceImageSelection'
  > & {
    reference?: StoredReferenceImageSelection
    /** Read only for migration; new saves use reference. */
    referenceCostumeId?: string
    versionsSerialized?: StoredGenVersions<StoredCostumeGenVersion>
    enrichPhaseSerialized?: PhaseSerialized<CostumeSettings>
    finishPhaseSerialized?: PhaseSerialized<RawCostumeConfig>
  }
>

const generateCostumeActionName = { en: 'generate costume image', zh: '生成造型图片' }

const costumeTaskStore = new GenTaskStore(TaskType.GenerateCostume, generateCostumeActionName, ({ imageUrls }) => {
  if (imageUrls.length < 1) throw new Error('no costume image generated')
  return createFileWithUniversalUrl(imageUrls[0])
})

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
  private taskTracker: GenTaskTracker<TaskType.GenerateCostume, File>
  private presetImage: File | null = null
  private finishPhase: Phase<Costume>

  constructor(inits: CostumeGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.suggested = inits.suggested ?? false
    this.versionHistory = inits.versions ?? new GenVersions()
    this.enrichPhase = inits.enrichPhase ?? new Phase({ en: 'enrich costume settings', zh: '丰富造型设置' })
    this.taskTracker = new GenTaskTracker(costumeTaskStore, this.getSignal())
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
    this.presetImage = inits.image ?? null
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

  /** Generation snapshots available for version switching, ordered oldest to newest. */
  get versions(): readonly CostumeGenVersion[] {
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
  // version's settings and reference are read from the version itself, keeping version
  // navigation out of the persisted draft fields.
  private applyVersion() {
    this.taskTracker.resetStart()
    this.enrichPhase.reset()
    this.resetFinishState()
    this.presetImage = null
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
    this.applyVersion()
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
    return resolveReferenceCostume(this.sprite, this.referenceImageSelection)
  }
  setReferenceCostume(costumeId: string | null) {
    this.setReferenceImageSelection(costumeId == null ? null : { type: 'costume', costumeId })
  }

  setReferenceImageSelection(selection: ReferenceImageSelection) {
    if (selection?.type === 'local-image') validateReferenceImage(selection.file)
    this.referenceImageSelection = selection
  }

  /** Current generated image derived from the active task, or a pre-supplied fallback image. */
  get image(): File | null {
    return this.generateState.status === 'finished' ? this.generateState.result : null
  }
  setImage(file: File | null) {
    this.presetImage = file
  }

  private async uploadReferenceImage(selection: ReferenceImageSelection, signal: AbortSignal) {
    let file: File | null = null
    if (selection?.type === 'local-image') {
      file = selection.file
    } else {
      file = resolveReferenceCostume(this.sprite, selection)?.img ?? null
    }
    if (file == null) return null
    const prepared = await prepareReferenceImageForAigc(file, signal)
    signal.throwIfAborted()
    return saveFile(prepared, { signal })
  }

  get generateState(): PhaseState<File> {
    const state = this.taskTracker.state
    if (state.status !== 'initial') return state
    if (this.presetImage != null) return { status: 'finished', result: this.presetImage }
    return initialPhaseState
  }

  private async startGenerateTask(
    input?: CostumeGenSubmitInput,
    runCommit: (commit: () => void) => void | Promise<void> = (commit) => commit()
  ) {
    if (this.finishState.status === 'running') {
      throw new Error('cannot regenerate costume while saving')
    }
    const nextReference = input != null ? input.referenceImageSelection : this.referenceImageSelection
    if (nextReference?.type === 'local-image') validateReferenceImage(nextReference.file)
    const nextSettings: CostumeSettings = {
      ...this.settings,
      ...(input?.settings ?? {})
    }
    return this.taskTracker.start(
      async (signal) => {
        const referenceImageUrl = await this.uploadReferenceImage(nextReference, signal)
        signal.throwIfAborted()
        return createTask(TaskType.GenerateCostume, { settings: { ...nextSettings, referenceImageUrl }, n: 1 }, signal)
      },
      (taskId, replaceCurrent) =>
        runCommit(() => {
          this.resetFinishState()
          this.presetImage = null
          if (input != null) {
            this.setSettings(input.settings)
            this.referenceImageSelection = nextReference
          }
          const { name: _, ...versionSettings } = this.settings
          this.versionHistory.push(
            { taskId, settings: versionSettings, referenceImageSelection: this.referenceImageSelection },
            replaceCurrent
          )
        })
    )
  }

  /** Start costume generation and track completion in the background. */
  async startGenerate(input?: CostumeGenSubmitInput, runCommit?: (commit: () => void) => void | Promise<void>) {
    const { completion } = await this.startGenerateTask(input, runCommit)
    // Errors are already handled by `Phase`; suppress unhandled rejection in background tracking.
    completion.catch(() => {})
  }

  /** Start costume generation and wait for completion. */
  async generate(input?: CostumeGenSubmitInput) {
    const { completion } = await this.startGenerateTask(input)
    await completion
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
  async cancel() {
    await this.taskTracker.cancel()
  }

  export(basePath = 'gen/assets', options?: { includeFinishResult?: boolean }): [RawCostumeGenConfig, Files] {
    const files: Files = {}
    const assetsPath = assetsPathFor(basePath, this.name)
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
            return {
              taskId: version.taskId,
              settings: version.settings,
              reference: exportReferenceImageSelection(version.referenceImageSelection, files, versionBasePath)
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
      finishPhaseSerialized
    }
    return [config, files]
  }

  static load(config: RawCostumeGenConfig, files: Files, basePath = 'gen/assets') {
    const {
      id,
      suggested,
      settings,
      reference,
      versionsSerialized,
      enrichPhaseSerialized,
      finishPhaseSerialized,
      referenceCostumeId
    } = config
    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in costume gen config')
    const assetsPath = assetsPathFor(basePath, settings.name)
    const inits: CostumeGenInits = { id: genId, suggested: Boolean(suggested) }
    inits.settings = settings
    inits.referenceImageSelection = loadReferenceImageSelection(reference, referenceCostumeId, files)
    if (versionsSerialized != null) {
      inits.versions = GenVersions.load(versionsSerialized, (stored) => ({
        taskId: stored.taskId,
        settings: stored.settings,
        referenceImageSelection: loadReferenceImageSelection(stored.reference, null, files)
      }))
    }
    if (enrichPhaseSerialized != null) inits.enrichPhase = Phase.load(enrichPhaseSerialized)
    if (finishPhaseSerialized != null) {
      inits.finishPhase = Phase.load(
        mapPhaseResult(finishPhaseSerialized, (costumeConfig) => {
          return Costume.load(costumeConfig, files, { basePath: `${assetsPath}/result`, includeId: true })
        })
      )
    }
    return new CostumeGen(inits)
  }
}
