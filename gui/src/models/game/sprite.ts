/**
 * @file class Sprite
 * @desc Object-model definition for Sprite & Costume
 */

import { reactive } from 'vue'
import { normalizeDegree } from '@/utils/utils'
import { join } from '@/utils/path'
import { Disposable } from '@/utils/disposable'
import { ConfigFile, TextSource, readConfig, writeConfig, addFiles, editorId, rememberId } from '../common/source'
import { fromText, type Files, fromConfig, toText, toConfig, listDirs } from '../common/file'
import {
  ensureValidAnimationName,
  ensureValidCostumeName,
  getSpriteName,
  validateSpriteName
} from './common/asset-name'
import type { AssetMetadata } from './common/asset'
import { type RawCostumeConfig, Costume, type Pivot as CostumePivot } from './costume'
import { Animation, type RawAnimationConfig } from './animation'
import { CostumeGen, type RawCostumeGenConfig } from './gen/costume-gen'
import { AnimationGen, type RawAnimationGenConfig } from './gen/animation-gen'
import type { GameProject } from './project'
import { nanoid } from 'nanoid'
import type { Sound } from './sound'

export enum RotationStyle {
  None = 'none',
  Normal = 'normal',
  LeftRight = 'left-right'
}

export enum PhysicsMode {
  KinematicPhysics = 'kinematic',
  DynamicPhysics = 'dynamic',
  StaticPhysics = 'static',
  NoPhysics = 'no'
}

export enum State {
  Default = 'default',
  Die = 'die',
  Step = 'step',
  // not supported by builder:
  Turn = 'turn',
  Glide = 'glide'
}

export type Pivot = {
  /** The x offset. Positive value means right direction, negative means left direction. */
  x: number
  /** The y offset. Positive value means up direction, negative means down direction. */
  y: number
}

export type CollisionPivot = {
  /** The x offset. Positive value means right direction, negative means left direction. */
  x: number
  /** The y offset. Positive value means up direction, negative means down direction. */
  y: number
}

export enum CollisionShapeType {
  /** No collision */
  None = 'none',
  /** Automatically sized collider. Bounding box of non-transparent pixels in the sprite's default costume will be used. */
  Auto = 'auto',
  Circle = 'circle',
  Rect = 'rect',
  Capsule = 'capsule',
  Polygon = 'polygon'
}

/**
 * CollisionShapeParams specify numeric parameters for each CollisionShapeType:
 * - Rect: [width, height]
 * - Circle: [radius]
 * - Capsule: [radius, height]
 * - Polygon: [x1, y1, x2, y2, ...] — vertex coordinates in (x, y) pairs
 * - None / Auto: []
 */
export type CollisionShapeParams = number[]

export type SpriteInits = {
  id?: string
  heading?: number
  /**
   * The x offset of the sprite's origin position from center of the map.
   * Positive value means right direction, negative means left direction.
   */
  x?: number
  /**
   * The y offset of the sprite's origin position from center of the map.
   * Positive value means up direction, negative means down direction.
   */
  y?: number
  size?: number
  rotationStyle?: RotationStyle
  costumeIndex?: number
  visible?: boolean
  physicsMode?: PhysicsMode
  isDraggable?: boolean
  animationBindings?: Record<State, string | undefined>
  /** Offset of the sprite’s collider center from the sprite's origin position. */
  collisionPivot?: CollisionPivot
  collisionShapeType?: CollisionShapeType
  collisionShapeParams?: CollisionShapeParams
  assetMetadata?: AssetMetadata
  /** Additional config not recognized by builder */
  extraConfig?: object
}

