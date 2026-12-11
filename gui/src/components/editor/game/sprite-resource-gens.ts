import { isEqual } from 'lodash'
import { computed, shallowReactive, watch } from 'vue'
import { Disposable } from '@/utils/disposable'
import { Cancelled, capture, DefaultException } from '@/utils/exception'
import type { I18n } from '@/utils/i18n'
import { generateSpriteContentSettings, type AnimationSettings, type CostumeSettings } from '@/apis/aigc'
import type { Size } from '@/models/common'
import { type File, type Files, fromConfig, getImageSize, toConfig } from '@/models/common/file'
import { ensureValidAnimationName, ensureValidCostumeName } from '@/models/game/common/asset-name'
import { resourceAnimationName, resourceCostumeName } from '@/models/game/common/resource'
import type { Animation } from '@/models/game/animation'
import { Costume } from '@/models/game/costume'
import { getBoundAnimationStates, getSpriteSettings, type SpriteResourceOwner } from '@/models/game/gen/common'
import { AnimationGen, type FramesConfig } from '@/models/game/gen/animation-gen'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import { SpriteResourceGen, type StoredSpriteResourceGen } from '@/models/game/gen/sprite-resource-gen'
import type { GameProject } from '@/models/game/project'
import { type State, type Sprite } from '@/models/game/sprite'
import type { Action, History } from '../common/history'

const indexPath = 'gen/sprite-resources/index.json'

type ArchivedGen = { index: number; item: SpriteResourceGen }

/** Keeps the reference costume's pivot offset from its image center on the generated resource. */
function alignPivot(resource: Costume | Animation, reference: Costume, rawSize: Size) {
  const size = reference.getSizeFromRaw(rawSize)
  const delta = { x: reference.pivot.x - size.width / 2, y: reference.pivot.y - size.height / 2 }
  if (resource instanceof Costume) resource.setPivot({ x: resource.pivot.x + delta.x, y: resource.pivot.y + delta.y })
  else resource.applyCostumesPivotChange(delta)
}

function ensureUniqueGenName(item: SpriteResourceGen, owner: SpriteResourceOwner) {
  const validName =
    item.gen instanceof CostumeGen
      ? ensureValidCostumeName(item.gen.name, owner)
      : ensureValidAnimationName(item.gen.name, owner)
  if (validName !== item.gen.name) item.gen.setName(validName)
}

export class SpriteResourceGens extends Disposable {
  private readonly allGens = shallowReactive<SpriteResourceGen[]>([])
  private readonly archivedGens = new Set<SpriteResourceGen>()

  constructor(
    private i18n: I18n,
    private project: GameProject
  ) {
    super()
    this.addDisposer(
      watch(
        () => new Set(this.project.sprites.map((sprite) => sprite.id)),
        (spriteIds, previousSpriteIds) => {
          for (const item of this.allGens) {
            if (previousSpriteIds.has(item.spriteId) && !spriteIds.has(item.spriteId)) {
              void item.gen.cancel()
            }
          }
        }
      )
    )
    this.addDisposer(() => this.clear())
  }

  private readonly gensComputed = computed(() => {
    const spriteIds = new Set(this.project.sprites.map((sprite) => sprite.id))
    return this.allGens.filter((item) => spriteIds.has(item.spriteId))
  })

  // Project history can temporarily remove a sprite or replace its instance.
  // Its generations stay available for redo but are only displayed and saved while it belongs to the project.
  get gens() {
    return this.gensComputed.value
  }

  gensFor<T extends typeof CostumeGen | typeof AnimationGen>(sprite: Sprite | null, type: T) {
    return this.allGens.filter(
      (item): item is SpriteResourceGen & { gen: InstanceType<T> } =>
        item.spriteId === sprite?.id && item.gen instanceof type
    )
  }

