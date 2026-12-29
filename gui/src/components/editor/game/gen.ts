import { effectScope, shallowReactive, watch } from 'vue'
import { Disposable, mergeSignals } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { toPng } from '@/utils/img'
import { stripExt } from '@/utils/path'
import { adaptImg } from '@/utils/spx'
import { AssetType } from '@/apis/asset'
import {
  createTask,
  isTerminalTaskStatus,
  subscribeTaskEvents,
  TaskEventType,
  TaskType,
  type AnimationSettings,
  type CostumeSettings,
  type Task as TaskData,
  type TaskEvent,
  type TaskResult
} from '@/apis/aigc'
import { createFileWithUniversalUrl, saveFile } from '@/models/common/cloud'
import { fromBlob, getImageSize, toNativeFile, type File } from '@/models/common/file'
import type { AssetGenModel } from '@/models/game/common/asset'
import { Backdrop } from '@/models/game/backdrop'
import type { GameProject } from '@/models/game/project'
import type { Sprite } from '@/models/game/sprite'
import { Costume } from '@/models/game/costume'
import { Animation } from '@/models/game/animation'
import type { SpriteGen } from '@/models/game/gen/sprite-gen'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { CostumeGen, type CostumeGenSubmitInput } from '@/models/game/gen/costume-gen'
import {
  AnimationGen,
  getFramesDuration,
  type AnimationGenSubmitInput,
  type FramesConfig
} from '@/models/game/gen/animation-gen'
import { toImageEditPoints, type ImageEditSubmitInput, type ImageEditVersion } from '@/models/game/gen/image-edit'
import { GenVersions } from '@/models/game/gen/versions'
import {
  applyTaskEvent,
  cancelTaskBestEffort,
  initialPhaseState,
  isTaskInaccessible,
  Phase,
  reportTaskProgress,
  resolveTerminalTask,
  runWithSignal,
  Task,
  TaskException,
  TaskInaccessibleException,
  type PhaseState
} from '@/models/game/gen/common'
import {
  prepareReferenceImageForAigc,
  resolveReferenceCostume,
  type ReferenceImageSelection,
  validateAnimationReferenceImage,
  validateReferenceImage
} from '@/models/game/gen/reference-image'
import type { SignedIn } from '@/stores/user'

export type GenPos = { x: number; y: number }
export type GenPosProvider<T extends AssetType> = (gen: AssetGenModel<T>) => Promise<GenPos | null>
type GenCommitRunner = (
  commit: () => void,
  /** Precondition to check under the history lock, before recording the action. */
  validate?: () => void
) => void | Promise<void>

const runImmediately: GenCommitRunner = (commit, validate) => {
  validate?.()
  commit()
}

/** Prefixed, as a costume finished from a generation keeps the generation's id. */
function editStartKey(targetId: string) {
  return `edit:${targetId}`
}

function editTaskId(target: Costume | Backdrop) {
  return target.edit?.current?.taskId ?? null
}

function abortController(target: { controller: AbortController | null }, reason: Cancelled) {
  target.controller?.abort(reason)
  target.controller = null
}

function normalizePhaseState<R>(state: PhaseState<R>): PhaseState<R> {
  return state.status === 'failed' && state.error instanceof Cancelled ? initialPhaseState : state
}

function isTerminalTaskError(err: unknown) {
  return err instanceof TaskException || err instanceof Cancelled || err instanceof TaskInaccessibleException
}

type GenTaskEntry<R> = {
  taskId: string
  phase: Phase<R>
  terminal: boolean
  controller: AbortController | null
}

/**
 * Editor-scoped reactive store mapping `taskId` to its runtime `Phase<R>`.
 * Keeps task progress and media results out of History-managed models so Undo/Redo and
 * version switching read results immediately without mutating exported files.
 */
class GenTaskStore<T extends TaskType, R> {
  private entries = shallowReactive(new Map<string, GenTaskEntry<R>>())

  constructor(
    private type: T,
    readonly actionName: LocaleMessage,
    private extractResult: (result: TaskResult<T>) => R
  ) {}

  getState(taskId: string): PhaseState<R> {
    return this.entries.get(taskId)?.phase.state ?? initialPhaseState
  }

  /** Registers a newly created task and starts streaming its events in the background. */
  register(data: TaskData<T>): Promise<R> {
    const previous = this.entries.get(data.id)
    if (previous != null) abortController(previous, new Cancelled('task replaced'))

    const controller = new AbortController()
    const entry: GenTaskEntry<R> = {
      taskId: data.id,
      phase: new Phase(this.actionName),
      terminal: false,
      controller
    }
    this.entries.set(data.id, entry)
    return this.streamKnownTask(entry, { ...data }, controller.signal)
  }

  /** Ensures `taskId` is tracked; probes the server silently on cold load without flashing `running`. */
  ensure(taskId: string) {
    if (this.entries.has(taskId)) return
    const controller = new AbortController()
    const entry: GenTaskEntry<R> = {
      taskId,
      phase: new Phase(this.actionName),
      terminal: false,
      controller
    }
    this.entries.set(taskId, entry)
    void this.probeTask(entry, controller.signal)
  }

  retryProbe(taskId: string) {
    const entry = this.entries.get(taskId)
    if (entry?.phase.state.status !== 'failed' || entry.terminal) return
    this.entries.delete(taskId)
    this.ensure(taskId)
  }

