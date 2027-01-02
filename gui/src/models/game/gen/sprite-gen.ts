import { nanoid } from 'nanoid'
import { reactive, watch } from 'vue'
import type { Prettify } from '@/utils/types'
import { encodePathSegment, extname } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import { Cancelled, capture } from '@/utils/exception'
import type { Lang, LocaleMessage } from '@/utils/i18n'
import { getContentBoundingRect } from '@/utils/img'
import { ArtStyle, Perspective, SpriteCategory } from '@/apis/common'
import {
  enrichSpriteSettings,
  type SpriteSettings,
  generateSpriteContentSettings,
  type SpriteContentSettings,
  type CostumeSettings,
  Facing,
  TaskType,
  isTerminalTaskStatus
} from '@/apis/aigc'
import { createFileWithUniversalUrl, saveFile } from '../../common/cloud/file'
import { FS, type IFS } from '../../common/fs'
import { addFiles } from '../../common/source'
import type { File, Files } from '../../common/file'
import { fromConfig, toConfig, listDirs, toNativeFile } from '../../common/file'
import { ensureValidSpriteName, getAnimationName, getCostumeName, validateSpriteName } from '../common/asset-name'
import { resourceAnimationName, resourceCostumeName } from '../common/resource'
import { GameProject } from '../project'
import { RotationStyle, Sprite, State } from '../sprite'
import { Costume, type Pivot as CostumePivot } from '../costume'
import type { Animation } from '../animation'
import { getProjectSettings, mapPhaseResult, Phase, Task, type PhaseSerialized, type TaskSerialized } from './common'
import { CostumeGen, type RawCostumeGenConfig } from './costume-gen'
import { AnimationGen, type RawAnimationGenConfig } from './animation-gen'
import { GenerationFiles } from './files'
import { saveReferenceImageFile, validateReferenceImage } from './reference-image'

/** User selected item in sprite gen */
type SpriteGenSelected = {
  type: 'costume' | 'animation'
  id: string
}

export const spriteGenAssetPath = 'assets/sprite-gens'
const spriteGenConfigFileName = 'index.json'

function assetsPathFor(name: string) {
  return `gen/assets/sprites/${encodePathSegment(name)}`
}

export type SpriteGenInits = {
  id?: string
  settings?: Partial<SpriteSettings>
  referenceImage?: File | null
  imageIndex?: number | null
  selectedItem?: SpriteGenSelected | null
  animationGenIdBindings?: Partial<Record<State, string>>
  enrichPhase?: Phase<SpriteSettings>
  genImagesTask?: Task<TaskType.GenerateCostume>
  genImagesPhase?: Phase<File[]>
  prepareContentPhase?: Phase<void>
  costumes?: CostumeGen[]
  animations?: AnimationGen[]
}

export type RawSpriteGenConfig = Prettify<
  Omit<
    SpriteGenInits,
    | 'enrichPhase'
    | 'genImagesTask'
    | 'genImagesPhase'
    | 'prepareContentPhase'
    | 'costumes'
    | 'animations'
    | 'referenceImage'
  > & {
    referenceImagePath?: string
    enrichPhaseSerialized?: PhaseSerialized<SpriteSettings>
    genImagesTaskSerialized?: TaskSerialized<TaskType.GenerateCostume>
    genImagesPhaseSerialized?: PhaseSerialized<string[]>
    prepareContentPhaseSerialized?: PhaseSerialized<void>
    costumeConfigs?: RawCostumeGenConfig[]
    animationConfigs?: RawAnimationGenConfig[]
  }
>

export class SpriteGen extends Disposable {
  id: string
  private project: GameProject
  private enrichPhase: Phase<SpriteSettings>
  private genImagesTask: Task<TaskType.GenerateCostume> | null
  private genImagesPhase: Phase<File[]>
  private prepareContentPhase: Phase<void>
  private animationGenIdBindings: Partial<Record<State, string>> = {}
  private contentSettingsPrefetch: {
    key: string
    abortController: AbortController
    promise: Promise<SpriteContentSettings>
  } | null = null