export type RawSpriteConfig = Omit<SpriteInits, 'id' | 'animationBindings' | 'assetMetadata' | 'extraConfig'> & {
  builder_id?: string
  builder_assetMetadata?: AssetMetadata
  /** Same as costumeIndex, for compatibility only */
  currentCostumeIndex?: number
  costumes?: RawCostumeConfig[]
  fAnimations?: Record<string, RawAnimationConfig | undefined>
  defaultAnimation?: string
  animBindings?: Record<string, string | undefined>
  /**
   * Offset of the sprite’s pivot from the top-left corner.
   * @deprecated Use the costume pivot (`Costume.x`, `Costume.y`) instead.
   */
  pivot?: Pivot
  // Not supported by builder:
  costumeSet?: unknown
  costumeMPSet?: unknown
  mAnimations?: unknown
  tAnimations?: unknown
}

export const spriteAssetPath = 'assets/sprites'

export function getSpriteAssetPath(name: string) {
  return join(spriteAssetPath, name)
}

function getSpriteCodeFilePath(name: string) {
  return `${name}.spx`
}

export const spriteConfigFileName = 'index.json'

const spriteContentGensDirName = 'gens'
const spriteContentGensConfigFileName = 'index.json'

function getSpriteContentGensBasePath(name: string) {
  return join(getSpriteAssetPath(name), spriteContentGensDirName)
}

function getSpriteContentGensConfigPath(name: string) {
  return join(getSpriteContentGensBasePath(name), spriteContentGensConfigFileName)
}

type RawSpriteContentGensConfig = {
  costumeConfigs?: RawCostumeGenConfig[]
  animationConfigs?: RawAnimationGenConfig[]
}

export type SpriteExportLoadOptions = {
  sounds: Sound[]
  includeId?: boolean
  includeCode?: boolean
  includeAssetMetadata?: boolean
}

export class Sprite extends Disposable {
  id: string

  project: GameProject | null = null
  setProject(project: GameProject | null) {
    this.project = project
  }

  name: string
  setName(name: string) {
    const err = validateSpriteName(name, this.project)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.name = name
  }

  code: string
  setCode(code: string) {
    this.code = code
  }
  get codeFilePath() {
    return getSpriteCodeFilePath(this.name)
  }

  costumes: Costume[]
  private costumeIndex: number
  get defaultCostume(): Costume | null {
    return this.costumes[this.costumeIndex] ?? null
  }
  setDefaultCostume(id: string) {
    const idx = this.costumes.findIndex((s) => s.id === id)
    if (idx === -1) throw new Error(`costume ${id} not found`)
    this.costumeIndex = idx
  }
  removeCostume(id: string) {
    const idx = this.costumes.findIndex((s) => s.id === id)
    if (idx === -1) throw new Error(`costume ${id} not found`)
    const [constume] = this.costumes.splice(idx, 1)
    constume.setParent(null)

    // Maintain current costume's index if possible
    if (this.costumeIndex === idx) {
      this.costumeIndex = 0
      // Note that if there is only one costume in the array
      // and it is removed, the index will also be set to 0
    } else if (this.costumeIndex > idx) {
      this.costumeIndex = this.costumeIndex - 1
    }
  }
  private prepareAddCostume(costume: Costume, preserve: boolean) {
    if (!preserve) {
      const newCostumeName = ensureValidCostumeName(costume.name, this)
      costume.setName(newCostumeName)
    }
    costume.setParent(this)
  }
  /** Add given costume to sprite. */
  addCostume(
    costume: Costume,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    this.prepareAddCostume(costume, preserve)
    this.costumes.push(costume)
  }
  /** Add given costume after the specified reference costume. */
  addCostumeAfter(
    /** Costume to be added */
    costume: Costume,
    /** ID of the reference costume */
    referenceId: string,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    const index = this.costumes.findIndex((s) => s.id === referenceId) // ensure referenceId exists
    if (index === -1) throw new Error(`costume ${referenceId} not found`)
    this.prepareAddCostume(costume, preserve)
    this.costumes.splice(index + 1, 0, costume)
    if (index < this.costumeIndex) this.costumeIndex += 1
  }
  /** Move a costume within the costumes array, without changing the default costume */
  moveCostume(from: number, to: number) {
    if (from < 0 || from >= this.costumes.length) throw new Error(`invalid from index: ${from}`)
    if (to < 0 || to >= this.costumes.length) throw new Error(`invalid to index: ${to}`)
    if (from === to) return
    const costume = this.costumes[from]
    const defaultCostumeId = this.defaultCostume?.id ?? null
    this.costumes.splice(from, 1)
    this.costumes.splice(to, 0, costume)
    if (defaultCostumeId != null) this.setDefaultCostume(defaultCostumeId)
  }
  /** Get all costumes, including those in animations */
  getAllCostumes() {
    const costumes = [...this.costumes]
    for (const animation of this.animations) {
      costumes.push(...animation.costumes)
    }
    return costumes
  }