  /** A newly created task is registered by its owner after the history commit. */
  sync(activeTaskIds: Set<string>, pendingTaskIds: Set<string>) {
    for (const taskId of activeTaskIds) {
      if (!pendingTaskIds.has(taskId)) this.ensure(taskId)
    }
    for (const [taskId, entry] of this.entries) {
      if (!activeTaskIds.has(taskId) && !entry.terminal) {
        abortController(entry, new Cancelled('task released'))
        this.entries.delete(taskId)
      }
    }
  }

  cancelRunning(taskId: string | null) {
    if (taskId != null && this.getState(taskId).status === 'running') void this.cancel(taskId)
  }

  /** Cancels a non-terminal task on the server and drops its local entry so a later undo re-probes true state. */
  async cancel(taskId: string) {
    const entry = this.entries.get(taskId)
    if (entry?.terminal) return
    if (entry != null) {
      abortController(entry, new Cancelled('task cancelled'))
      this.entries.delete(taskId)
    }
    await cancelTaskBestEffort(taskId)
  }

  clear() {
    const reason = new Cancelled('task cache cleared')
    for (const entry of this.entries.values()) {
      abortController(entry, reason)
    }
    this.entries.clear()
  }

  private async nextEvent(iterator: AsyncIterator<TaskEvent>, taskId: string, signal: AbortSignal) {
    try {
      return await runWithSignal(signal, () => iterator.next())
    } catch (err) {
      if (isTaskInaccessible(err)) throw new TaskInaccessibleException(taskId)
      throw err
    }
  }

  private recordTaskError(entry: GenTaskEntry<R>, err: unknown) {
    entry.terminal = isTerminalTaskError(err)
    entry.controller = null
  }

  private async streamFromIterator(
    entry: GenTaskEntry<R>,
    data: TaskData<T>,
    iterator: AsyncIterator<TaskEvent>,
    signal: AbortSignal
  ): Promise<R> {
    try {
      const result = await entry.phase.run(async (reporter) => {
        if (!isTerminalTaskStatus(data.status)) {
          reportTaskProgress(this.type, data.createdAt, reporter, signal)
          while (!isTerminalTaskStatus(data.status)) {
            const next = await this.nextEvent(iterator, entry.taskId, signal)
            if (next.done) break
            applyTaskEvent(data, next.value)
          }
        }
        reporter.report(1)
        return this.extractResult(resolveTerminalTask(data))
      })
      entry.terminal = true
      entry.controller = null
      return result
    } catch (err) {
      if (!signal.aborted) this.recordTaskError(entry, err)
      throw err
    } finally {
      await iterator.return?.(undefined).catch(() => {})
    }
  }

  private streamKnownTask(entry: GenTaskEntry<R>, data: TaskData<T>, signal: AbortSignal): Promise<R> {
    const iterator = subscribeTaskEvents(entry.taskId, signal)[Symbol.asyncIterator]()
    return this.streamFromIterator(entry, data, iterator, signal)
  }

  private async probeTask(entry: GenTaskEntry<R>, signal: AbortSignal): Promise<void> {
    const iterator = subscribeTaskEvents(entry.taskId, signal)[Symbol.asyncIterator]()
    let handedOff = false
    try {
      const first = await this.nextEvent(iterator, entry.taskId, signal)
      if (first.done || first.value.type !== TaskEventType.Snapshot) {
        throw new Error(`expected initial snapshot for task ${entry.taskId}`)
      }
      const data: TaskData<T> = { ...(first.value.data as TaskData<T>) }
      if (isTerminalTaskStatus(data.status)) {
        entry.phase.setResult(this.extractResult(resolveTerminalTask(data)))
        entry.terminal = true
        entry.controller = null
        return
      }
      handedOff = true
      await this.streamFromIterator(entry, data, iterator, signal)
    } catch (err) {
      if (handedOff || signal.aborted) return
      entry.phase.fail(err)
      this.recordTaskError(entry, err)
    } finally {
      if (!handedOff) await iterator.return?.(undefined).catch(() => {})
    }
  }
}

type StartEntry = {
  phase: Phase<unknown>
  controller: AbortController | null
  pendingTaskId: string | null
}

type FinishEntry = {
  phase: Phase<Costume | Animation>
  extractTask: Task<TaskType.ExtractVideoFrames> | null
}

type ActiveProjectGens = {
  activeGenIds: Set<string>
  costumeTaskIds: Set<string>
  animationTaskIds: Set<string>
  costumeEditTaskIds: Set<string>
  backdropEditTaskIds: Set<string>
}

function collectEdits(targets: readonly (Costume | Backdrop)[], activeGenIds: Set<string>, taskIds: Set<string>) {
  for (const target of targets) {
    activeGenIds.add(editStartKey(target.id))
    // A retry can depend on any earlier draft.
    for (const version of target.edit?.items ?? []) taskIds.add(version.taskId)
  }
}

const generateCostumeActionName = { en: 'generate costume image', zh: '生成造型图片' }
const generateVideoActionName = { en: 'generate animation video', zh: '生成动画视频' }
const editCostumeActionName = { en: 'edit costume image', zh: '编辑造型图片' }
const editBackdropActionName = { en: 'edit backdrop image', zh: '编辑背景图片' }
const applyCostumeActionName = { en: 'apply costume', zh: '采用造型' }
const applyBackdropActionName = { en: 'apply backdrop', zh: '采用背景' }