  constructor(project: GameProject, inits: SpriteGenInits | string = {}) {
    super()
    const initialDescription = typeof inits === 'string' ? inits : ''
    if (typeof inits === 'string') inits = {}
    this.id = inits.id ?? nanoid()
    this.project = project
    this.enrichPhase = inits.enrichPhase ?? new Phase({ en: 'enrich sprite settings', zh: '丰富角色设置' })
    this.genImagesTask = inits.genImagesTask ?? null
    if (this.genImagesTask != null) this.addDisposable(this.genImagesTask)
    this.genImagesPhase = inits.genImagesPhase ?? new Phase({ en: 'generate sprite images', zh: '生成角色图片' })
    this.prepareContentPhase =
      inits.prepareContentPhase ?? new Phase({ en: 'prepare sprite content', zh: '准备角色内容' })
    this.costumes = inits.costumes ?? []
    this.animations = inits.animations ?? []
    this.animationGenIdBindings = inits.animationGenIdBindings ?? {}
    this.settings = {
      name: '',
      category: SpriteCategory.Unspecified,
      description: initialDescription,
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified,
      ...inits.settings
    }
    this.referenceImage = inits.referenceImage ?? null
    if (this.referenceImage != null) validateReferenceImage(this.referenceImage)
    this.imageIndex = inits.imageIndex ?? null
    this.selectedItem = inits.selectedItem ?? null
    this.previewProject = new GameProject(new FS())
    this.previewSprite = this.createSprite()
    this.previewProject.addSprite(this.previewSprite)
    this.result = null
    this.addDisposer(() => {
      this.abortContentSettingsPrefetch()
      this.parent = null
      this.previewProject.dispose()
      this.costumes.forEach((c) => c.dispose())
      this.animations.forEach((a) => a.dispose())
    })
    const reactiveThis = reactive(this) as this
    reactiveThis.costumes.forEach((c) => c.setParent(reactiveThis))
    reactiveThis.animations.forEach((a) => a.setParent(reactiveThis))
    return reactiveThis
  }

  /** Create a sprite instance based on current settings. */
  private createSprite() {
    const { name, perspective } = this.settings
    return Sprite.create(name, '', {
      rotationStyle: rotationStyleForPerspective(perspective)
    })
  }

  private parent: GameProject | null = null
  private get configPath() {
    return `${spriteGenAssetPath}/${encodePathSegment(this.name)}/${spriteGenConfigFileName}`
  }

  /** Bind this task's draft and generated assets for its lifetime in the editor. */
  mount(parent: GameProject, loadedFrom?: IFS) {
    this.addDisposable(
      new GenerationFiles(loadedFrom ?? parent.scope, () => this.export(), loadedFrom ? this.configPath : undefined)
    )
    this.parent = parent
  }

  get name() {
    return this.settings.name
  }
  setName(name: string) {
    if (name === this.name) return
    const err = validateSpriteName(name, this.parent)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.settings.name = name
  }

  hasCostumeName(name: string) {
    return this.costumes.some((c) => c.name === name)
  }

  hasAnimationName(name: string) {
    return this.animations.some((a) => a.name === name)
  }

  get enrichState() {
    return this.enrichPhase.state
  }
  async enrich(lang: Lang) {
    const draft = await this.enrichPhase.track(
      enrichSpriteSettings(this.settings.description, this.settings, getProjectSettings(this.project), lang)
    )
    this.setSettings(draft)
  }

  settings: SpriteSettings
  /**
   * Update multiple settings at once.
   * NOTE: the name in updates may be altered to avoid conflict
   */
  setSettings(updates: Partial<SpriteSettings>) {
    if (updates.name != null && updates.name !== this.settings.name) {
      const newName = ensureValidSpriteName(updates.name, this.parent)
      updates = { ...updates, name: newName }
    }
    Object.assign(this.settings, updates)
  }

  private getContentSettingsPrefetchKey(lang: Lang) {
    return JSON.stringify([this.settings, lang])
  }