  private owner(sprite: Sprite): SpriteResourceOwner {
    const project = this.project
    const pending = (type: typeof CostumeGen | typeof AnimationGen) => this.gensFor(sprite, type).map((g) => g.gen)
    return {
      get previewSprite() {
        return project.sprites.find((s) => s.id === sprite.id) ?? sprite
      },
      get costumes() {
        return [...this.previewSprite.costumes, ...pending(CostumeGen)]
      },
      get animations() {
        return [...this.previewSprite.animations, ...pending(AnimationGen)]
      }
    }
  }

  private addGen(gen: CostumeGen | AnimationGen, suggested: boolean, boundStates: State[] = []) {
    const item = new SpriteResourceGen(gen, suggested, boundStates)
    this.allGens.push(item)
    return item
  }

  addCostume(sprite: Sprite, settings?: CostumeSettings) {
    const owner = this.owner(sprite)
    const name = ensureValidCostumeName(settings?.name ?? this.i18n.t(resourceCostumeName) + '1', owner)
    const { artStyle, perspective } = getSpriteSettings(sprite)
    const gen = new CostumeGen(this.i18n, owner, this.project, {
      settings: { artStyle, perspective, ...settings, name },
      referenceCostumeId: sprite.defaultCostume?.id
    })
    return this.addGen(gen, settings != null)
  }

  addAnimation(sprite: Sprite, settings?: AnimationSettings, boundStates: State[] = []) {
    const owner = this.owner(sprite)
    const name = ensureValidAnimationName(settings?.name ?? this.i18n.t(resourceAnimationName) + '1', owner)
    const { artStyle, perspective } = getSpriteSettings(sprite)
    const gen = new AnimationGen(this.i18n, owner, this.project, {
      settings: { artStyle, perspective, ...settings, name },
      referenceCostumeId: sprite.defaultCostume?.id
    })
    return this.addGen(gen, settings != null, boundStates)
  }

  async suggest(sprite: Sprite) {
    try {
      const settings = await generateSpriteContentSettings(
        getSpriteSettings(sprite),
        this.i18n.lang.value,
        this.getSignal()
      )
      if (this.isDisposed) return
      const current = this.project.sprites.find((s) => s.id === sprite.id)
      if (current == null) return
      for (const costume of settings.costumes) this.addCostume(current, costume)
      for (const animation of settings.animations) {
        this.addAnimation(current, animation, getBoundAnimationStates(animation.name, settings.animationBindings))
      }
    } catch (err) {
      if (!this.isDisposed) capture(err, 'Failed to suggest sprite resources')
    }
  }

  private archiveGen(id: string): ArchivedGen | null {
    const index = this.allGens.findIndex((item) => item.id === id)
    if (index === -1) return null
    const [item] = this.allGens.splice(index, 1)
    item.gen.resetFinishState()
    this.archivedGens.add(item)
    return { index, item }
  }

  private restoreGen(archived: ArchivedGen | null) {
    if (archived == null || this.isDisposed || !this.archivedGens.has(archived.item)) return
    const { item, index } = archived
    const sprite = this.project.sprites.find((s) => s.id === item.spriteId)
    if (sprite == null) return
    this.archivedGens.delete(item)
    ensureUniqueGenName(item, this.owner(sprite))
    this.allGens.splice(Math.min(index, this.allGens.length), 0, item)
  }