/** Adapts an edited image so the costume or backdrop keeps its display size and alignment on stage. */
async function prepareAppliedImage(target: Costume | Backdrop, image: File) {
  const img = await adaptImg(image)
  const [sourceSize, rawSize] = await Promise.all([target.getSize(), getImageSize(img)])
  // A dimensionless SVG has no display size to keep, so treat the result like a newly added image.
  if (sourceSize.width === 0 || sourceSize.height === 0) {
    return { img, bitmapResolution: 2, pivot: { x: rawSize.width / 4, y: rawSize.height / 4 } }
  }
  const original = await target.getRawSize()
  // spx requires an integer bitmapResolution. Rounding it would change the display size.
  const bitmapResolution = rawSize.width / sourceSize.width
  if (
    Number.isInteger(bitmapResolution) &&
    bitmapResolution > 0 &&
    rawSize.width * original.height === rawSize.height * original.width
  ) {
    return { img, bitmapResolution, pivot: target.pivot }
  }

  const size = { width: Math.max(1, Math.round(original.width)), height: Math.max(1, Math.round(original.height)) }
  const png = await toPng(await toNativeFile(img), size, target instanceof Costume ? 'contain' : 'cover')
  const fitted = fromBlob(`${stripExt(img.name)}.png`, png)
  fitted.meta.imgSize = size
  return { img: fitted, bitmapResolution: target.bitmapResolution, pivot: target.pivot }
}

async function uploadCostumeReferenceImage(
  sprite: Sprite | null,
  selection: ReferenceImageSelection,
  signal: AbortSignal
) {
  const file =
    selection?.type === 'local-image' ? selection.file : resolveReferenceCostume(sprite, selection)?.img ?? null
  if (file == null) return null
  const prepared = await prepareReferenceImageForAigc(file, signal)
  signal.throwIfAborted()
  return saveFile(prepared, { signal })
}

async function uploadAnimationReferenceImage(
  sprite: Sprite | null,
  selection: ReferenceImageSelection,
  signal: AbortSignal
) {
  const image = selection?.type === 'local-image' ? selection.file : resolveReferenceCostume(sprite, selection)?.img
  if (image == null) throw new Error('reference image or costume expected')
  const prepared = await prepareReferenceImageForAigc(image, signal)
  signal.throwIfAborted()
  await validateAnimationReferenceImage(prepared)
  signal.throwIfAborted()
  return saveFile(prepared, { signal })
}

async function createAnimationFromFrames(name: string, frameUrls: string[], durationInMs: number, id?: string) {
  const frameImgs = frameUrls.map((url) => createFileWithUniversalUrl(url))
  const costumes = await Promise.all(
    frameImgs.map(async (img, i) => {
      const costumeName = `${name}_frame_${i + 1}`
      const costume = await Costume.create(costumeName, img)
      await costume.autoFit()
      return costume
    })
  )
  return Animation.create(name, costumes, {
    id,
    duration: durationInMs / 1000
  })
}

export class GenState extends Disposable {
  private costumeTasks = new GenTaskStore(TaskType.GenerateCostume, generateCostumeActionName, ({ imageUrls }) => {
    if (imageUrls.length < 1) throw new Error('no costume image generated')
    return createFileWithUniversalUrl(imageUrls[0])
  })
  private animationTasks = new GenTaskStore(TaskType.GenerateAnimationVideo, generateVideoActionName, ({ videoUrl }) =>
    createFileWithUniversalUrl(videoUrl)
  )
  private costumeEditTasks = new GenTaskStore(TaskType.EditCostume, editCostumeActionName, ({ imageUrl }) =>
    createFileWithUniversalUrl(imageUrl)
  )
  private backdropEditTasks = new GenTaskStore(TaskType.EditBackdrop, editBackdropActionName, ({ imageUrl }) =>
    createFileWithUniversalUrl(imageUrl)
  )
  private startingMap = shallowReactive(new Map<string, StartEntry>())
  private finishingMap = shallowReactive(new Map<string, FinishEntry>())
  /** Keyed by the applied draft's task id, so a failure shows only while that draft is viewed. */
  private applyingMap = shallowReactive(new Map<string, Phase<void>>())

  constructor(
    private project: GameProject,
    signedIn?: Pick<SignedIn, 'username'>
  ) {
    super()

    const scope = effectScope(true)
    scope.run(() => {
      watch(
        () => this.collectActiveGens(),
        (active) => this.syncActiveGens(active),
        { immediate: true }
      )
      if (signedIn != null) {
        watch(
          () => signedIn.username,
          () => {
            this.resetRuntimeState()
            this.syncActiveGens(this.collectActiveGens())
          }
        )
      }
    })

    this.addDisposer(() => {
      scope.stop()
      this.resetRuntimeState()
      this.genPosProviderMap.clear()
    })
  }