  private abortContentSettingsPrefetch() {
    this.contentSettingsPrefetch?.abortController.abort(new Cancelled('content settings prefetch aborted'))
    this.contentSettingsPrefetch = null
  }

  private prefetchContentSettings(lang: Lang) {
    const key = this.getContentSettingsPrefetchKey(lang)
    if (this.contentSettingsPrefetch?.key === key) return this.contentSettingsPrefetch.promise
    this.abortContentSettingsPrefetch()
    const abortController = new AbortController()
    const promise = generateSpriteContentSettings({ ...this.settings }, lang, abortController.signal)
    const entry = { key, abortController, promise }
    // Suppress unhandled rejection when prefetched in the background, and evict failed entries so retries can re-fetch.
    promise.catch(() => {
      if (this.contentSettingsPrefetch === entry) this.contentSettingsPrefetch = null
    })
    this.contentSettingsPrefetch = entry
    return promise
  }

  get imagesGenState() {
    return this.genImagesPhase.state
  }
  private getDefaultCostumeSettings(lang: Lang): CostumeSettings {
    const settings = this.settings
    const name = defaultCostumeName[lang]
    // Append extra description for default costume
    const extraDescription = defaultCostumeExtraDescriptions[settings.category][lang]
    const description = [settings.description, extraDescription].filter((s) => s.trim() !== '').join('\n')
    // Determine facing based on sprite category
    let facing = Facing.Front
    if (settings.category === SpriteCategory.Character) {
      facing = Facing.Right
    } else if (settings.category === SpriteCategory.UI) {
      facing = Facing.Unspecified
    }
    return {
      name,
      description,
      facing,
      artStyle: settings.artStyle,
      perspective: settings.perspective,
      referenceImageUrl: null
    }
  }
  async genImages(lang: Lang) {
    this.setImageIndex(null)
    this.genImagesTask?.tryCancel()
    this.genImagesTask?.dispose()
    this.genImagesTask = new Task(TaskType.GenerateCostume)
    const task = this.genImagesTask
    this.addDisposable(task)
    const signal = task.getSignal()
    this.prefetchContentSettings(lang)
    return this.genImagesPhase.run(async (reporter) => {
      const settings = this.getDefaultCostumeSettings(lang)
      if (this.referenceImage != null) {
        settings.referenceImageUrl = await saveFile(this.referenceImage, { signal })
      }
      signal.throwIfAborted()
      await task.start({ settings, n: 4 })
      const { imageUrls } = await task.untilCompleted(reporter)
      return imageUrls.map((url) => createFileWithUniversalUrl(url))
    })
  }
  private restoreGenImagesTask() {
    const task = this.genImagesTask
    if (task?.data == null || isTerminalTaskStatus(task.data.status)) return
    this.genImagesPhase
      .run(async (reporter) => {
        const { imageUrls } = await task.untilCompleted(reporter)
        return imageUrls.map((url) => createFileWithUniversalUrl(url))
      })
      // Errors are already handled by `Phase`; suppress unhandled rejection in background recovery.
      .catch(() => {})
  }

  referenceImage: File | null = null
  setReferenceImage(file: File | null) {
    if (file != null) validateReferenceImage(file)
    this.referenceImage = file
  }

  imageIndex: number | null = null
  get image(): File | null {
    if (this.imageIndex == null) return null
    const images = this.imagesGenState.result
    if (images == null) return null
    return images[this.imageIndex] ?? null
  }
  setImageIndex(index: number | null) {
    this.imageIndex = index
  }

  /** The project instance for preview within generation */
  previewProject: GameProject
  /** The sprite instance for preview within generation */
  previewSprite: Sprite