  async finish(item: SpriteResourceGen, history: History) {
    if (!this.gens.includes(item)) throw new Cancelled('Generation removed')
    if (item.busy) {
      throw new DefaultException({
        en: 'generation is still in progress',
        zh: '生成尚未完成'
      })
    }
    const { id, gen } = item
    const media = gen instanceof CostumeGen ? gen.image : gen.video
    const framesConfig = gen instanceof AnimationGen ? gen.framesConfig : null
    // Keep the same list selection when finish, undo or redo swaps a generation and its resource.
    const resource = gen.result ?? (await gen.finish(id))
    const referenceImage = item.versionReferenceCostume?.img ?? null
    try {
      // Measure outside the history lock so that undo stays available while the image loads.
      const rawSize = referenceImage == null ? null : await getImageSize(referenceImage)
      let archived: ArchivedGen | null = null
      const action: Action = {
        name:
          resource instanceof Costume ? { en: 'Add costume', zh: '添加造型' } : { en: 'Add animation', zh: '添加动画' },
        onUndo: () => this.restoreGen(archived),
        onRedo: () => {
          // Cancel before archiving resets `finishState`, so running frame extraction tasks are also cancelled.
          const current = this.allGens.find((g) => g.id === id)
          void current?.gen.cancel()
          archived = this.archiveGen(id)
        }
      }
      return await history.doAction(
        action,
        () => {
          const reference = item.versionReferenceCostume
          if (reference != null && rawSize != null) alignPivot(resource, reference, rawSize)
          if (resource instanceof Costume) {
            gen.sprite.addCostume(resource)
            gen.sprite.setDefaultCostume(resource.id)
          } else {
            gen.sprite.addAnimation(resource)
            gen.sprite.setAnimationBoundStates(resource.id, item.boundStates, false)
          }
          archived = this.archiveGen(id)
          return resource
        },
        () => this.assertFinishable(item, media, framesConfig, referenceImage)
      )
    } catch (err) {
      if (gen.result === resource) gen.resetFinishState()
      throw err
    }
  }

  private assertFinishable(
    item: SpriteResourceGen,
    media: File | null,
    framesConfig: FramesConfig | null,
    referenceImage: File | null
  ) {
    if (!this.gens.includes(item)) throw new Cancelled('Generation removed')
    const currentMedia = item.gen instanceof CostumeGen ? item.gen.image : item.gen.video
    const currentFrames = item.gen instanceof AnimationGen ? item.gen.framesConfig : null
    if (currentMedia !== media || !isEqual(currentFrames, framesConfig)) {
      throw new DefaultException({
        en: 'generation output changed, review it and try again',
        zh: '生成内容已变化，请查看后重试'
      })
    }
    if ((item.versionReferenceCostume?.img ?? null) !== referenceImage) {
      throw new DefaultException({
        en: 'reference costume changed, try again',
        zh: '参考造型已变化，请重试'
      })
    }
  }

  remove(item: SpriteResourceGen) {
    const index = this.allGens.indexOf(item)
    if (index < 0) return
    this.allGens.splice(index, 1)
    void item.gen.cancel()
    item.dispose()
  }

  clear() {
    this.allGens.splice(0).forEach((item) => item.dispose())
    this.archivedGens.forEach((item) => item.dispose())
    this.archivedGens.clear()
  }

  export(): Files {
    const gens = this.gens
    if (gens.length === 0) return {}
    const files: Files = {}
    const configs = gens.map((item) => {
      const [config, media] = item.export()
      Object.assign(files, media)
      return config
    })
    files[indexPath] = fromConfig('index.json', configs)
    return files
  }

  async load(files: Files) {
    if (this.isDisposed) return
    this.clear()
    const index = files[indexPath]
    if (index == null) return
    let configs: unknown
    try {
      configs = await toConfig(index, this.getSignal())
      if (this.isDisposed) return
      if (!Array.isArray(configs)) throw new Error('Invalid sprite resource generations index')
    } catch (err) {
      if (this.isDisposed) return
      capture(err, 'Failed to load sprite resource generations')
      return
    }
    for (const config of configs) {
      try {
        const stored = config as StoredSpriteResourceGen
        const sprite = this.project.sprites.find((s) => s.id === stored.spriteId)
        if (sprite == null) continue
        const owner = this.owner(sprite)
        const item = SpriteResourceGen.load(this.i18n, owner, this.project, stored, files)
        ensureUniqueGenName(item, owner)
        this.allGens.push(item)
      } catch (err) {
        capture(err, 'Failed to load sprite resource generation')
      }
    }
  }
}