  private collectActiveGens(): ActiveProjectGens {
    const activeGenIds = new Set<string>()
    const costumeTaskIds = new Set<string>()
    const animationTaskIds = new Set<string>()
    const costumeEditTaskIds = new Set<string>()
    const backdropEditTaskIds = new Set<string>()

    const recordCostume = (gen: CostumeGen) => {
      activeGenIds.add(gen.id)
      if (gen.currentTaskId != null) costumeTaskIds.add(gen.currentTaskId)
    }
    const recordAnimation = (gen: AnimationGen) => {
      activeGenIds.add(gen.id)
      if (gen.currentTaskId != null) animationTaskIds.add(gen.currentTaskId)
    }

    for (const sprite of this.project.sprites) {
      for (const gen of sprite.costumeGens) recordCostume(gen)
      for (const gen of sprite.animationGens) recordAnimation(gen)
      collectEdits(sprite.costumes, activeGenIds, costumeEditTaskIds)
    }
    for (const spriteGen of this.project.spriteGens) {
      for (const gen of spriteGen.costumes) recordCostume(gen)
      for (const gen of spriteGen.animations) recordAnimation(gen)
    }
    collectEdits(this.project.stage.backdrops, activeGenIds, backdropEditTaskIds)

    return { activeGenIds, costumeTaskIds, animationTaskIds, costumeEditTaskIds, backdropEditTaskIds }
  }

  private syncActiveGens({
    activeGenIds,
    costumeTaskIds,
    animationTaskIds,
    costumeEditTaskIds,
    backdropEditTaskIds
  }: ActiveProjectGens) {
    const pendingTaskIds = new Set<string>()
    for (const [genId, entry] of this.startingMap) {
      if (!activeGenIds.has(genId)) {
        abortController(entry, new Cancelled('generation removed'))
        this.startingMap.delete(genId)
      } else if (entry.pendingTaskId != null) {
        pendingTaskIds.add(entry.pendingTaskId)
      }
    }
    for (const genId of this.finishingMap.keys()) {
      if (!activeGenIds.has(genId)) this.clearFinish(genId)
    }
    for (const taskId of this.applyingMap.keys()) {
      if (!costumeEditTaskIds.has(taskId) && !backdropEditTaskIds.has(taskId)) this.applyingMap.delete(taskId)
    }

    this.costumeTasks.sync(costumeTaskIds, pendingTaskIds)
    this.animationTasks.sync(animationTaskIds, pendingTaskIds)
    this.costumeEditTasks.sync(costumeEditTaskIds, pendingTaskIds)
    this.backdropEditTasks.sync(backdropEditTaskIds, pendingTaskIds)
  }

  private resetRuntimeState() {
    const reason = new Cancelled('gen state reset')
    for (const entry of this.startingMap.values()) {
      abortController(entry, reason)
    }
    this.startingMap.clear()
    for (const entry of this.finishingMap.values()) {
      entry.extractTask?.dispose()
    }
    this.finishingMap.clear()
    this.applyingMap.clear()
    this.costumeTasks.clear()
    this.animationTasks.clear()
    this.costumeEditTasks.clear()
    this.backdropEditTasks.clear()
  }

  private getTaskState(gen: CostumeGen | AnimationGen): PhaseState<File> {
    if (gen.currentTaskId == null) return initialPhaseState
    return gen instanceof CostumeGen
      ? this.costumeTasks.getState(gen.currentTaskId)
      : this.animationTasks.getState(gen.currentTaskId)
  }

  private isStartFailed(gen: CostumeGen | AnimationGen) {
    const state = this.startingMap.get(gen.id)?.phase.state
    return state?.status === 'failed' && !(state.error instanceof Cancelled)
  }

  getGenerateState(gen: CostumeGen | AnimationGen): PhaseState<File> {
    const startState = this.startingMap.get(gen.id)?.phase.state
    if (startState != null) {
      if (startState.status === 'running') return startState
      if (startState.status === 'failed' && !(startState.error instanceof Cancelled)) return startState
    }
    return normalizePhaseState(this.getTaskState(gen))
  }

  getMedia(gen: CostumeGen | AnimationGen): File | null {
    const state = this.getGenerateState(gen)
    return state.status === 'finished' ? state.result : null
  }

  getFinishState(gen: CostumeGen): PhaseState<Costume>
  getFinishState(gen: AnimationGen): PhaseState<Animation>
  getFinishState(gen: CostumeGen | AnimationGen): PhaseState<Costume | Animation>
  getFinishState(gen: CostumeGen | AnimationGen): PhaseState<Costume | Animation> {
    const entry = this.finishingMap.get(gen.id)
    if (entry != null) return normalizePhaseState(entry.phase.state)
    if (gen.result != null) return { status: 'finished', result: gen.result }
    return initialPhaseState
  }

  isBusy(gen: CostumeGen | AnimationGen) {
    return this.getGenerateState(gen).status === 'running' || this.getFinishState(gen).status === 'running'
  }

  canGoPreviousVersion(gen: CostumeGen | AnimationGen) {
    if (this.isBusy(gen)) return false
    return this.isStartFailed(gen) ? gen.versionIndex >= 0 : gen.versionIndex > 0
  }

  private clearTransientState(gen: CostumeGen | AnimationGen) {
    const start = this.startingMap.get(gen.id)
    if (start != null) {
      abortController(start, new Cancelled('task cancelled'))
      this.startingMap.delete(gen.id)
    }
    this.resetFinishState(gen)
  }

  previousVersion(gen: CostumeGen | AnimationGen) {
    if (!this.canGoPreviousVersion(gen)) return
    if (this.isStartFailed(gen) && gen.currentVersion != null) {
      this.startingMap.delete(gen.id)
      return
    }
    if (gen.previousVersion() != null) this.clearTransientState(gen)
  }

  nextVersion(gen: CostumeGen | AnimationGen) {
    if (this.isBusy(gen)) return
    if (gen.nextVersion() != null) this.clearTransientState(gen)
  }