  private preparePreviewSprite() {
    // Clear existing preview sprite
    if (this.previewSprite != null) {
      // removeSprite will dispose the target sprite, so we don't need to dispose it manually here
      this.previewProject.removeSprite(this.previewSprite.id)
    }

    const sprite = this.createSprite()
    this.previewSprite = sprite
    this.previewProject.addSprite(sprite)
    // Sync results of generations to sprite
    // NOTE: the order of costumes & animations on the sprite may be different
    // from the order of generations, which is acceptable for now.
    sprite.addDisposer(
      watch(
        () => this.costumes.map((c) => c.result).filter((c): c is Costume => c != null),
        (generatedCostumes) => {
          generatedCostumes.forEach((c) => {
            if (!sprite.costumes.includes(c)) sprite.addCostume(c)
          })
          sprite.costumes.slice().forEach((c) => {
            if (!generatedCostumes.includes(c)) sprite.removeCostume(c.id)
          })
        },
        { immediate: true }
      )
    )
    sprite.addDisposer(
      watch(
        () => this.animations.map((a) => a.result).filter((a): a is Animation => a != null),
        (generatedAnimations) => {
          generatedAnimations.forEach((a) => {
            if (!sprite.animations.includes(a)) {
              sprite.addAnimation(a)
              // Auto bind states based on recommended animation bindings
              const aGen = this.animations.find((gen) => gen.result?.id === a.id)
              if (aGen == null) return
              const statesToBind = (Object.entries(this.animationGenIdBindings) as Array<[State, string]>)
                .filter(([, genId]) => genId === aGen.id)
                .map(([state]) => state)
              if (statesToBind.length > 0) {
                sprite.setAnimationBoundStates(a.id, statesToBind, false)
              }
            }
          })
          sprite.animations.slice().forEach((a) => {
            if (!generatedAnimations.includes(a)) sprite.removeAnimation(a.id)
          })
        },
        { immediate: true }
      )
    )
  }

  get isPreparePhase() {
    return this.contentPreparingState.status !== 'finished'
  }

  get contentPreparingState() {
    return this.prepareContentPhase.state
  }
  async prepareContent(lang: Lang) {
    const image = this.image
    if (image == null) throw new Error('image expected')
    await this.prepareContentPhase.run(async () => {
      // Clear existing costumes & animations
      this.costumes.splice(0).forEach((c) => c.dispose())
      this.animations.splice(0).forEach((a) => a.dispose())

      // Prepare preview sprite
      this.preparePreviewSprite()

      // Generate default costume
      const defaultCostumeSettings = this.getDefaultCostumeSettings(lang)
      const defaultCostume = await Costume.create(defaultCostumeSettings.name, image)
      await defaultCostume.autoFit()
      const defaultCostumeGen = new CostumeGen({ settings: defaultCostumeSettings, result: defaultCostume })
      defaultCostumeGen.setParent(this)
      this.costumes.push(defaultCostumeGen)

      // Generate additional costumes & animations
      const settings = await this.prefetchContentSettings(lang)
      for (const s of settings.costumes) {
        const gen = new CostumeGen({ settings: s, referenceCostumeId: defaultCostume.id })
        gen.setParent(this)
        this.costumes.push(gen)
      }
      this.animations = settings.animations.map((s) => {
        const gen = new AnimationGen({ settings: s, referenceCostumeId: defaultCostume.id })
        gen.setParent(this)
        return gen
      })
      // Store recommended animation bindings. Replace animation names with animation-gen IDs in case of name changes.
      this.animationGenIdBindings = {}
      for (const gen of this.animations) {
        for (const state of getBoundAnimationStates(gen.name, settings.animationBindings)) {
          this.animationGenIdBindings[state] = gen.id
        }
      }
    })
  }

  /**
   * Finishes the sprite using the selected image as its default costume.
   * Suggested costume and animation generations are attached best-effort so failures do not block adopting the sprite.
   */
  async finishWithDefaultCostume(lang: Lang) {
    const image = this.image
    if (image == null) throw new Error('image expected')
    const defaultCostume = await Costume.create(this.getDefaultCostumeSettings(lang).name, image)
    await defaultCostume.autoFit()
    const sprite = this.createSprite()
    sprite.addCostume(defaultCostume)
    await this.applyFinalSpriteMetadata(sprite)
    try {
      const contentSettings = await this.prefetchContentSettings(lang)
      for (const s of contentSettings.costumes) {
        sprite.addCostumeGen(
          new CostumeGen({
            suggested: true,
            settings: s,
            referenceCostumeId: defaultCostume.id
          })
        )
      }
      for (const s of contentSettings.animations) {
        sprite.addAnimationGen(
          new AnimationGen({
            suggested: true,
            boundStates: getBoundAnimationStates(s.name, contentSettings.animationBindings),
            settings: s,
            referenceCostumeId: defaultCostume.id
          })
        )
      }
    } catch (err) {
      // Suggested content settings are best-effort and must not block adopting the generated sprite.
      capture(err, 'failed to prepare suggested sprite content settings')
    }
    this.result = sprite
    return sprite
  }

