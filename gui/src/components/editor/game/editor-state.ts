import { isEqual } from 'lodash'
import { ref, shallowRef, watch } from 'vue'
import { shiftPath, type IScopedRouter, type PathSegments } from '@/utils/route'
import { Disposable } from '@/utils/disposable'
import type { LocaleMessage } from '@/utils/i18n'
import type { ResourceModel } from '@/models/game/common/resource'
import type { GameProject } from '@/models/game/project'
import { Stage } from '@/models/game/stage'
import { Sprite } from '@/models/game/sprite'
import { Sound } from '@/models/game/sound'
import { Backdrop } from '@/models/game/backdrop'
import { isWidget } from '@/models/game/widget'
import { Costume } from '@/models/game/costume'
import { Animation } from '@/models/game/animation'
import type { SignedIn } from '@/stores/user'
import { StageEditorState, type Selected as StageEditorSelected } from './stage/StageEditor.vue'
import { SpriteEditorState, type Selected as SpriteEditorSelected } from './sprite/SpriteEditor.vue'
import { Runtime } from './runtime'
import { createEditorFlush } from '../common/flush'
import type { CloudEditorState, IEditorState } from '../common/EditorStateProvider.vue'
import { CloudEditing, EditingMode, type Editing } from '../common/editing'
import type { History } from '../common/history'
import { AIDescriptionUpdater } from './ai-description-updater'
import { ThumbnailUpdater } from './thumbnail-updater'
import { GenState } from './gen'

export type SelectedType = 'stage' | 'sprite'

export type Selected =
  | {
      type: 'stage'
      stageSelected: StageEditorSelected
    }
  | {
      type: 'sprite'
      sprite: Sprite | null
      spriteSelected: SpriteEditorSelected | null
    }

export enum EditMode {
  Default = 'default',
  Map = 'map',
  Simple = 'simple'
}

export type CloudGameEditorState = CloudEditorState<GameProject> & Pick<GameEditorState, 'aiDescriptionUpdater'>

export class GameEditorState<E extends Editing = Editing> extends Disposable implements IEditorState {
  readonly aiDescriptionUpdater: AIDescriptionUpdater
  readonly thumbnailUpdater: ThumbnailUpdater
  readonly export: IEditorState['export']
  readonly flushEdits: () => Promise<void>
  readonly flushSaving: () => Promise<void>

  isCloudEditor(): this is this & CloudGameEditorState {
    return this.cloudProject != null && this.editing.mode === EditingMode.AutoSave
  }

  get cloudProject() {
    return this.editing instanceof CloudEditing && this.editing.project === this.project
      ? this.editing.cloudProject
      : null
  }

  constructor(
    readonly project: GameProject,
    readonly editing: E,
    readonly history: History,
    signedIn: Pick<SignedIn, 'username'>,
    /**
     * Shared generation runtime state. Pass the parent editor's `genState` when isolating history on a preview project
     * (e.g. inside `SpriteGen`) so background generation tasks survive modal collapse and stay owned by the parent.
     */
    genState?: GenState
  ) {
    super()
    this.aiDescriptionUpdater = new AIDescriptionUpdater(project, editing)
    this.addDisposable(this.aiDescriptionUpdater)
    this.thumbnailUpdater = new ThumbnailUpdater(project)
    this.addDisposable(this.thumbnailUpdater)
    const flush = createEditorFlush(editing, () => this.thumbnailUpdater.flush(), project)
    this.export = async () => {
      await this.aiDescriptionUpdater.flush()
      return flush.export()
    }
    this.flushEdits = flush.flushEdits
    this.flushSaving = flush.flushSaving
    this.addDisposable((this.runtime = new Runtime(project)))
    if (genState != null) {
      this.genState = genState
    } else {
      this.genState = new GenState(project, signedIn)
      this.addDisposable(this.genState)
    }
    this.addDisposable(
      (this.stageState = new StageEditorState(
        () => project.stage,
        () => project.sounds
      ))
    )

    this.addDisposer(() => this.spriteState?.dispose())

    this.addDisposer(
      watch(
        () => this.selected,
        (selected) => {
          if (selected.type === 'sprite' && selected.sprite == null && this.project.sprites.length > 0) {
            this.select({ type: 'sprite', id: this.project.sprites[0].id })
          }
        },
        { immediate: true }
      )
    )
  }

  runtime: Runtime
  readonly genState: GenState
  stageState: StageEditorState
  spriteState: SpriteEditorState | null = null