  discard(gen: CostumeGen | AnimationGen) {
    if (this.isBusy(gen)) return
    if (gen.discard() == null) return
    this.clearTransientState(gen)
  }

  private clearFinish(genId: string) {
    const entry = this.finishingMap.get(genId)
    if (entry == null) return
    void entry.extractTask?.tryCancel()
    entry.extractTask?.dispose()
    this.finishingMap.delete(genId)
  }

  resetFinishState(gen: CostumeGen | AnimationGen) {
    this.clearFinish(gen.id)
    gen.setResult(null)
  }

  private replaceStart(key: string) {
    const prevStart = this.startingMap.get(key)
    if (prevStart != null) {
      abortController(prevStart, new Cancelled('task replaced'))
      this.startingMap.delete(key)
    }
    const prevFinish = this.finishingMap.get(key)
    if (prevFinish != null && prevFinish.phase.state.status !== 'running') {
      prevFinish.extractTask?.dispose()
      this.finishingMap.delete(key)
    }
  }

  private async runStartTask<
    T extends TaskType.GenerateCostume | TaskType.GenerateAnimationVideo | TaskType.EditCostume | TaskType.EditBackdrop
  >(
    key: string,
    currentTaskId: string | null,
    isCurrentFailed: () => boolean,
    store: GenTaskStore<T, File>,
    create: (signal: AbortSignal) => Promise<TaskData<T>>,
    commit: (taskId: string, replaceCurrent: boolean, signal: AbortSignal) => void | Promise<void>
  ): Promise<{ completion: Promise<File> }> {
    this.replaceStart(key)
    store.cancelRunning(currentTaskId)

    const controller = new AbortController()
    const phase = new Phase<{ completion: Promise<File> }>(store.actionName)
    const entry: StartEntry = { phase, controller, pendingTaskId: null }
    this.startingMap.set(key, entry)
    const signal = mergeSignals(this.getSignal(), controller.signal)

    // A task waiting for the history lock still owns the start, including the busy state.
    try {
      const result = await phase.run(async () => {
        const task = await runWithSignal(signal, async (s) => {
          const created = await create(s)
          // The request may finish after cancellation has already won the race.
          if (s.aborted) {
            await cancelTaskBestEffort(created.id)
            s.throwIfAborted()
          }
          entry.pendingTaskId = created.id
          return created
        })
        await commit(task.id, isCurrentFailed(), signal)
        signal.throwIfAborted()
        return { completion: store.register(task) }
      })
      if (this.startingMap.get(key) === entry) this.startingMap.delete(key)
      return result
    } catch (err) {
      entry.controller = null
      const taskId = entry.pendingTaskId
      entry.pendingTaskId = null
      if (this.startingMap.get(key) === entry && (err instanceof Cancelled || signal.aborted)) {
        this.startingMap.delete(key)
      }
      if (taskId != null) await cancelTaskBestEffort(taskId)
      signal.throwIfAborted()
      throw err
    }
  }

  private runStartGenerate<T extends TaskType.GenerateCostume | TaskType.GenerateAnimationVideo>(
    gen: CostumeGen | AnimationGen,
    store: GenTaskStore<T, File>,
    create: (signal: AbortSignal) => Promise<TaskData<T>>,
    commit: (taskId: string, replaceCurrent: boolean) => void | Promise<void>
  ): Promise<{ completion: Promise<File> }> {
    return this.runStartTask(
      gen.id,
      gen.currentTaskId,
      () => this.getTaskState(gen).status === 'failed',
      store,
      create,
      commit
    )
  }

  private startGenerateTask(
    gen: CostumeGen | AnimationGen,
    input?: CostumeGenSubmitInput | AnimationGenSubmitInput,
    runCommit: GenCommitRunner = runImmediately
  ): Promise<{ completion: Promise<File> }> {
    if (this.getFinishState(gen).status === 'running') {
      return Promise.reject(
        new Error(
          gen instanceof CostumeGen
            ? 'cannot regenerate costume while saving'
            : 'cannot regenerate video while extracting frames'
        )
      )
    }
    const nextReference = input != null ? input.referenceImageSelection : gen.referenceImageSelection
    if (nextReference?.type === 'local-image') validateReferenceImage(nextReference.file)

    const applyInput = () => {
      this.resetFinishState(gen)
      if (input != null) {
        gen.setSettings(input.settings)
        gen.setReferenceImageSelection(nextReference)
      }
    }

    if (gen instanceof CostumeGen) {
      const nextSettings: CostumeSettings = {
        ...gen.settings,
        ...((input as CostumeGenSubmitInput | undefined)?.settings ?? {})
      }
      return this.runStartGenerate(
        gen,
        this.costumeTasks,
        async (signal) => {
          const referenceImageUrl = await uploadCostumeReferenceImage(gen.sprite, nextReference, signal)
          signal.throwIfAborted()
          return createTask(
            TaskType.GenerateCostume,
            { settings: { ...nextSettings, referenceImageUrl }, n: 1 },
            signal
          )
        },
        (taskId, replaceCurrent) =>
          runCommit(() => {
            applyInput()
            const { name: _, ...versionSettings } = gen.settings
            gen.pushVersion(
              { taskId, settings: versionSettings, referenceImageSelection: gen.referenceImageSelection },
              replaceCurrent
            )
          })
      )
    }

    const nextSettings: AnimationSettings = {
      ...gen.settings,
      ...((input as AnimationGenSubmitInput | undefined)?.settings ?? {})
    }
    return this.runStartGenerate(
      gen,
      this.animationTasks,
      async (signal) => {
        const referenceFrameUrl = await uploadAnimationReferenceImage(gen.sprite, nextReference, signal)
        signal.throwIfAborted()
        return createTask(TaskType.GenerateAnimationVideo, { settings: { ...nextSettings, referenceFrameUrl } }, signal)
      },
      (taskId, replaceCurrent) =>
        runCommit(() => {
          applyInput()
          const { name: _, ...versionSettings } = gen.settings
          gen.pushVersion(
            {
              taskId,
              settings: versionSettings,
              referenceImageSelection: gen.referenceImageSelection,
              framesConfig: null
            },
            replaceCurrent
          )
        })
    )
  }