  /** Costumes gen */
  costumes: CostumeGen[]
  get defaultCostume() {
    if (this.costumes.length === 0) return null
    return this.costumes[0]
  }
  addCostume(lang: Lang) {
    const name = getCostumeName(this, resourceCostumeName[lang] + '1')
    const defaultCostumeGen = this.defaultCostume
    if (defaultCostumeGen == null) throw new Error('default costume expected')
    const costumeGen = new CostumeGen({
      settings: {
        name,
        artStyle: this.settings.artStyle,
        perspective: this.settings.perspective,
        facing: defaultCostumeGen.settings.facing
      },
      referenceCostumeId: defaultCostumeGen.result?.id
    })
    costumeGen.setParent(this)
    this.costumes.push(costumeGen)
    return costumeGen
  }
  removeCostume(id: string) {
    const index = this.costumes.findIndex((c) => c.id === id)
    if (index === -1) throw new Error(`Costume with id ${id} not found`)
    if (id === this.defaultCostume?.id) throw new Error('Cannot remove default costume')
    const [c] = this.costumes.splice(index, 1)
    c.dispose()
    if (this.selectedItem?.type === 'costume' && this.selectedItem.id === id) {
      this.selectedItem = null
    }
  }
  getCostumeById(id: string): CostumeGen | null {
    return this.costumes.find((c) => c.id === id) ?? null
  }

  /** Animations gen */
  animations: AnimationGen[]
  addAnimation(lang: Lang) {
    const name = getAnimationName(this, resourceAnimationName[lang] + '1')
    const defaultCostumeGen = this.defaultCostume
    if (defaultCostumeGen == null) throw new Error('default costume expected')
    const animationGen = new AnimationGen({
      settings: {
        name,
        artStyle: this.settings.artStyle,
        perspective: this.settings.perspective
      },
      referenceCostumeId: defaultCostumeGen.result?.id
    })
    animationGen.setParent(this)
    this.animations.push(animationGen)
    return animationGen
  }
  removeAnimation(id: string) {
    const index = this.animations.findIndex((a) => a.id === id)
    if (index === -1) throw new Error(`Animation with id ${id} not found`)
    const [a] = this.animations.splice(index, 1)
    a.dispose()
    if (this.selectedItem?.type === 'animation' && this.selectedItem.id === id) {
      this.selectedItem = null
    }
  }
  getAnimationById(id: string): AnimationGen | null {
    return this.animations.find((a) => a.id === id) ?? null
  }

  result: Sprite | null

  /** Persist the user selected item state across modal sessions */
  selectedItem: SpriteGenSelected | null = null

  setSelectedItem(item: SpriteGenSelected | null) {
    this.selectedItem = item
  }

  async finish() {
    const previewSprite = this.previewSprite
    const sprite = this.createSprite()
    for (const gen of this.costumes) {
      if (gen.result == null) continue
      previewSprite.removeCostume(gen.result.id)
      sprite.addCostume(gen.result)
    }
    for (const gen of this.animations) {
      const animation = gen.result
      if (animation == null) continue
      const boundStates = previewSprite.getAnimationBoundStates(animation.id)
      previewSprite.removeAnimation(animation.id)
      sprite.addAnimation(animation)
      sprite.setAnimationBoundStates(animation.id, boundStates)
    }
    await this.applyFinalSpriteMetadata(sprite)
    this.result = sprite
    return sprite
  }

