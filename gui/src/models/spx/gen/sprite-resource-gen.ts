import { nanoid } from 'nanoid'
import { cloneDeep } from 'lodash'
import { shallowReactive, watch } from 'vue'
import { Disposable } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import type { I18n } from '@/utils/i18n'
import { encodePathSegment } from '@/utils/path'
import type { Files } from '../../common/file'
import type { SpxProject } from '../project'
import type { Sprite, State } from '../sprite'
import type { SpriteResourceOwner } from './common'
import { AnimationGen, type RawAnimationGenConfig } from './animation-gen'
import { CostumeGen, type RawCostumeGenConfig } from './costume-gen'
import { loadReferenceImageSelection } from './reference-image'

type Gen = CostumeGen | AnimationGen
type Generation =
  | { type: 'costume'; config: RawCostumeGenConfig }
  | { type: 'animation'; config: RawAnimationGenConfig }
type Version = { path: string; generation: Generation }
export type StoredSpriteResourceGen = {
  id: string
  spriteId: string
  suggested: boolean
  boundStates: State[]
  current: Generation
  versions: Version[]
  index: number
}

function isValidGeneration(value: unknown): value is Generation {
  if (value == null || typeof value !== 'object') return false
  const generation = value as Partial<Generation>
  return (
    (generation.type === 'costume' || generation.type === 'animation') &&
    generation.config != null &&
    typeof generation.config === 'object'
  )
}

function omitResultFiles(files: Files, resultPrefix: string): Files {
  return Object.fromEntries(Object.entries(files).filter(([filePath]) => !filePath.startsWith(resultPrefix)))
}

function snapshot(gen: Gen, path: string): [Generation, Files] {
  if (gen instanceof CostumeGen) {
    const [rawConfig, files] = gen.export(path)
    const { finishPhaseSerialized: _, ...config } = cloneDeep(rawConfig)
    return [
      { type: 'costume', config },
      omitResultFiles(files, `${path}/costumes/${encodePathSegment(gen.name)}/result/`)
    ]
  }
  const [rawConfig, files] = gen.export(path)
  const { finishPhaseSerialized: _, extractFramesTaskSerialized: __, ...config } = cloneDeep(rawConfig)
  return [
    { type: 'animation', config },
    omitResultFiles(files, `${path}/animations/${encodePathSegment(gen.name)}/result/`)
  ]
}

function restore(
  i18n: I18n,
  owner: Gen['parent'],
  project: SpxProject,
  generation: Generation,
  files: Files,
  path: string
) {
  if (generation.type === 'costume') {
    const { finishPhaseSerialized: _, ...config } = generation.config
    return CostumeGen.load(i18n, owner, project, config, files, path)
  }
  const { finishPhaseSerialized: _, extractFramesTaskSerialized: __, ...config } = generation.config
  return AnimationGen.load(i18n, owner, project, config, files, path)
}

/** Generation and selectable results for one pending resource of an adopted sprite. */
export class SpriteResourceGen extends Disposable {
  /** Completed generation snapshots available for version switching, ordered oldest to newest. */
  versions = shallowReactive<Array<Version & { files: Files }>>([])
  /** ID of the sprite this draft belongs to. */
  readonly spriteId: string
  /** Index of the currently selected version in `versions`, or `-1` for the ungenerated initial input. */
  index = -1

  constructor(
    private i18n: I18n,
    private project: SpxProject,
    /** Active generation model backing the current view and settings form. */
    public gen: Gen,
    /** Whether this draft was auto-suggested after sprite creation. */
    readonly suggested = false,
    /** Sprite animation states to bind automatically when an animation draft is adopted. */
    readonly boundStates: State[] = [],
    /** Stable draft identifier used for storage paths, routing, and undo/redo selection continuity. */
    readonly id = nanoid()
  ) {
    super()
    this.spriteId = gen.sprite.id
    const self = shallowReactive(this)
    self.observe(gen)
    this.addDisposer(() => self.gen.dispose())
    return self
  }

  /** Whether any enrichment, generation, or adoption-finish work is currently running. */
  get busy() {
    const gen = this.gen
    return (
      (gen instanceof CostumeGen ? gen.generateState : gen.generateVideoState).status === 'running' ||
      gen.enrichState.status === 'running' ||
      gen.finishState.status === 'running'
    )
  }

  /** Whether the active generation currently has a previewable image or video. */
  get hasMedia() {
    return this.gen instanceof CostumeGen ? this.gen.image != null : this.gen.video != null
  }

  /** Reference costume recorded on the currently selected version, used for pivot alignment on adoption. */
  get versionReferenceCostume() {
    const version = this.versions[this.index]
    if (version == null) return null
    const { reference, referenceCostumeId } = version.generation.config
    const selection = loadReferenceImageSelection(reference, referenceCostumeId, version.files)
    return selection?.type === 'costume'
      ? this.gen.sprite.costumes.find((c) => c.id === selection.costumeId) ?? null
      : null
  }