  /** Ongoing costume generations in this sprite. */
  costumeGens: CostumeGen[]
  hasCostumeName(name: string) {
    return this.costumes.some((c) => c.name === name) || this.costumeGens.some((g) => g.name === name)
  }
  private prepareAddCostumeGen(gen: CostumeGen, preserve: boolean) {
    if (!preserve) {
      const newName = ensureValidCostumeName(gen.name, this)
      gen.setSettings({ name: newName })
    }
    gen.setParent(this)
  }
  /** Add given costume generation to sprite. */
  addCostumeGen(
    gen: CostumeGen,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading existing data.
     */
    preserve = false
  ) {
    this.prepareAddCostumeGen(gen, preserve)
    this.costumeGens.push(gen)
  }
  removeCostumeGen(id: string) {
    const idx = this.costumeGens.findIndex((g) => g.id === id)
    if (idx === -1) throw new Error(`costume gen ${id} not found`)
    const [gen] = this.costumeGens.splice(idx, 1)
    gen.dispose()
  }

  animations: Animation[]
  removeAnimation(id: string) {
    const idx = this.animations.findIndex((s) => s.id === id)
    if (idx === -1) throw new Error(`animation ${id} not found`)
    const [animation] = this.animations.splice(idx, 1)
    Object.entries(this.animationBindings).forEach(([state, id]) => {
      if (id === animation.id) this.animationBindings[state as State] = undefined
    })
    animation.setSprite(null)
    animation.dispose()
  }
  private prepareAddAnimation(animation: Animation, preserve: boolean) {
    if (!preserve) {
      const newAnimationName = ensureValidAnimationName(animation.name, this)
      animation.setName(newAnimationName)
    }
    animation.setSprite(this)
  }
  /** Add given animation to sprite. */
  addAnimation(
    animation: Animation,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    this.prepareAddAnimation(animation, preserve)
    this.animations.push(animation)
  }
  /** Add given animation after the specified reference animation. */
  addAnimationAfter(
    /** Animation to be added */
    animation: Animation,
    /** ID of the reference animation */
    referenceId: string,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    const index = this.animations.findIndex((s) => s.id === referenceId) // ensure referenceId exists
    if (index === -1) throw new Error(`animation ${referenceId} not found`)
    this.prepareAddAnimation(animation, preserve)
    this.animations.splice(index + 1, 0, animation)
  }
  /** Move a animation within the animations array */
  moveAnimation(from: number, to: number) {
    if (from < 0 || from >= this.animations.length) throw new Error(`invalid from index: ${from}`)
    if (to < 0 || to >= this.animations.length) throw new Error(`invalid to index: ${to}`)
    if (from === to) return
    const animation = this.animations[from]
    this.animations.splice(from, 1)
    this.animations.splice(to, 0, animation)
  }