  private async applyFinalSpriteMetadata(sprite: Sprite) {
    if (shouldUseFeetPivot(this.settings.category, this.settings.perspective) && sprite.defaultCostume != null) {
      const inferredPivotDelta = await getFeetPivotDelta(sprite.defaultCostume)
      if (inferredPivotDelta != null) {
        // Apply once on the final sprite so all generated costumes, including animation frames,
        // receive the same inferred pivot adjustment.
        sprite.applyCostumesPivotChange(inferredPivotDelta)
      }
    }
    sprite.setAssetMetadata({
      description: this.settings.description,
      extraSettings: {
        category: this.settings.category,
        artStyle: this.settings.artStyle,
        perspective: this.settings.perspective
      }
    })
  }

  /**
   * Cancel ongoing image generation and content-settings prefetch if any.
   * Child costume and animation generations are cancelled via `GenState.cancelSpriteGen()`.
   * Note:
   * - The cancellation requests will not be aborted even if this gen instance is disposed.
   * - No exception will be thrown even if the cancellation requests fail.
   */
  cancel() {
    this.abortContentSettingsPrefetch()
    const task = this.genImagesTask
    if (this.genImagesPhase.state.status === 'running') this.genImagesTask = null
    task?.dispose()
    return Promise.all([task?.tryCancel()])
  }

  static async loadAll(project: GameProject, files: Files) {
    const names = listDirs(files, spriteGenAssetPath)
    return Promise.all(names.map((name) => SpriteGen.load(name, project, files)))
  }

  static async load(name: string, project: GameProject, files: Files) {
    const configFile = files[`${spriteGenAssetPath}/${name}/${spriteGenConfigFileName}`]
    if (configFile == null) throw new Error(`config file not found for sprite gen ${name}`)
    const config = (await toConfig(configFile)) as RawSpriteGenConfig
    const {
      id,
      settings,
      imageIndex,
      selectedItem,
      animationGenIdBindings,
      referenceImagePath,
      enrichPhaseSerialized,
      genImagesTaskSerialized,
      genImagesPhaseSerialized,
      prepareContentPhaseSerialized,
      costumeConfigs,
      animationConfigs
    } = config

    const genId = id ?? nanoid()
    if (settings?.name == null) throw new Error('settings name expected in sprite gen config')
    const basePath = assetsPathFor(settings.name)

    const inits: SpriteGenInits = { id: genId }
    inits.settings = settings
    if (referenceImagePath != null) {
      inits.referenceImage = files[referenceImagePath] ?? null
    }
    if (imageIndex != null) inits.imageIndex = imageIndex
    if (selectedItem != null) inits.selectedItem = selectedItem
    if (animationGenIdBindings != null) inits.animationGenIdBindings = animationGenIdBindings
    if (enrichPhaseSerialized != null) inits.enrichPhase = Phase.load(enrichPhaseSerialized)
    if (genImagesTaskSerialized != null) inits.genImagesTask = Task.load(genImagesTaskSerialized)
    if (genImagesPhaseSerialized != null) {
      inits.genImagesPhase = Phase.load(
        mapPhaseResult(genImagesPhaseSerialized, (filePaths) =>
          filePaths.map((filePath) => {
            const file = files[filePath]
            if (file == null) throw new Error(`file ${filePath} not found for sprite gen ${genId}`)
            return file
          })
        )
      )
    }
    if (prepareContentPhaseSerialized != null) inits.prepareContentPhase = Phase.load(prepareContentPhaseSerialized)

    const gen = new SpriteGen(project, inits)

    if (costumeConfigs != null) {
      gen.costumes = costumeConfigs.map((cc) => {
        const costumeGen = CostumeGen.load(cc, files, basePath)
        costumeGen.setParent(gen)
        return costumeGen
      })
    }
    if (animationConfigs != null) {
      gen.animations = animationConfigs.map((ac) => {
        const animationGen = AnimationGen.load(ac, files, basePath)
        animationGen.setParent(gen)
        return animationGen
      })
    }
    if (gen.contentPreparingState.status === 'finished') {
      gen.preparePreviewSprite()
    }
    gen.restoreGenImagesTask()
    return gen
  }