  private apiWhitelistRef = shallowRef<string[] | null>(null)
  /** API filter set by the lesson program. `null` applies no lesson filter, and `[]` allows no APIs. */
  get apiWhitelist() {
    return this.apiWhitelistRef.value
  }
  setAPIWhitelist(apis: string[] | null) {
    this.apiWhitelistRef.value = apis
  }

  private rulerEnabledRef = ref(false)
  /** Whether the lesson program allows learners to use the ruler in the preview. */
  get rulerEnabled() {
    return this.rulerEnabledRef.value
  }
  setRulerEnabled(enabled: boolean) {
    this.rulerEnabledRef.value = enabled
  }

  private selectedEditModeRef = ref<EditMode>(EditMode.Default)
  private selectedTypeRef = ref<SelectedType>('sprite')
  private selectedSpriteIdRef = ref<string | null>(null)

  get selectedEditMode() {
    return this.selectedEditModeRef.value
  }

  get codeReadOnly() {
    return this.selectedEditMode === EditMode.Simple && this.runtime.running.mode === 'debug'
  }

  get codeReadOnlyReason(): LocaleMessage {
    return {
      en: 'Stop the run before editing code',
      zh: '请先停止运行，再修改代码'
    }
  }

  get selectedSprite() {
    if (this.selectedTypeRef.value !== 'sprite') return null
    return this.project.sprites.find((s) => s.id === this.selectedSpriteIdRef.value) ?? null
  }

  get selectedCostume() {
    if (this.selectedTypeRef.value !== 'sprite' || this.spriteState == null) return null
    return this.spriteState.selectedCostume
  }

  get selectedAnimation() {
    if (this.selectedTypeRef.value !== 'sprite' || this.spriteState == null) return null
    return this.spriteState.selectedAnimation
  }

  get selectedWidget() {
    if (this.selectedTypeRef.value !== 'stage') return null
    return this.stageState.selectedWidget
  }

  get selectedBackdrop() {
    if (this.selectedTypeRef.value !== 'stage') return null
    return this.stageState.selectedBackdrop
  }

  /** The current selection */
  get selected(): Selected {
    switch (this.selectedTypeRef.value) {
      case 'stage':
        return { type: 'stage', stageSelected: this.stageState.selected }
      case 'sprite': {
        const sprite = this.selectedSprite
        if (sprite == null || this.spriteState == null) return { type: 'sprite', sprite: null, spriteSelected: null }
        return { type: 'sprite', sprite, spriteSelected: this.spriteState.selected }
      }
      default:
        throw new Error(`Unknown selected type: ${this.selectedTypeRef.value}`)
    }
  }

  selectEditMode(editMode: EditMode) {
    this.selectedEditModeRef.value = editMode
  }

  select(target: { type: 'stage' } | { type: 'sprite'; id?: string | null }) {
    switch (target.type) {
      case 'stage':
        this.selectedTypeRef.value = 'stage'
        break
      case 'sprite':
        this.selectedTypeRef.value = 'sprite'
        if (target.id != null && target.id !== this.selectedSpriteIdRef.value) {
          let prevSelected: SpriteEditorSelected | undefined
          if (this.spriteState != null) {
            prevSelected = this.spriteState?.selected
            this.spriteState.dispose()
          }
          this.selectedSpriteIdRef.value = target.id
          if (this.selectedSprite == null) {
            this.spriteState = null
            return
          }
          const getSprite = () => this.project.sprites.find((s) => s.id === target.id) ?? null
          this.spriteState = new SpriteEditorState(getSprite, prevSelected)
        }
        break
      default:
        throw new Error(`Unknown target type: ${(target as any).type}`)
    }
  }

  selectByName(target: { type: 'stage' } | { type: 'sprite'; name?: string | null }) {
    switch (target.type) {
      case 'stage':
        this.select({ type: 'stage' })
        break
      case 'sprite': {
        const id = this.project.sprites.find((s) => s.name === target.name)?.id ?? null
        this.select({ type: 'sprite', id })
        break
      }
      default:
        throw new Error(`Unknown target type: ${(target as any).type}`)
    }
  }

  selectSprite(spriteId: string) {
    this.select({ type: 'sprite', id: spriteId })
  }

  selectSound(soundId: string) {
    this.select({ type: 'stage' })
    this.stageState.selectSound(soundId)
  }

  selectWidget(widgetId: string) {
    this.select({ type: 'stage' })
    this.stageState.selectWidget(widgetId)
  }