  /** Ongoing animation generations in this sprite. */
  animationGens: AnimationGen[]
  hasAnimationName(name: string) {
    return this.animations.some((a) => a.name === name) || this.animationGens.some((g) => g.name === name)
  }
  private prepareAddAnimationGen(gen: AnimationGen, preserve: boolean) {
    if (!preserve) {
      const newName = ensureValidAnimationName(gen.name, this)
      gen.setSettings({ name: newName })
    }
    gen.setParent(this)
  }
  /** Add given animation generation to sprite. */
  addAnimationGen(
    gen: AnimationGen,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading existing data.
     */
    preserve = false
  ) {
    this.prepareAddAnimationGen(gen, preserve)
    this.animationGens.push(gen)
  }
  removeAnimationGen(id: string) {
    const idx = this.animationGens.findIndex((g) => g.id === id)
    if (idx === -1) throw new Error(`animation gen ${id} not found`)
    const [gen] = this.animationGens.splice(idx, 1)
    gen.dispose()
  }

  private animationBindings: Record<State, string | undefined>
  getAnimationBoundStates(animationId: string) {
    const states: State[] = []
    Object.entries(this.animationBindings).forEach(([state, id]) => {
      if (id === animationId) states.push(state as State)
    })
    return states
  }
  setAnimationBoundStates(
    animationId: string,
    states: State[],
    /** Whether to overwrite existing bindings */
    overwrite: boolean = true
  ) {
    Object.entries(this.animationBindings).forEach(([state, bound]) => {
      if (states.includes(state as State)) {
        if (bound != null && bound !== animationId && !overwrite) return
        this.animationBindings[state as State] = animationId
      } else if (bound === animationId) this.animationBindings[state as State] = undefined
    })
  }
  getDefaultAnimation() {
    return this.animations.find((a) => a.id === this.animationBindings[State.Default]) ?? null
  }

  heading: number
  setHeading(heading: number) {
    this.heading = heading
  }

  x: number
  setX(x: number) {
    this.x = x
  }

  y: number
  setY(y: number) {
    this.y = y
  }

  size: number
  setSize(size: number) {
    this.size = size
  }

  rotationStyle: RotationStyle
  setRotationStyle(rotationStyle: RotationStyle) {
    this.rotationStyle = rotationStyle
  }

  physicsMode: PhysicsMode
  setPhysicsMode(physicsMode: PhysicsMode) {
    this.physicsMode = physicsMode
    if (physicsMode !== PhysicsMode.NoPhysics && this.collisionShapeType === CollisionShapeType.None) {
      this.setCollisionShapeAuto()
    } else if (physicsMode === PhysicsMode.NoPhysics && this.collisionShapeType !== CollisionShapeType.None) {
      this.setCollisionShapeNone()
    }
  }

  visible: boolean
  setVisible(visible: boolean) {
    this.visible = visible
  }

  isDraggable: boolean
  setIsDraggable(isDraggable: boolean) {
    this.isDraggable = isDraggable
  }

  collisionPivot: CollisionPivot
  setCollisionPivot(p: CollisionPivot) {
    this.collisionPivot = p
  }

  collisionShapeType: CollisionShapeType
  collisionShapeParams: CollisionShapeParams
  private setCollisionShape(type: CollisionShapeType, params: CollisionShapeParams) {
    this.collisionShapeType = type
    this.collisionShapeParams = params
  }
  setCollisionShapeNone() {
    this.setCollisionShape(CollisionShapeType.None, [])
  }
  setCollisionShapeAuto() {
    this.setCollisionShape(CollisionShapeType.Auto, [])
  }
  setCollisionShapeCircle(radius: number) {
    this.setCollisionShape(CollisionShapeType.Circle, [radius])
  }
  setCollisionShapeRect(width: number, height: number) {
    this.setCollisionShape(CollisionShapeType.Rect, [width, height])
  }
  setCollisionShapeCapsule(radius: number, height: number) {
    this.setCollisionShape(CollisionShapeType.Capsule, [radius, height])
  }
  setCollisionShapePolygon(points: number[]) {
    this.setCollisionShape(CollisionShapeType.Polygon, points)
  }