  /** Start generation and track completion in the background. */
  startGenerate(gen: CostumeGen, input?: CostumeGenSubmitInput, runCommit?: GenCommitRunner): Promise<void>
  startGenerate(gen: AnimationGen, input?: AnimationGenSubmitInput, runCommit?: GenCommitRunner): Promise<void>
  startGenerate(
    gen: CostumeGen | AnimationGen,
    input?: CostumeGenSubmitInput | AnimationGenSubmitInput,
    runCommit?: GenCommitRunner
  ): Promise<void>
  async startGenerate(
    gen: CostumeGen | AnimationGen,
    input?: CostumeGenSubmitInput | AnimationGenSubmitInput,
    runCommit?: GenCommitRunner
  ) {
    const { completion } = await this.startGenerateTask(gen, input, runCommit)
    completion.catch(() => {})
  }

  /** Start generation and wait for completion. */
  generate(gen: CostumeGen, input?: CostumeGenSubmitInput): Promise<void>
  generate(gen: AnimationGen, input?: AnimationGenSubmitInput): Promise<void>
  generate(gen: CostumeGen | AnimationGen, input?: CostumeGenSubmitInput | AnimationGenSubmitInput): Promise<void>
  async generate(gen: CostumeGen | AnimationGen, input?: CostumeGenSubmitInput | AnimationGenSubmitInput) {
    const { completion } = await this.startGenerateTask(gen, input)
    await completion
  }

  finish(gen: CostumeGen, options?: { id?: string }): Promise<Costume>
  finish(gen: AnimationGen, options?: { id?: string | null; framesConfig?: FramesConfig | null }): Promise<Animation>
  finish(
    gen: CostumeGen | AnimationGen,
    options?: { id?: string | null; framesConfig?: FramesConfig | null }
  ): Promise<Costume | Animation>
  async finish(
    gen: CostumeGen | AnimationGen,
    options?: { id?: string | null; framesConfig?: FramesConfig | null }
  ): Promise<Costume | Animation> {
    if (gen instanceof CostumeGen) {
      const image = this.getMedia(gen)
      if (image == null) throw new Error('Costume not generated yet')
      this.resetFinishState(gen)
      const phase = new Phase<Costume>({ en: 'save costume', zh: '保存造型' })
      const entry: FinishEntry = { phase, extractTask: null }
      this.finishingMap.set(gen.id, entry)
      const costume = await phase.run(async () => {
        const created = await Costume.create(
          gen.settings.name,
          image,
          options?.id == null ? undefined : { id: options.id }
        )
        await created.autoFit()
        return created
      })
      if (this.finishingMap.get(gen.id) !== entry) throw new Cancelled('finish cancelled')
      gen.setResult(costume)
      this.finishingMap.delete(gen.id)
      return costume
    }

    const video = this.getMedia(gen)
    if (video == null) throw new Error('video not ready yet')
    const framesConfig = options?.framesConfig ?? gen.framesConfig
    if (framesConfig == null) throw new Error('frames config not set')
    this.resetFinishState(gen)
    const extractTask = new Task(TaskType.ExtractVideoFrames)
    const phase = new Phase<Animation>({ en: 'extract frames and save animation', zh: '提取帧并保存动画' })
    const entry: FinishEntry = { phase, extractTask }
    this.finishingMap.set(gen.id, entry)
    const signal = mergeSignals(this.getSignal(), extractTask.getSignal())
    const animation = await phase.run(async (reporter) => {
      const videoUrl = await saveFile(video, { signal })
      signal.throwIfAborted()
      const duration = getFramesDuration(framesConfig)
      await extractTask.start({ videoUrl, ...framesConfig, duration })
      const { frameUrls } = await extractTask.untilCompleted(reporter)
      const created = await createAnimationFromFrames(gen.settings.name, frameUrls, duration, options?.id ?? undefined)
      if (signal.aborted) {
        created.dispose()
        signal.throwIfAborted()
      }
      return created
    })
    if (this.finishingMap.get(gen.id) !== entry) {
      animation.dispose()
      throw new Cancelled('finish cancelled')
    }
    gen.setResult(animation)
    this.finishingMap.delete(gen.id)
    return animation
  }

