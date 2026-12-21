import { effectScope, shallowReactive, watch } from 'vue'
import { Disposable, mergeSignals } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { AssetType } from '@/apis/asset'
import { ArtStyle, BackdropCategory, Perspective } from '@/apis/common'
import {
  createTask,
  Facing,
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
import type { File } from '@/models/common/file'
import type { AssetGenModel } from '@/models/game/common/asset'
import type { Backdrop } from '@/models/game/backdrop'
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
import {
  composeImageEditInstruction,
  ImageEdit,
  type ImageEditComment,
  type ImageEditKind
} from '@/models/game/gen/image-edit'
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
export type ImageEditSubmitInput = {
  instruction: string
  comments: ImageEditComment[]
}
type GenCommitRunner = (commit: () => void) => void | Promise<void>

function editStartKey(kind: ImageEditKind, targetId: string) {
  return `${kind}-edit:${targetId}`
}

function abortController(target: { controller: AbortController | null }, reason: Cancelled) {
  target.controller?.abort(reason)
  target.controller = null
}

function normalizePhaseState<R>(state: PhaseState<R>): PhaseState<R> {
  return state.status === 'failed' && state.error instanceof Cancelled ? initialPhaseState : state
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

  /** Stops local streams for non-terminal tasks no longer referenced by any active generation. */
  retainOnly(activeTaskIds: Set<string>) {
    for (const [taskId, entry] of this.entries) {
      if (!activeTaskIds.has(taskId) && !entry.terminal) {
        abortController(entry, new Cancelled('task released'))
        this.entries.delete(taskId)
      }
    }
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
      if (!signal.aborted) {
        if (err instanceof TaskException || err instanceof Cancelled) {
          entry.terminal = true
        }
        entry.controller = null
      }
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
      entry.controller = null
      if (err instanceof TaskException || err instanceof Cancelled) {
        entry.terminal = true
      }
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
  backdropTaskIds: Set<string>
}

const generateCostumeActionName = { en: 'generate costume image', zh: '生成造型图片' }
const generateVideoActionName = { en: 'generate animation video', zh: '生成动画视频' }
const generateBackdropActionName = { en: 'generate backdrop image', zh: '生成背景图片' }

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
  private backdropTasks = new GenTaskStore(TaskType.GenerateBackdrop, generateBackdropActionName, ({ imageUrls }) => {
    if (imageUrls.length < 1) throw new Error('no backdrop image generated')
    return createFileWithUniversalUrl(imageUrls[0])
  })
  private startingMap = shallowReactive(new Map<string, StartEntry>())
  private finishingMap = shallowReactive(new Map<string, FinishEntry>())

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
    const backdropTaskIds = new Set<string>()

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
      for (const costume of sprite.costumes) activeGenIds.add(editStartKey('costume', costume.id))
      for (const edit of sprite.costumeEdits) {
        if (edit.currentTaskId != null) costumeTaskIds.add(edit.currentTaskId)
      }
    }
    for (const spriteGen of this.project.spriteGens) {
      for (const gen of spriteGen.costumes) recordCostume(gen)
      for (const gen of spriteGen.animations) recordAnimation(gen)
    }
    for (const backdrop of this.project.stage.backdrops) {
      activeGenIds.add(editStartKey('backdrop', backdrop.id))
    }
    for (const edit of this.project.stage.backdropEdits) {
      if (edit.currentTaskId != null) backdropTaskIds.add(edit.currentTaskId)
    }

    return { activeGenIds, costumeTaskIds, animationTaskIds, backdropTaskIds }
  }

  private syncActiveGens({ activeGenIds, costumeTaskIds, animationTaskIds, backdropTaskIds }: ActiveProjectGens) {
    const pendingTaskIds = new Set<string>()
    for (const [genId, entry] of this.startingMap) {
      if (!activeGenIds.has(genId)) {
        abortController(entry, new Cancelled('generation removed'))
        this.startingMap.delete(genId)
      } else if (entry.pendingTaskId != null) {
        pendingTaskIds.add(entry.pendingTaskId)
      }
    }
    for (const [genId, entry] of this.finishingMap) {
      if (!activeGenIds.has(genId)) {
        void entry.extractTask?.tryCancel()
        entry.extractTask?.dispose()
        this.finishingMap.delete(genId)
      }
    }

    for (const taskId of costumeTaskIds) {
      if (!pendingTaskIds.has(taskId)) this.costumeTasks.ensure(taskId)
    }
    this.costumeTasks.retainOnly(costumeTaskIds)

    for (const taskId of animationTaskIds) {
      if (!pendingTaskIds.has(taskId)) this.animationTasks.ensure(taskId)
    }
    this.animationTasks.retainOnly(animationTaskIds)

    for (const taskId of backdropTaskIds) {
      if (!pendingTaskIds.has(taskId)) this.backdropTasks.ensure(taskId)
    }
    this.backdropTasks.retainOnly(backdropTaskIds)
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
    this.costumeTasks.clear()
    this.animationTasks.clear()
    this.backdropTasks.clear()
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

  resetFinishState(gen: CostumeGen | AnimationGen) {
    const entry = this.finishingMap.get(gen.id)
    if (entry != null) {
      void entry.extractTask?.tryCancel()
      entry.extractTask?.dispose()
      this.finishingMap.delete(gen.id)
    }
    gen.setResult(null)
  }

  private async runStartTask<
    T extends TaskType.GenerateCostume | TaskType.GenerateAnimationVideo | TaskType.GenerateBackdrop
  >(
    key: string,
    currentTaskId: string | null,
    isCurrentFailed: () => boolean,
    store: GenTaskStore<T, File>,
    create: (signal: AbortSignal) => Promise<TaskData<T>>,
    commit: (taskId: string, replaceCurrent: boolean) => void | Promise<void>
  ): Promise<{ completion: Promise<File> }> {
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
    if (currentTaskId != null && store.getState(currentTaskId).status === 'running') {
      void store.cancel(currentTaskId)
    }

    const controller = new AbortController()
    const entry: StartEntry = {
      phase: new Phase(store.actionName),
      controller,
      pendingTaskId: null
    }
    this.startingMap.set(key, entry)
    const signal = mergeSignals(this.getSignal(), controller.signal)
    const isCurrent = () => this.startingMap.get(key) === entry
    const clearHandle = () => {
      if (isCurrent()) {
        entry.controller = null
        entry.pendingTaskId = null
      }
    }

    let createdTask: TaskData<T> | null = null
    try {
      createdTask = (await entry.phase.track(
        runWithSignal(signal, async (s) => {
          const task = await create(s)
          if (isCurrent()) entry.pendingTaskId = task.id
          // `runWithSignal` races with `s`, so cancel here if `s` aborted before `create` settled.
          if (s.aborted) {
            await cancelTaskBestEffort(task.id)
            s.throwIfAborted()
          }
          return task
        })
      )) as TaskData<T>
      const replaceCurrent = isCurrentFailed()
      await commit(createdTask.id, replaceCurrent)
      signal.throwIfAborted()
    } catch (err) {
      clearHandle()
      if (createdTask != null) await cancelTaskBestEffort(createdTask.id)
      if (isCurrent()) {
        if (err instanceof Cancelled || signal.aborted) this.startingMap.delete(key)
        else if (entry.phase.state.status !== 'failed') entry.phase.fail(err)
      }
      if (err instanceof Cancelled) throw err
      if (signal.aborted) {
        throw signal.reason instanceof Cancelled ? signal.reason : new Cancelled('task cancelled')
      }
      throw err
    }

    clearHandle()
    const completion = store.register(createdTask)
    if (isCurrent()) this.startingMap.delete(key)
    return { completion }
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
    runCommit: GenCommitRunner = (commit) => commit()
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
    const start = this.startingMap.get(gen.id)
    const pendingTaskId = start?.pendingTaskId ?? null
    if (start != null) {
      this.startingMap.delete(gen.id)
      abortController(start, new Cancelled('task cancelled'))
      start.pendingTaskId = null
    }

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

  private getEditStore(kind: ImageEditKind) {
    return kind === 'costume' ? this.costumeTasks : this.backdropTasks
  }

  private getEditModel(kind: ImageEditKind, targetId: string): ImageEdit | null {
    if (kind === 'backdrop') return this.project.stage.getBackdropEdit(targetId)
    for (const sprite of this.project.sprites) {
      const edit = sprite.getCostumeEdit(targetId)
      if (edit != null) return edit
    }
    return null
  }

  private getEditTaskState(kind: ImageEditKind, targetId: string): PhaseState<File> {
    const taskId = this.getEditModel(kind, targetId)?.currentTaskId ?? null
    if (taskId == null) return initialPhaseState
    return this.getEditStore(kind).getState(taskId)
  }

  private isEditStartFailed(kind: ImageEditKind, targetId: string) {
    const state = this.startingMap.get(editStartKey(kind, targetId))?.phase.state
    return state?.status === 'failed' && !(state.error instanceof Cancelled)
  }

  private getEditBaseImage(kind: ImageEditKind, targetId: string, originalImg: File): File {
    const edit = this.getEditModel(kind, targetId)
    if (edit == null || edit.versionIndex < 0) return originalImg
    const store = this.getEditStore(kind)
    const currentState = edit.currentTaskId != null ? store.getState(edit.currentTaskId) : initialPhaseState
    if (currentState.status === 'finished') return currentState.result
    // When retrying a failed version, base the retry on the last finished predecessor (or original).
    if (currentState.status === 'failed') {
      for (let i = edit.versionIndex - 1; i >= 0; i -= 1) {
        const prevState = store.getState(edit.versions[i].taskId)
        if (prevState.status === 'finished') return prevState.result
      }
    }
    return originalImg
  }

  getEditState(kind: ImageEditKind, targetId: string): PhaseState<File> {
    const startState = this.startingMap.get(editStartKey(kind, targetId))?.phase.state
    if (startState != null) {
      if (startState.status === 'running') return startState
      if (startState.status === 'failed' && !(startState.error instanceof Cancelled)) return startState
    }
    return normalizePhaseState(this.getEditTaskState(kind, targetId))
  }

  getEditMedia(kind: ImageEditKind, targetId: string): File | null {
    const state = this.getEditState(kind, targetId)
    return state.status === 'finished' ? state.result : null
  }

  isEditBusy(kind: ImageEditKind, targetId: string): boolean {
    return this.getEditState(kind, targetId).status === 'running'
  }

  canGoPreviousEditVersion(kind: ImageEditKind, targetId: string): boolean {
    if (this.isEditBusy(kind, targetId)) return false
    if (this.isEditStartFailed(kind, targetId)) return true
    return this.getEditModel(kind, targetId)?.canGoPrevious ?? false
  }

  canGoNextEditVersion(kind: ImageEditKind, targetId: string): boolean {
    if (this.isEditBusy(kind, targetId) || this.isEditStartFailed(kind, targetId)) return false
    return this.getEditModel(kind, targetId)?.canGoNext ?? false
  }

  private clearEditStartState(kind: ImageEditKind, targetId: string) {
    const key = editStartKey(kind, targetId)
    const start = this.startingMap.get(key)
    if (start != null) {
      abortController(start, new Cancelled('task cancelled'))
      this.startingMap.delete(key)
    }
  }

  previousEditVersion(kind: ImageEditKind, targetId: string) {
    if (!this.canGoPreviousEditVersion(kind, targetId)) return
    if (this.isEditStartFailed(kind, targetId)) {
      this.startingMap.delete(editStartKey(kind, targetId))
      return
    }
    if (this.getEditModel(kind, targetId)?.previousVersion()) {
      this.clearEditStartState(kind, targetId)
    }
  }

  nextEditVersion(kind: ImageEditKind, targetId: string) {
    if (!this.canGoNextEditVersion(kind, targetId)) return
    if (this.getEditModel(kind, targetId)?.nextVersion()) {
      this.clearEditStartState(kind, targetId)
    }
  }

  private async startImageEdit<T extends TaskType.GenerateCostume | TaskType.GenerateBackdrop>(
    kind: ImageEditKind,
    targetId: string,
    originalImg: File,
    input: ImageEditSubmitInput,
    store: GenTaskStore<T, File>,
    create: (referenceImageUrl: string, description: string, signal: AbortSignal) => Promise<TaskData<T>>,
    getOrCreateEdit: () => ImageEdit,
    runCommit: GenCommitRunner
  ) {
    const description = composeImageEditInstruction(input.instruction, input.comments)
    const baseImg = this.getEditBaseImage(kind, targetId, originalImg)
    const { completion } = await this.runStartTask(
      editStartKey(kind, targetId),
      this.getEditModel(kind, targetId)?.currentTaskId ?? null,
      () => this.getEditTaskState(kind, targetId).status === 'failed',
      store,
      async (signal) => {
        const prepared = await prepareReferenceImageForAigc(baseImg, signal)
        signal.throwIfAborted()
        const referenceImageUrl = await saveFile(prepared, { signal })
        signal.throwIfAborted()
        return create(referenceImageUrl, description, signal)
      },
      (taskId, replaceCurrent) =>
        runCommit(() => {
          const edit = getOrCreateEdit()
          edit.pushVersion({ taskId, instruction: input.instruction, comments: input.comments }, replaceCurrent)
        })
    )
    completion.catch(() => {})
  }

  startCostumeEdit(
    sprite: Sprite,
    costume: Costume,
    input: ImageEditSubmitInput,
    runCommit: GenCommitRunner = (commit) => commit()
  ) {
    return this.startImageEdit(
      'costume',
      costume.id,
      costume.img,
      input,
      this.costumeTasks,
      (referenceImageUrl, description, signal) =>
        createTask(
          TaskType.GenerateCostume,
          {
            settings: {
              name: costume.name,
              description,
              facing: Facing.Unspecified,
              artStyle: ArtStyle.Unspecified,
              perspective: Perspective.Unspecified,
              referenceImageUrl
            },
            n: 1
          },
          signal
        ),
      () => {
        let edit = sprite.getCostumeEdit(costume.id)
        if (edit == null) {
          edit = new ImageEdit(costume.id)
          sprite.setCostumeEdit(edit)
        }
        return edit
      },
      runCommit
    )
  }

  startBackdropEdit(
    backdrop: Backdrop,
    input: ImageEditSubmitInput,
    runCommit: GenCommitRunner = (commit) => commit()
  ) {
    const stage = this.project.stage
    return this.startImageEdit(
      'backdrop',
      backdrop.id,
      backdrop.img,
      input,
      this.backdropTasks,
      (referenceImageUrl, description, signal) =>
        createTask(
          TaskType.GenerateBackdrop,
          {
            settings: {
              name: backdrop.name,
              category: BackdropCategory.Unspecified,
              description,
              artStyle: ArtStyle.Unspecified,
              perspective: Perspective.Unspecified,
              referenceImageUrl
            },
            n: 1
          },
          signal
        ),
      () => {
        let edit = stage.getBackdropEdit(backdrop.id)
        if (edit == null) {
          edit = new ImageEdit(backdrop.id)
          stage.setBackdropEdit(edit)
        }
        return edit
      },
      runCommit
    )
  }

  async cancelEdit(kind: ImageEditKind, targetId: string) {
    const key = editStartKey(kind, targetId)
    const start = this.startingMap.get(key)
    const pendingTaskId = start?.pendingTaskId ?? null
    if (start != null) {
      this.startingMap.delete(key)
      abortController(start, new Cancelled('task cancelled'))
      start.pendingTaskId = null
    }
    const taskId = this.getEditModel(kind, targetId)?.currentTaskId ?? null
    if (pendingTaskId != null) await cancelTaskBestEffort(pendingTaskId)
    else if (taskId != null) await this.getEditStore(kind).cancel(taskId)
  }

  async cancelSprite(sprite: Sprite) {
    await Promise.all([
      ...sprite.costumeGens.map((g) => this.cancel(g)),
      ...sprite.animationGens.map((g) => this.cancel(g)),
      ...sprite.costumes.map((c) => this.cancelEdit('costume', c.id))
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