  /**
   * Apply pivot change to all costumes to keep their relative positions unchanged
   * TODO: We should allow users to configure pivot for each costume separately in the future.
   */
  applyCostumesPivotChange(dCostumePivot: CostumePivot) {
    for (const c of this.costumes) {
      c.setPivot({
        x: c.pivot.x + dCostumePivot.x,
        y: c.pivot.y + dCostumePivot.y
      })
    }
    for (const a of this.animations) {
      a.applyCostumesPivotChange(dCostumePivot)
    }
  }

  assetMetadata: AssetMetadata | null
  setAssetMetadata(metadata: AssetMetadata | null) {
    this.assetMetadata = metadata
  }

  extraConfig: object
  setExtraConfig(extraConfig: object) {
    this.extraConfig = extraConfig
  }

  constructor(name: string, code: string = '', inits?: SpriteInits) {
    super()
    this.name = name
    this.code = code
    this.costumes = []
    this.costumeGens = []
    this.animations = []
    this.animationGens = []
    this.addDisposer(() => {
      this.costumeGens.splice(0).forEach((g) => g.dispose())
      this.animations.splice(0).forEach((a) => a.dispose())
      this.animationGens.splice(0).forEach((g) => g.dispose())
    })
    this.animationBindings = inits?.animationBindings ?? {
      [State.Default]: undefined,
      [State.Die]: undefined,
      [State.Step]: undefined,
      [State.Turn]: undefined,
      [State.Glide]: undefined
    }
    this.heading = inits?.heading ?? 0
    this.x = inits?.x ?? 0
    this.y = inits?.y ?? 0
    this.size = inits?.size ?? 0
    this.rotationStyle = inits?.rotationStyle ?? RotationStyle.Normal
    this.physicsMode = inits?.physicsMode ?? PhysicsMode.NoPhysics
    this.costumeIndex = inits?.costumeIndex ?? 0
    this.visible = inits?.visible ?? false
    this.isDraggable = inits?.isDraggable ?? false
    this.collisionPivot = inits?.collisionPivot ?? { x: 0, y: 0 }
    this.collisionShapeType = inits?.collisionShapeType ?? CollisionShapeType.None
    this.collisionShapeParams = inits?.collisionShapeParams ?? []
    this.id = inits?.id ?? nanoid()
    this.assetMetadata = inits?.assetMetadata ?? null
    this.extraConfig = inits?.extraConfig ?? {}
    return reactive(this) as this
  }

  /**
   * Adjust position & size to fit current project
   * TODO: review the relation between `autoFit` & `Sprite.create` / `asset2Sprite` / `Project addSprite`
   */
  async autoFit() {
    const { defaultCostume, project: project } = this
    if (project == null) throw new Error('`autoFit` should be called after added to a project')
    if (defaultCostume != null) {
      const [mapSize, costumeSize] = await Promise.all([project.stage.getMapSize(), defaultCostume.getSize()])
      let size = this.size
      if (mapSize != null) {
        // ensure the sprite's size no larger than half-of-mapSize
        size = Math.min(mapSize.width / 2 / costumeSize.width, mapSize.height / 2 / costumeSize.height, this.size)
        this.setSize(size)
      }
      // ensure the sprite placed in the center of stage
      this.setX(0)
      this.setY(0)
    }
  }

  /** Create sprite within builder (by user actions) */
  static create(nameBase: string, code?: string, inits?: SpriteInits) {
    return new Sprite(getSpriteName(null, nameBase), code, {
      heading: 90,
      x: 0,
      y: 0,
      size: 1,
      visible: true,
      ...inits
    })
  }

  private source: ConfigFile<RawSpriteConfig> | null = null
  private script: TextSource | null = null