  /**
   * Cancel ongoing generation/extraction for a generation model.
   * Cancellation requests are not aborted on dispose and never throw.
   */
  async cancel(gen: CostumeGen | AnimationGen) {
    const pendingTaskId = this.cancelStart(gen.id)
    const finish = this.finishingMap.get(gen.id)
    const extractTask = finish?.extractTask ?? null
    if (finish != null) {
      this.finishingMap.delete(gen.id)
      extractTask?.dispose()
    }

    const store = gen instanceof CostumeGen ? this.costumeTasks : this.animationTasks
    const taskId = gen.currentTaskId
    const mediaCancel =
      pendingTaskId != null ? cancelTaskBestEffort(pendingTaskId) : taskId != null ? store.cancel(taskId) : undefined
    await Promise.all([mediaCancel, extractTask?.tryCancel()])
  }

  private getEditStore(target: Costume | Backdrop) {
    return target instanceof Costume ? this.costumeEditTasks : this.backdropEditTasks
  }

  /** The costume or backdrop currently in the project; undo and redo replace the objects. */
  private findEditTarget(targetId: string): Costume | Backdrop | null {
    return (
      this.project.stage.backdrops.find((b) => b.id === targetId) ??
      this.project.sprites.flatMap((s) => s.costumes).find((c) => c.id === targetId) ??
      null
    )
  }

  /** State of the viewed draft's task, regardless of any newer start attempt. */
  getEditVersionState(target: Costume | Backdrop): PhaseState<File> {
    const version = target.edit?.current
    return version == null ? initialPhaseState : this.getEditStore(target).getState(version.taskId)
  }

  private isEditStartFailed(target: Costume | Backdrop) {
    const state = this.startingMap.get(editStartKey(target.id))?.phase.state
    return state?.status === 'failed' && !(state.error instanceof Cancelled)
  }

  /** Preview and submission must use the same image, even after a failed or cancelled edit. */
  getEditSource(target: Costume | Backdrop) {
    const edit = target.edit
    const store = this.getEditStore(target)
    if (edit != null) {
      for (let i = edit.index; i >= 0; i--) {
        const { taskId } = edit.items[i]
        const state = store.getState(taskId)
        if (state.status !== 'failed') return state
        // A remix can contain another user's tasks. Only retry a probe for transient errors.
        if (isTerminalTaskError(state.error.cause ?? state.error)) continue
        return { ...state, retry: () => store.retryProbe(taskId) }
      }
    }
    return { status: 'finished', result: target.img } as const
  }

  getEditState(target: Costume | Backdrop): PhaseState<File> {
    const startState = this.startingMap.get(editStartKey(target.id))?.phase.state
    if (startState != null) {
      if (startState.status === 'running') return startState
      if (startState.status === 'failed' && !(startState.error instanceof Cancelled)) return startState
    }
    return normalizePhaseState(this.getEditVersionState(target))
  }

  getEditMedia(target: Costume | Backdrop): File | null {
    const state = this.getEditState(target)
    return state.status === 'finished' ? state.result : null
  }

  getApplyState(target: Costume | Backdrop): PhaseState<void> {
    const phase = this.applyingMap.get(editTaskId(target) ?? '')
    return phase == null ? initialPhaseState : normalizePhaseState(phase.state)
  }

  resetApplyState(target: Costume | Backdrop) {
    this.applyingMap.delete(editTaskId(target) ?? '')
  }

  isEditBusy(target: Costume | Backdrop): boolean {
    return this.getEditState(target).status === 'running' || this.getApplyState(target).status === 'running'
  }

  /** Undo and redo replace model objects; cancel the action rather than write to a detached one. */
  assertEditTargetCurrent(target: Costume | Backdrop) {
    this.getSignal().throwIfAborted()
    if (this.findEditTarget(target.id) !== target) throw new Cancelled('edit target changed')
  }

  canGoPreviousEditVersion(target: Costume | Backdrop): boolean {
    if (this.isEditBusy(target)) return false
    return this.isEditStartFailed(target) || (target.edit?.index ?? 0) > 0
  }

  canGoNextEditVersion(target: Costume | Backdrop): boolean {
    const edit = target.edit
    if (edit == null || this.isEditBusy(target)) return false
    return edit.index < edit.items.length - 1
  }

  /** Goes back one draft, or just dismisses a failed start attempt. */
  previousEditVersion(target: Costume | Backdrop) {
    if (!this.canGoPreviousEditVersion(target)) return
    this.resetApplyState(target)
    if (this.isEditStartFailed(target)) this.startingMap.delete(editStartKey(target.id))
    else target.edit?.previous()
  }

  nextEditVersion(target: Costume | Backdrop) {
    if (!this.canGoNextEditVersion(target)) return
    this.resetApplyState(target)
    if (target.edit?.next() != null) this.startingMap.delete(editStartKey(target.id))
  }