  selectBackdrop(backdropId: string) {
    this.select({ type: 'stage' })
    this.stageState.selectBackdrop(backdropId)
  }

  selectCostume(spriteId: string, costumeId: string) {
    this.select({ type: 'sprite', id: spriteId })
    if (this.spriteState == null) throw new Error('Sprite state expected')
    this.spriteState.selectCostume(costumeId)
  }

  selectAnimation(spriteId: string, animationId: string) {
    this.select({ type: 'sprite', id: spriteId })
    if (this.spriteState == null) throw new Error('Sprite state expected')
    this.spriteState.selectAnimation(animationId)
  }

  selectResource(resource: ResourceModel) {
    if (resource instanceof Sprite) return this.select({ type: 'sprite', id: resource.id })
    if (resource instanceof Sound) return this.selectSound(resource.id)
    if (resource instanceof Stage) return this.select({ type: 'stage' })
    if (resource instanceof Backdrop) return this.selectBackdrop(resource.id)
    if (isWidget(resource)) return this.selectWidget(resource.id)
    if (resource instanceof Costume) {
      if (!(resource.parent instanceof Sprite)) throw new Error('Expect costume in a sprite')
      return this.selectCostume(resource.parent.id, resource.id)
    }
    if (resource instanceof Animation) {
      if (resource.sprite == null) throw new Error('Expect animation in a sprite')
      return this.selectAnimation(resource.sprite.id, resource.id)
    }
  }

  /** Select a target by route path. Throws if the path is not recognized. */
  selectByRoute(path: PathSegments) {
    let [segment, extra] = shiftPath(path)

    switch (segment) {
      // Temporarily retain `sounds` and `stage` routes for `map` mode.
      // Although this deviates from the plan (where `map` mode only supports `sprites`),
      // it is done to minimize the complexity of handling additional route redirects.
      // For instance, navigating from `sounds` to `map` might otherwise cause the history stack to shift from
      // `map/sounds` to `map/sprites/default/code`, increasing the cost of stack maintenance.
      case EditMode.Map:
        this.selectEditMode(EditMode.Map)
        break
      case EditMode.Simple:
        this.selectEditMode(EditMode.Simple)
        break
      default:
        this.selectEditMode(EditMode.Default)
        break
    }

    if (this.selectedEditMode !== EditMode.Default) {
      ;[segment, extra] = shiftPath(extra)
    }

    if (this.selectedEditMode === EditMode.Simple && segment !== 'sprites') {
      this.selectByName({ type: 'sprite' })
      this.spriteState?.select('code')
      return
    }

    switch (segment) {
      case 'stage':
        this.select({ type: 'stage' })
        this.stageState.selectByRoute(extra)
        return
      // Backward compat: old top-level `sounds/…` routes → `stage/sounds/…`
      case 'sounds':
        this.select({ type: 'stage' })
        this.stageState.selectByRoute(['sounds', ...extra])
        return
      case 'sprites':
      default: {
        const [spriteName, inSpriteRoute] = shiftPath(extra)
        this.selectByName({ type: 'sprite', name: spriteName })
        this.spriteState?.selectByRoute(inSpriteRoute)
        return
      }
    }
  }

  private getRoute(): PathSegments {
    const pathSegments = []
    const selected = this.selected
    const editMode = this.selectedEditMode

    if (editMode !== EditMode.Default) {
      pathSegments.push(editMode)
    }

    switch (selected.type) {
      case 'stage':
        pathSegments.push('stage', ...this.stageState.getRoute())
        break
      case 'sprite': {
        const sprite = selected.sprite
        pathSegments.push('sprites')
        if (sprite != null && this.spriteState != null) {
          pathSegments.push(sprite.name, ...this.spriteState.getRoute())
        }
        break
      }
    }

    return pathSegments
  }

  syncWithRouter(router: IScopedRouter) {
    // Sync from router to selected state
    this.addDisposer(watch(router.currentPath, (currentPath) => this.selectByRoute(currentPath), { immediate: true }))

    // Sync from selected state to router
    this.addDisposer(
      watch(
        () => [this.selected, this.selectedEditMode],
        (_, __, onCleanup) => {
          // Avoid cancelling a pending navigation when the selection already matches the current path.
          const path = this.getRoute()
          if (!isEqual(path, router.currentPath.value)) void router.push(path)
          onCleanup(
            watch(
              () => this.getRoute(),
              // If route changes without `selected` changing, replace current route
              () => router.push(this.getRoute(), { replace: true })
            )
          )
        },
        { immediate: true }
      )
    )
  }
}