  static async load(
    name: string,
    files: Files,
    { sounds, includeId = true, includeCode = true, includeAssetMetadata = true }: SpriteExportLoadOptions
  ) {
    const pathPrefix = getSpriteAssetPath(name)
    const configFile = files[join(pathPrefix, spriteConfigFileName)]
    if (configFile == null) return null
    const source = await readConfig<RawSpriteConfig>(configFile)
    const {
      builder_id: id,
      builder_assetMetadata: metadata,
      currentCostumeIndex,
      costumes: costumeConfigs,
      costumeSet,
      costumeMPSet,
      fAnimations: animationConfigs,
      mAnimations,
      tAnimations,
      defaultAnimation,
      animBindings,
      x,
      y,
      size,
      visible,
      heading,
      rotationStyle,
      physicsMode,
      costumeIndex,
      isDraggable,
      pivot: legacyPivot,
      collisionPivot,
      collisionShapeType,
      collisionShapeParams,
      ...extraConfig
    } = source.config
    let code = ''
    if (includeCode) {
      const codeFile = files[getSpriteCodeFilePath(name)]
      if (codeFile != null) code = await toText(codeFile)
    }

    const costumes: Costume[] = []
    if (costumeConfigs != null) {
      for (const config of costumeConfigs) {
        const costume = Costume.load(
          config,
          files,
          { basePath: pathPrefix, includeId },
          editorId(configFile, 'costume:' + config.name)
        )
        if (legacyPivot != null) {
          // Apply legacy sprite-level pivot offset to each costume for backward compatibility
          costume.setPivot({
            x: costume.pivot.x + legacyPivot.x,
            y: costume.pivot.y - legacyPivot.y
          })
        }
        costumes.push(costume)
      }
    } else {
      if (costumeSet != null) console.warn(`unsupported field: costumeSet for sprite ${name}`)
      else if (costumeMPSet != null) console.warn(`unsupported field: costumeMPSet for sprite ${name}`)
      else console.warn(`no costume found for sprite: ${name}`)
    }

    const animationCostumeSet = new Set<string>()
    const animations: Animation[] = []
    if (animationConfigs != null) {
      for (const [name, config] of Object.entries(animationConfigs)) {
        const [animation, animationCostumes] = Animation.load(
          name,
          config!,
          costumes,
          { sounds, includeId },
          editorId(configFile, 'animation:' + name)
        )
        animations.push(animation)
        for (const c of animationCostumes) animationCostumeSet.add(c)
      }
    }
    if (mAnimations != null) console.warn(`unsupported field: mAnimations for sprite ${name}`)
    if (tAnimations != null) console.warn(`unsupported field: tAnimations for sprite ${name}`)

    const animationNameToId = (name?: string) =>
      name != null ? animations.find((a) => a.name === name)?.id : undefined

    const sprite = new Sprite(name, code, {
      x,
      y,
      size,
      visible,
      heading,
      rotationStyle,
      physicsMode,
      isDraggable,
      collisionPivot,
      collisionShapeType,
      collisionShapeParams,
      id: includeId ? id ?? editorId(configFile) : undefined,
      costumeIndex: costumeIndex ?? currentCostumeIndex,
      animationBindings: {
        [State.Default]: animationNameToId(defaultAnimation),
        [State.Die]: animationNameToId(animBindings?.[State.Die]),
        [State.Step]: animationNameToId(animBindings?.[State.Step]),
        [State.Turn]: animationNameToId(animBindings?.[State.Turn]),
        [State.Glide]: animationNameToId(animBindings?.[State.Glide])
      },
      assetMetadata: includeAssetMetadata ? metadata : undefined,
      extraConfig
    })
    for (const costume of costumes) {
      // If this costume is included by any animation, exclude it from sprite's costume list
      if (animationCostumeSet.has(costume.name)) continue
      sprite.addCostume(costume, true)
    }
    for (const animation of animations) {
      sprite.addAnimation(animation, true)
    }
    if (includeId && includeAssetMetadata) {
      sprite.source = source.bind(sprite.buildConfig({ sounds }).config)
      if (includeCode) sprite.script = new TextSource(files[getSpriteCodeFilePath(name)], code)
    }
    await sprite.loadGens(files)
    return sprite
  }