  private async startImageEdit<T extends TaskType.EditCostume | TaskType.EditBackdrop>(
    target: Costume | Backdrop,
    taskType: T,
    store: GenTaskStore<T, File>,
    input: ImageEditSubmitInput,
    runCommit: GenCommitRunner
  ) {
    const instruction = input.instruction.trim()
    const points = toImageEditPoints(input.comments)
    const baseImg = this.getEditSource(target).result
    if (baseImg == null) throw new Error('edit source is not ready')
    const baseTaskId = editTaskId(target)
    const replaceFailed = this.getEditVersionState(target).status === 'failed'
    this.resetApplyState(target)
    // Undo can restore a different original with the same target id and no drafts.
    const assertSourceCurrent = (signal: AbortSignal) => {
      signal.throwIfAborted()
      const live = this.findEditTarget(target.id)
      if (live == null || editTaskId(live) !== baseTaskId || this.getEditSource(live).result !== baseImg) {
        throw new Cancelled('edit source changed')
      }
    }
    const { completion } = await this.runStartTask(
      editStartKey(target.id),
      baseTaskId,
      () => replaceFailed,
      store,
      async (signal) => {
        const prepared = await prepareReferenceImageForAigc(baseImg, signal)
        signal.throwIfAborted()
        const imageUrl = await saveFile(prepared, { signal })
        signal.throwIfAborted()
        return createTask(
          taskType,
          {
            imageUrl,
            ...(instruction !== '' ? { instruction } : {}),
            ...(points.length > 0 ? { points } : {})
          },
          signal
        )
      },
      (taskId, replaceCurrent, signal) =>
        runCommit(
          () => {
            const live = this.findEditTarget(target.id)!
            const edit = live.edit ?? new GenVersions<ImageEditVersion>()
            edit.push({ ...input, taskId }, replaceCurrent)
            live.setEdit(edit)
          },
          () => assertSourceCurrent(signal)
        )
    )
    completion.catch(() => {})
  }

  startEdit(target: Costume | Backdrop, input: ImageEditSubmitInput, runCommit: GenCommitRunner = runImmediately) {
    return target instanceof Costume
      ? this.startImageEdit(target, TaskType.EditCostume, this.costumeEditTasks, input, runCommit)
      : this.startImageEdit(target, TaskType.EditBackdrop, this.backdropEditTasks, input, runCommit)
  }

  /** Replaces the image with the viewed draft and ends the editing session. */
  async applyEdit(target: Costume | Backdrop, runCommit: GenCommitRunner = runImmediately) {
    const taskId = editTaskId(target)
    const image = this.getEditMedia(target)
    if (taskId == null || image == null) throw new Error('edited image not ready')
    const phase = new Phase<void>(target instanceof Costume ? applyCostumeActionName : applyBackdropActionName)
    this.applyingMap.set(taskId, phase)
    await phase.run(async () => {
      // Measure outside the history lock so undo stays responsive while the image loads.
      const applied = await prepareAppliedImage(target, image)
      await runCommit(
        () => {
          target.setImg(applied.img)
          target.setBitmapResolution(applied.bitmapResolution)
          target.setPivot(applied.pivot)
          target.setEdit(null)
        },
        () => {
          this.assertEditTargetCurrent(target)
          if (this.applyingMap.get(taskId) !== phase) throw new Cancelled('apply cancelled')
          if (editTaskId(target) !== taskId) throw new Cancelled('edit version changed')
        }
      )
    })
  }

  private cancelStart(key: string) {
    const start = this.startingMap.get(key)
    if (start == null) return null
    this.startingMap.delete(key)
    abortController(start, new Cancelled('task cancelled'))
    const pendingTaskId = start.pendingTaskId
    start.pendingTaskId = null
    return pendingTaskId
  }

  async cancelEdit(target: Costume | Backdrop) {
    const pendingTaskId = this.cancelStart(editStartKey(target.id))
    const taskId = editTaskId(target)
    if (pendingTaskId != null) await cancelTaskBestEffort(pendingTaskId)
    else if (taskId != null) await this.getEditStore(target).cancel(taskId)
  }

  discardEdit(target: Costume | Backdrop) {
    void this.cancelEdit(target)
    target.setEdit(null)
  }

  async cancelSprite(sprite: Sprite) {
    await Promise.all([
      ...sprite.costumeGens.map((g) => this.cancel(g)),
      ...sprite.animationGens.map((g) => this.cancel(g)),
      ...sprite.costumes.map((c) => this.cancelEdit(c))
    ])
  }

  async cancelSpriteGen(spriteGen: SpriteGen) {
    await Promise.all([
      ...spriteGen.costumes.map((g) => this.cancel(g)),
      ...spriteGen.animations.map((g) => this.cancel(g))
    ])
  }

  private genPosProviderMap = shallowReactive(new Map<AssetType, GenPosProvider<AssetType>[]>())
  private registerGenPosProvider<T extends AssetType>(type: T, provider: GenPosProvider<T>) {
    const providers = this.genPosProviderMap.get(type) ?? []
    this.genPosProviderMap.set(type, [...providers, provider])
    return () => {
      this.genPosProviderMap.set(
        type,
        (this.genPosProviderMap.get(type) ?? []).filter((p) => p !== provider)
      )
    }
  }
  registerSpritePosProvider(provider: GenPosProvider<AssetType.Sprite>) {
    return this.registerGenPosProvider(AssetType.Sprite, provider)
  }
  registerBackdropPosProvider(provider: GenPosProvider<AssetType.Backdrop>) {
    return this.registerGenPosProvider(AssetType.Backdrop, provider)
  }
  /**
   * Retrieves the position for the given generation.
   * Acts as a consumer of positions, returning the result from a registered provider
   * for the generation's asset type, or null if no providers are available.
   */
  private async getGenPos<T extends AssetType>(assetType: T, gen: AssetGenModel<T>) {
    const providers = this.genPosProviderMap.get(assetType) ?? []
    const provider = providers.at(-1)
    return provider != null ? provider(gen) : null
  }
  getSpritePos(gen: SpriteGen) {
    return this.getGenPos(AssetType.Sprite, gen)
  }
  getBackdropPos(gen: BackdropGen) {
    return this.getGenPos(AssetType.Backdrop, gen)
  }
}
