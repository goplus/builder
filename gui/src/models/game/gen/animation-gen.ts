import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment, filename } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import type { AnimationSettings, TaskParamsExtractVideoFrames } from '@/apis/aigc'
import type { Files } from '../../common/file'
import { FS, FSScope, mediaFile } from '../../common/fs'
import { ensureValidAnimationName, validateAnimationName } from '../common/asset-name'
import { Sprite, type State } from '../sprite'
import { Animation, type RawAnimationConfig } from '../animation'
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

export type FramesConfig = Omit<TaskParamsExtractVideoFrames, 'videoUrl'>

/** Length in ms that the extracted frames cover: the backend extracts frames in whole steps of 100 ms. */
export function getFramesDuration({ duration }: FramesConfig) {
  return duration > 0 ? Math.max(100, Math.floor(duration / 100) * 100) : 0
}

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

type StoredAnimationResult = {
  animationConfig: RawAnimationConfig
  costumeConfigs: RawCostumeConfig[]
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
  versions?: GenVersions<AnimationGenVersion>
  result?: Animation | null
}

export type RawAnimationGenConfig = Prettify<
  Omit<AnimationGenInits, 'versions' | 'result' | 'referenceCostumeId' | 'referenceImageSelection'> & {
    reference?: StoredReferenceImageSelection
    /** Read only for migration; new saves use reference. */
    referenceCostumeId?: string
    versionsSerialized?: StoredGenVersions<StoredAnimationGenVersion>
    result?: StoredAnimationResult
    /** Read only for migration from older saves. */
    finishPhaseSerialized?: { state?: { status?: string; result?: StoredAnimationResult | null } }
  }
>

function assetsPathFor(basePath: string, name: string) {
  return `${basePath}/animations/${encodePathSegment(name)}`
}

/** `AnimationGen` holds persisted data for an animation generation. */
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
    const err = validateAnimationName(name, this.parent)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.settings.name = name
    this.result?.setName(name)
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
  setReferenceImageSelection(selection: ReferenceImageSelection) {
    if (selection?.type === 'local-image') validateReferenceImage(selection.file)
    this.referenceImageSelection = selection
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

  /** Trim range for the currently selected version's video, or `null` when not trimmed yet. */
  get framesConfig(): FramesConfig | null {
    return this.versionHistory.current?.framesConfig ?? null
  }
  setFramesConfig(config: FramesConfig | null) {
    if (this.versionHistory.current == null) return
    this.versionHistory.updateCurrent({ framesConfig: config == null ? null : { ...config } })
    this.result = null
  }

  pushVersion(version: AnimationGenVersion, replaceCurrent = false) {
    this.result = null
    this.versionHistory.push(version, replaceCurrent)
  }

  previousVersion(): AnimationGenVersion | null {
    const version = this.versionHistory.previous()
    if (version != null) this.result = null
    return version
  }

  nextVersion(): AnimationGenVersion | null {
    const version = this.versionHistory.next()
    if (version != null) this.result = null
    return version
  }

  /** Discards all generated versions and restores the initial input of the first version. */
  discard(): AnimationGenVersion | null {
    const initial = this.versionHistory.discard()
    if (initial == null) return null
    this.setSettings(initial.settings)
    this.referenceImageSelection = initial.referenceImageSelection
    this.result = null
    return initial
  }

  /** Finished animation produced by `GenState.finish()`, cleared on version changes or discard. */
  result: Animation | null
  setResult(result: Animation | null) {
    this.result = result
  }

  export(basePath = 'gen/assets', options?: { includeFinishResult?: boolean }): [RawAnimationGenConfig, Files] {
    const files: Files = {}
    const assetsPath = assetsPathFor(basePath, this.name)
    let resultConfig: StoredAnimationResult | undefined
    if (options?.includeFinishResult !== false && this.result != null) {
      const animation = this.result
      const animationConfig = animation.buildConfig({ sounds: [] })
      // Detached frames may have identical paths in different file systems.
      const fs = new FS()
      const scope = new FSScope(fs.cd(`${assetsPath}/result`))
      const costumeConfigs = animation.costumes.map((costume) => {
        const namePrefix = animation.sprite ? costume.framePrefix : animation.costumeNamePrefix
        const { path } = costume.image
        const image = mediaFile(scope, costume.img, path.startsWith('../') ? filename(path) : path)
        return { ...costume.buildConfig({ namePrefix }), path: image.path }
      })
      Object.assign(files, fs.toFiles())
      // A generation result contains only this animation's frames, in playback order.
      if (typeof animationConfig.from === 'number') animationConfig.from = 0
      if (typeof animationConfig.to === 'number') animationConfig.to = costumeConfigs.length - 1
      resultConfig = { animationConfig, costumeConfigs }
    }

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
      versionsSerialized,
      result: resultConfig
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
      versionsSerialized,
      result,
      finishPhaseSerialized
    } = config

    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in animation gen config')
    const settingsName = settings.name
    const assetsPath = assetsPathFor(basePath, settingsName)

    const inits: AnimationGenInits = {
      id: genId,
      suggested: Boolean(suggested),
      boundStates: Array.isArray(boundStates) ? boundStates : [],
      settings,
      referenceImageSelection: loadReferenceImageSelection(reference, referenceCostumeId, files)
    }
    if (versionsSerialized != null) {
      inits.versions = GenVersions.load(versionsSerialized, (stored) => ({
        taskId: stored.taskId,
        settings: stored.settings,
        referenceImageSelection: loadReferenceImageSelection(stored.reference, null, files),
        framesConfig: stored.framesConfig ?? null
      }))
    }
    const resultConfig =
      result ?? (finishPhaseSerialized?.state?.status === 'finished' ? finishPhaseSerialized.state.result : null)
    if (resultConfig != null) {
      const costumes = resultConfig.costumeConfigs.map((costumeConfig) =>
        Costume.load(costumeConfig, files, { basePath: `${assetsPath}/result`, includeId: true })
      )
      const animation = Animation.load(settingsName, resultConfig.animationConfig, costumes, {
        sounds: [],
        includeId: true
      })
      inits.result = animation
    }

    return new AnimationGen(inits)
  }
}