  private async loadGens(files: Files) {
    const configFile = files[getSpriteContentGensConfigPath(this.name)]
    if (configFile == null) return
    const { costumeConfigs, animationConfigs } = (await toConfig(configFile)) as RawSpriteContentGensConfig
    const basePath = getSpriteContentGensBasePath(this.name)
    if (costumeConfigs != null) {
      for (const config of costumeConfigs) {
        this.addCostumeGen(CostumeGen.load(config, files, basePath), true)
      }
    }
    if (animationConfigs != null) {
      for (const config of animationConfigs) {
        this.addAnimationGen(AnimationGen.load(config, files, basePath), true)
      }
    }
  }

  static async loadAll(files: Files, options: SpriteExportLoadOptions) {
    const spriteNames = listDirs(files, spriteAssetPath)
    const sprites = (
      await Promise.all(
        spriteNames.map(async (spriteName) => {
          const sprite = await Sprite.load(spriteName, files, options)
          if (sprite == null) console.warn('failed to load sprite:', spriteName)
          return sprite
        })
      )
    ).filter((s) => !!s) as Sprite[]
    return sprites
  }

  clone(preserveId = false) {
    const animations = this.animations.map((animation) => animation.clone(preserveId))
    const animBindings = Object.fromEntries(
      Object.entries(this.animationBindings).map(([state, id]) => [
        state,
        this.animations.find((a) => a.id === id)?.name
      ])
    )
    const animationNameToId = (name?: string) =>
      name != null ? animations.find((a) => a.name === name)?.id : undefined

    const sprite = new Sprite(this.name, this.code, {
      id: preserveId ? this.id : undefined,
      x: this.x,
      y: this.y,
      size: this.size,
      visible: this.visible,
      heading: this.heading,
      rotationStyle: this.rotationStyle,
      physicsMode: this.physicsMode,
      isDraggable: this.isDraggable,
      collisionPivot: this.collisionPivot,
      collisionShapeType: this.collisionShapeType,
      collisionShapeParams: this.collisionShapeParams,
      costumeIndex: this.costumeIndex,
      animationBindings: {
        [State.Default]: animationNameToId(animBindings[State.Default]),
        [State.Die]: animationNameToId(animBindings[State.Die]),
        [State.Step]: animationNameToId(animBindings[State.Step]),
        [State.Turn]: animationNameToId(animBindings[State.Turn]),
        [State.Glide]: animationNameToId(animBindings[State.Glide])
      },
      assetMetadata: this.assetMetadata ?? undefined,
      extraConfig: { ...this.extraConfig }
    })

    for (const costume of this.costumes) {
      sprite.addCostume(costume.clone(preserveId), true)
    }
    for (const animation of animations) {
      sprite.addAnimation(animation, true)
    }
    return sprite
  }

