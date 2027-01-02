import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment, filename, resolve } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import { ArtStyle, Perspective } from '@/apis/common'
import { Facing, type CostumeSettings } from '@/apis/aigc'
import type { Files } from '../../common/file'
import { ensureValidCostumeName, validateCostumeName } from '../common/asset-name'
import { Sprite } from '../sprite'
import { Costume, type RawCostumeConfig } from '../costume'
import type { SpriteGen } from './sprite-gen'
import { GenVersions, type StoredGenVersions } from './versions'
import {
  exportReferenceImageSelection,
  loadReferenceImageSelection,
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
  versions?: GenVersions<CostumeGenVersion>
  result?: Costume | null
}

export type RawCostumeGenConfig = Prettify<
  Omit<CostumeGenInits, 'versions' | 'result' | 'referenceCostumeId' | 'referenceImageSelection'> & {
    reference?: StoredReferenceImageSelection
    /** Read only for migration; new saves use reference. */
    referenceCostumeId?: string
    versionsSerialized?: StoredGenVersions<StoredCostumeGenVersion>
    result?: RawCostumeConfig
    /** Read only for migration from older saves. */
    finishPhaseSerialized?: { state?: { status?: string; result?: RawCostumeConfig | null } }
  }
>

function assetsPathFor(basePath: string, name: string) {
  return `${basePath}/costumes/${encodePathSegment(name)}`
}

/** `CostumeGen` holds persisted data for a costume generation. */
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

  constructor(inits: CostumeGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.suggested = inits.suggested ?? false
    this.versionHistory = inits.versions ?? new GenVersions()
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
    this.result = inits.result ?? null
    const reactiveThis = reactive(this) as this
    this.addDisposer(() => {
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

  pushVersion(version: CostumeGenVersion, replaceCurrent = false) {
    this.result = null
    this.versionHistory.push(version, replaceCurrent)
  }

  previousVersion(): CostumeGenVersion | null {
    const version = this.versionHistory.previous()
    if (version != null) this.result = null
    return version
  }

  nextVersion(): CostumeGenVersion | null {
    const version = this.versionHistory.next()
    if (version != null) this.result = null
    return version
  }

  /** Discards all generated versions and restores the initial input of the first version. */
  discard(): CostumeGenVersion | null {
    const initial = this.versionHistory.discard()
    if (initial == null) return null
    this.setSettings(initial.settings)
    this.referenceImageSelection = initial.referenceImageSelection
    this.result = null
    return initial
  }

  /** Finished costume produced by `GenState.finish()`, cleared on version changes or discard. */
  result: Costume | null
  setResult(result: Costume | null) {
    this.result = result
  }

  export(basePath = 'gen/assets', options?: { includeFinishResult?: boolean }): [RawCostumeGenConfig, Files] {
    const files: Files = {}
    const assetsPath = assetsPathFor(basePath, this.name)
    let resultConfig: RawCostumeConfig | undefined
    if (options?.includeFinishResult !== false && this.result != null) {
      const { path } = this.result.image
      const localPath = path.startsWith('../') ? filename(path) : path
      files[resolve(assetsPath, 'result', localPath)] = this.result.img
      resultConfig = { ...this.result.buildConfig(), path: localPath }
    }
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
      result: resultConfig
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
      result,
      finishPhaseSerialized,
      referenceCostumeId
    } = config
    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in costume gen config')
    const assetsPath = assetsPathFor(basePath, settings.name)
    const inits: CostumeGenInits = {
      id: genId,
      suggested: Boolean(suggested),
      settings,
      referenceImageSelection: loadReferenceImageSelection(reference, referenceCostumeId, files)
    }
    if (versionsSerialized != null) {
      inits.versions = GenVersions.load(versionsSerialized, (stored) => ({
        taskId: stored.taskId,
        settings: stored.settings,
        referenceImageSelection: loadReferenceImageSelection(stored.reference, null, files)
      }))
    }
    const resultConfig =
      result ?? (finishPhaseSerialized?.state?.status === 'finished' ? finishPhaseSerialized.state.result : null)
    if (resultConfig != null) {
      inits.result = Costume.load(resultConfig, files, { basePath: `${assetsPath}/result`, includeId: true })
    }
    return new CostumeGen(inits)
  }
}