  export(): Files {
    const files: Files = {}
    const basePath = assetsPathFor(this.name)

    const costumeConfigs: RawCostumeGenConfig[] = this.costumes.map((c) => {
      const [cc, cf] = c.export(basePath)
      addFiles(files, cf)
      return cc
    })
    const animationConfigs: RawAnimationGenConfig[] = this.animations.map((a) => {
      const [ac, af] = a.export(basePath)
      addFiles(files, af)
      return ac
    })

    const referenceImagePath =
      this.referenceImage == null ? null : saveReferenceImageFile(files, basePath, this.referenceImage)

    const config: RawSpriteGenConfig = {
      id: this.id,
      settings: this.settings,
      referenceImagePath: referenceImagePath ?? undefined,
      animationGenIdBindings: this.animationGenIdBindings,
      enrichPhaseSerialized: this.enrichPhase.export(),
      genImagesTaskSerialized: this.genImagesTask?.export(),
      genImagesPhaseSerialized: mapPhaseResult(this.genImagesPhase.export(), (result) =>
        result.map((file, idx) => {
          const filePath = `${basePath}/images/image_${idx}${extname(file.name)}`
          files[filePath] = file
          return filePath
        })
      ),
      prepareContentPhaseSerialized: this.prepareContentPhase.export(),
      costumeConfigs,
      animationConfigs
    }
    if (this.imageIndex != null) config.imageIndex = this.imageIndex
    if (this.selectedItem != null) config.selectedItem = this.selectedItem
    files[this.configPath] = fromConfig(spriteGenConfigFileName, config)
    return files
  }
}

const defaultCostumeName: LocaleMessage = { en: 'default', zh: '默认' }

// TODO: consider moving such logic to AIGC backend to colocate all AIGC generation prompts
const defaultCostumeExtraDescriptions: Record<SpriteCategory, LocaleMessage> = {
  [SpriteCategory.Character]: {
    en: 'The character is in an idle state, neutral pose.',
    zh: '角色处于静止状态，采用中立姿势。'
  },
  [SpriteCategory.Item]: {
    en: 'It is used as item or prop in a game.',
    zh: '它被用作游戏中的物品或道具。'
  },
  [SpriteCategory.Effect]: {
    en: 'It is a visual effect element used in a game.',
    zh: '它是游戏中使用的视觉效果元素。'
  },
  [SpriteCategory.UI]: {
    en: 'It is a user interface (UI) element used in a game.',
    zh: '它是游戏中使用的用户界面（UI）元素。'
  },
  [SpriteCategory.Unspecified]: {
    en: '',
    zh: ''
  }
}

function getBoundAnimationStates(animationName: string, bindings?: Partial<Record<State, string>> | null): State[] {
  if (bindings == null || animationName === '') return []
  // Only Default, Step, and Die states are supported for automatic animation binding (turn and glide are not supported for now).
  return [State.Default, State.Step, State.Die].filter((state) => bindings[state] === animationName)
}

function rotationStyleForPerspective(perspective: Perspective): RotationStyle {
  switch (perspective) {
    case Perspective.SideScrolling:
    case Perspective.AngledTopDown:
      return RotationStyle.LeftRight
    case Perspective.Unspecified:
    default:
      return RotationStyle.Normal
  }
}

function shouldUseFeetPivot(category: SpriteCategory, perspective: Perspective) {
  return (
    category === SpriteCategory.Character &&
    [Perspective.SideScrolling, Perspective.AngledTopDown].includes(perspective)
  )
}

async function getFeetPivotDelta(costume: Costume): Promise<CostumePivot | null> {
  if (costume.bitmapResolution <= 0) return null
  const rect = await getContentBoundingRect(await toNativeFile(costume.img))
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
    x: (rect.x + rect.width / 2) / costume.bitmapResolution - costume.pivot.x,
    y: (rect.y + rect.height) / costume.bitmapResolution - costume.pivot.y
  }
}