  private buildConfig({ includeId = true, includeAssetMetadata = true, sounds }: SpriteExportLoadOptions) {
    const assetPath = getSpriteAssetPath(this.name)
    const costumeConfigs: RawCostumeConfig[] = []
    const files: Files = {}
    for (const c of this.costumes) {
      const [costumeConfig, costumeFiles] = c.export({ basePath: assetPath, includeId })
      costumeConfigs.push(costumeConfig)
      addFiles(files, costumeFiles)
    }
    const animationConfigs: Record<string, RawAnimationConfig> = Object.create(null)
    for (const a of this.animations) {
      const [animationConfig, animationCostumesConfigs, animationFiles] = a.export(assetPath, { sounds, includeId })
      animationConfigs[a.name] = animationConfig
      costumeConfigs.push(...animationCostumesConfigs)
      addFiles(files, animationFiles)
    }
    const { [State.Default]: defaultAnimationId, ...animBindings } = this.animationBindings
    const defaultAnimationName = this.animations.find((a) => a.id === defaultAnimationId)?.name
    if (defaultAnimationId && defaultAnimationName == null)
      console.warn('default animation', defaultAnimationId, 'not found for sprite:', this.name)
    const animationBindingsNames = Object.entries(animBindings).reduce<Record<string, string | undefined>>(
      (acc, [state, id]) => {
        const name = this.animations.find((a) => a.id === id)?.name
        if (id && name == null) {
          console.warn('animation', id, 'not found for sprite:', this.name)
        }
        acc[state] = name
        return acc
      },
      {}
    )
    const config: RawSpriteConfig = {
      heading: this.heading,
      x: this.x,
      y: this.y,
      size: this.size,
      rotationStyle: this.rotationStyle,
      physicsMode: this.physicsMode,
      costumeIndex: this.costumeIndex,
      visible: this.visible,
      isDraggable: this.isDraggable,
      collisionPivot: this.collisionPivot,
      collisionShapeType: this.collisionShapeType,
      collisionShapeParams: this.collisionShapeParams,
      costumes: costumeConfigs,
      fAnimations: animationConfigs,
      defaultAnimation: defaultAnimationName,
      animBindings: animationBindingsNames,
      ...this.extraConfig
    }
    if (includeId) config.builder_id = this.id
    if (includeAssetMetadata && this.assetMetadata != null) config.builder_assetMetadata = this.assetMetadata
    return { config, files }
  }

  export(
    options: SpriteExportLoadOptions & { includeGens?: boolean; preserveSource?: boolean; requireId?: boolean }
  ): Files {
    const {
      includeCode = true,
      includeGens = false,
      includeId = true,
      includeAssetMetadata = true,
      preserveSource = true,
      requireId = false
    } = options
    const { config, files } = this.buildConfig(options)
    if (includeCode) {
      const path = getSpriteCodeFilePath(this.name)
      const file =
        !preserveSource || this.script == null ? fromText(path, this.code) : this.script.export(path, this.code)
      if (file != null) files[path] = file
    }
    const source = preserveSource && includeId && includeAssetMetadata ? this.source : null
    const file = preserveSource
      ? writeConfig(spriteConfigFileName, config, source, requireId ? this.id : undefined)
      : fromConfig(spriteConfigFileName, config)
    const path = join(getSpriteAssetPath(this.name), spriteConfigFileName)
    addFiles(files, { [path]: rememberId(file, this.id) })
    if (source != null) {
      for (const c of this.costumes) rememberId(file, c.id, 'costume:' + c.name)
      for (const a of this.animations) {
        rememberId(file, a.id, 'animation:' + a.name)
        a.rememberFrameIds(file)
      }
    }
    if (includeGens && (this.costumeGens.length > 0 || this.animationGens.length > 0)) {
      const gensBasePath = getSpriteContentGensBasePath(this.name)
      const costumeGenConfigs = this.costumeGens.map((gen) => {
        const [genConfig, genFiles] = gen.export(gensBasePath, { includeFinishResult: false })
        Object.assign(files, genFiles)
        return genConfig
      })
      const animationGenConfigs = this.animationGens.map((gen) => {
        const [genConfig, genFiles] = gen.export(gensBasePath, { includeFinishResult: false })
        Object.assign(files, genFiles)
        return genConfig
      })
      const gensConfig: RawSpriteContentGensConfig = {
        costumeConfigs: costumeGenConfigs,
        animationConfigs: animationGenConfigs
      }
      files[getSpriteContentGensConfigPath(this.name)] = fromConfig(spriteContentGensConfigFileName, gensConfig)
    }
    return files
  }
}

export enum LeftRight {
  left = 'left',
  right = 'right'
}

export function headingToLeftRight(heading: number): LeftRight {
  heading = normalizeDegree(heading)
  if (heading >= 0) return LeftRight.right
  return LeftRight.left
}

export function leftRightToHeading(leftRight: LeftRight) {
  return leftRight === LeftRight.right ? 90 : -90
}