  private get path() {
    return `gen/sprite-resources/${this.id}`
  }

  private observe(gen: Gen) {
    gen.addDisposer(
      watch(
        () => {
          if (gen instanceof CostumeGen) return gen.generateState.status === 'finished' ? gen.image : null
          return gen.generateVideoState.status === 'finished' ? gen.video : null
        },
        (media) => {
          if (media == null) return
          const path = this.path + '/' + nanoid()
          const [generation, files] = snapshot(gen, path)
          this.versions.push({ generation, files, path })
          this.index = this.versions.length - 1
        },
        { flush: 'sync' }
      )
    )
    if (gen instanceof AnimationGen) this.observeFramesConfig(gen)
  }

  private observeFramesConfig(gen: AnimationGen) {
    gen.addDisposer(
      watch(
        () => gen.framesConfig,
        (config) => {
          const version = this.versions[this.index]
          if (gen.video == null || version?.generation.type !== 'animation') return
          if (config == null) delete version.generation.config.framesConfig
          else version.generation.config.framesConfig = config
          if (gen.result != null) gen.resetFinishState()
        },
        { flush: 'sync' }
      )
    )
  }

  /** Moves to the previous version, or restores the current version after a failed regeneration. */
  previousVersion() {
    if (this.index < 0) return
    if (!this.hasMedia) {
      // Restore the selected result after a failed retry before stepping further back.
      this.select(this.index)
      return
    }
    this.select(this.index - 1)
  }

  /** Moves to the next generated version when available. */
  nextVersion() {
    this.select(this.index + 1)
  }

  /** Selects a version by index (`-1` restores the initial input without media). */
  select(index: number) {
    const version = this.versions[index === -1 ? 0 : index]
    if (this.busy || version == null) return
    let gen: Gen
    if (index === -1) {
      // The initial choice restores the first submitted prompt and reference without a result.
      const { config } = version.generation
      const referenceImageSelection = loadReferenceImageSelection(
        config.reference,
        config.referenceCostumeId,
        version.files
      )
      gen =
        version.generation.type === 'costume'
          ? new CostumeGen(this.i18n, this.gen.parent, this.project, {
              settings: version.generation.config.settings,
              referenceImageSelection
            })
          : new AnimationGen(this.i18n, this.gen.parent, this.project, {
              settings: version.generation.config.settings,
              referenceImageSelection
            })
    } else {
      gen = restore(this.i18n, this.gen.parent, this.project, version.generation, version.files, version.path)
    }
    const name = this.gen.name
    this.gen.dispose()
    this.gen = gen
    gen.setSettings({ name })
    this.index = index
    this.observe(gen)
  }

  /** Discards all generated versions and resets to the initial input. */
  discard() {
    if (this.busy || this.versions.length === 0) return
    this.select(-1)
    this.versions.splice(0)
  }

  /** Serializes the draft state and all version snapshots into config and project files. */
  export(): [StoredSpriteResourceGen, Files] {
    const [current, files] = snapshot(this.gen, this.path)
    const versions = this.versions.map(({ path, generation, files: media }) => {
      Object.assign(files, media)
      return { path, generation }
    })
    return [
      {
        id: this.id,
        spriteId: this.spriteId,
        suggested: this.suggested,
        boundStates: this.boundStates,
        current,
        versions,
        index: this.index
      },
      files
    ]
  }

  /** Restores a `SpriteResourceGen` draft from stored config and files. */
  static load(
    i18n: I18n,
    owner: Sprite | SpriteResourceOwner,
    project: SpxProject,
    stored: StoredSpriteResourceGen,
    files: Files
  ) {
    if (typeof stored.id !== 'string' || stored.id === '') {
      throw new Error('id expected in sprite resource draft config')
    }
    if (!isValidGeneration(stored.current)) {
      throw new Error(`invalid current generation in sprite resource draft ${stored.id}`)
    }
    const gen = restore(i18n, owner, project, stored.current, files, `gen/sprite-resources/${stored.id}`)
    const suggested = Boolean(stored.suggested)
    const boundStates = Array.isArray(stored.boundStates) ? stored.boundStates : []
    const draft = new SpriteResourceGen(i18n, project, gen, suggested, boundStates, stored.id)
    const versions = Array.isArray(stored.versions) ? stored.versions : []
    for (const version of versions) {
      if (version == null || typeof version.path !== 'string' || !isValidGeneration(version.generation)) {
        capture(new Error(`Invalid version entry in sprite resource draft ${stored.id}`))
        continue
      }
      const media = Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith(version.path + '/')))
      draft.versions.push({ path: version.path, generation: version.generation, files: media })
    }
    const storedIndex =
      typeof stored.index === 'number' && Number.isFinite(stored.index) ? Math.trunc(stored.index) : -1
    draft.index = Math.min(Math.max(storedIndex, -1), draft.versions.length - 1)
    return draft
  }
}
