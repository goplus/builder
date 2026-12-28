import { effectScope, shallowReactive, watch } from 'vue'
import { Disposable, mergeSignals } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { SoundCategory } from '@/apis/common'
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
import type { File } from '@/models/common/file'
import type { AssetGenModel } from '@/models/game/common/asset'
import { ensureValidBackdropName } from '@/models/game/common/asset-name'
import type { GameProject } from '@/models/game/project'
import type { Sprite } from '@/models/game/sprite'
import { Costume } from '@/models/game/costume'
import { Animation } from '@/models/game/animation'
import type { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen, type BackdropGenSubmitInput } from '@/models/game/gen/backdrop-gen'
import { CostumeGen, type CostumeGenSubmitInput } from '@/models/game/gen/costume-gen'
import {
  SoundGen,
  soundCandidateCount,
  toSoundGenSettings,
  type SoundGenMode,
  type SoundGenSubmitInput
} from '@/models/game/gen/sound-gen'
import {
  AnimationGen,
  getFramesDuration,
  type AnimationGenSubmitInput,
  type FramesConfig
} from '@/models/game/gen/animation-gen'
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
type GenCommitRunner = (commit: () => void) => void | Promise<void>
/** Generations tracked by `GenState`. */
type Gen = CostumeGen | AnimationGen | BackdropGen | SoundGen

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
  /** Tells which mode of a `SoundGen` is starting. */
  store: GenTaskStore<any, any>
  phase: Phase<unknown>
  controller: AbortController | null
  pendingTaskId: string | null
}

type FinishEntry = {
  phase: Phase<Costume | Animation>
  extractTask: Task<TaskType.ExtractVideoFrames> | null
}

type ActiveProjectGens = {
  genIds: Set<string>
  taskIds: Map<GenTaskStore<any, any>, Set<string>>
}

const generateCostumeActionName = { en: 'generate costume image', zh: '生成造型图片' }
const generateVideoActionName = { en: 'generate animation video', zh: '生成动画视频' }
const backdropCandidateCount = 4
const generateBackdropActionName = { en: 'generate backdrop images', zh: '生成背景图片' }
const generateSoundActionName = { en: 'generate sounds', zh: '生成声音' }
const generateSpeechActionName = { en: 'generate voiceover', zh: '生成角色配音' }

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
  private backdropTasks = new GenTaskStore(TaskType.GenerateBackdrop, generateBackdropActionName, ({ imageUrls }) =>
    imageUrls.map((url) => createFileWithUniversalUrl(url))
  )
  private soundTasks = new GenTaskStore(TaskType.GenerateSound, generateSoundActionName, ({ audioUrls }) =>
    audioUrls.map((url) => createFileWithUniversalUrl(url))
  )
  private speechTasks = new GenTaskStore(TaskType.GenerateSpeech, generateSpeechActionName, ({ audioUrl }) => [
    createFileWithUniversalUrl(audioUrl)
  ])
  private taskStores = [this.costumeTasks, this.animationTasks, this.backdropTasks, this.soundTasks, this.speechTasks]
  private startingMap = shallowReactive(new Map<string, StartEntry>())
  private finishingMap = shallowReactive(new Map<string, FinishEntry>())
  /** Mode last viewed for each `SoundGen`. Like the viewed version, it is neither saved nor subject to undo. */
  private viewedSoundModes = shallowReactive(new Map<string, SoundGenMode>())

  constructor(
    private project: GameProject,
    signedIn?: Pick<SignedIn, 'username'>
  ) {
    super()

    const scope = effectScope(true)
    scope.run(() => {
      watch(
        () => this.collectActiveGens(),
        (active, previous) => this.syncActiveGens(active, previous),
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
    const { sprites, spriteGens, soundGens, stage } = this.project
    const gens: Gen[] = [
      ...sprites.flatMap((s) => [...s.costumeGens, ...s.animationGens]),
      ...spriteGens.flatMap((g) => [...g.costumes, ...g.animations]),
      ...stage.backdropGens,
      ...soundGens
    ]
    const taskIds: ActiveProjectGens['taskIds'] = new Map(this.taskStores.map((store) => [store, new Set()]))
    for (const gen of gens) {
      for (const { store, taskId } of this.getCurrentTasks(gen)) taskIds.get(store)?.add(taskId)
    }
    return { genIds: new Set(gens.map((g) => g.id)), taskIds }
  }

  private syncActiveGens({ genIds, taskIds }: ActiveProjectGens, previous?: ActiveProjectGens) {
    const pendingTaskIds = new Set<string>()
    for (const [genId, entry] of this.startingMap) {
      // A new generation joins the project only once its task is created, so it may start while not active yet.
      if (!genIds.has(genId) && previous?.genIds.has(genId)) {
        abortController(entry, new Cancelled('generation removed'))
        this.startingMap.delete(genId)
      } else if (entry.pendingTaskId != null) {
        pendingTaskIds.add(entry.pendingTaskId)
      }
    }
    for (const [genId, entry] of this.finishingMap) {
      if (!genIds.has(genId)) {
        void entry.extractTask?.tryCancel()
        entry.extractTask?.dispose()
        this.finishingMap.delete(genId)
      }
    }

    for (const [store, activeTaskIds] of taskIds) {
      for (const taskId of activeTaskIds) {
        if (!pendingTaskIds.has(taskId)) store.ensure(taskId)
      }
      store.retainOnly(activeTaskIds)
    }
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
    for (const store of this.taskStores) store.clear()
  }

  /** Returns the mode of a `SoundGen` to show: the one last viewed if it has been submitted, or the latest submitted. */
  getSoundMode(gen: SoundGen): SoundGenMode {
    const viewed = this.viewedSoundModes.get(gen.id)
    if (viewed == null) return gen.mode
    const submitted = gen.getVersions(viewed).current != null || this.getStart(gen, viewed) != null
    return submitted ? viewed : gen.mode
  }
  setSoundMode(gen: SoundGen, mode: SoundGenMode) {
    this.viewedSoundModes.set(gen.id, mode)
  }

  // The modes of a `SoundGen` are generated separately. `mode` tells which one is meant, by default the one to show.

  private getTaskStore(gen: Gen, mode?: SoundGenMode) {
    if (gen instanceof CostumeGen) return this.costumeTasks
    if (gen instanceof AnimationGen) return this.animationTasks
    if (gen instanceof BackdropGen) return this.backdropTasks
    return (mode ?? this.getSoundMode(gen)) === 'speech' ? this.speechTasks : this.soundTasks
  }

  private getVersions(gen: Gen, mode?: SoundGenMode) {
    if (gen instanceof SoundGen) return gen.getVersions(mode ?? this.getSoundMode(gen))
    if (gen instanceof BackdropGen) return gen.versions
    return { index: gen.versionIndex, current: gen.currentVersion, previous: () => gen.previousVersion() }
  }

  /** Returns the submission which has not created its task yet, or failed to. */
  private getStart(gen: Gen, mode?: SoundGenMode) {
    const start = this.startingMap.get(gen.id)
    return start?.store === this.getTaskStore(gen, mode) ? start : null
  }

  /** Returns the tasks of the current versions, covering both modes of a `SoundGen`. */
  private getCurrentTasks(gen: Gen): Array<{ store: GenTaskStore<any, any>; taskId: string }> {
    const modes: Array<SoundGenMode | undefined> = gen instanceof SoundGen ? ['sound', 'speech'] : [undefined]
    return modes.flatMap((mode) => {
      const version = this.getVersions(gen, mode).current
      return version == null ? [] : [{ store: this.getTaskStore(gen, mode), taskId: version.taskId }]
    })
  }

  private getTaskState(gen: Gen, mode?: SoundGenMode): PhaseState<File | File[]> {
    const version = this.getVersions(gen, mode).current
    return version == null ? initialPhaseState : this.getTaskStore(gen, mode).getState(version.taskId)
  }

  private isStartFailed(gen: Gen, mode?: SoundGenMode) {
    const state = this.getStart(gen, mode)?.phase.state
    return state?.status === 'failed' && !(state.error instanceof Cancelled)
  }

  getGenerateState(gen: CostumeGen | AnimationGen): PhaseState<File>
  /** The result is the candidates to choose from, which is a single file for a voiceover. */
  getGenerateState(gen: BackdropGen | SoundGen, mode?: SoundGenMode): PhaseState<File[]>
  getGenerateState(gen: Gen, mode?: SoundGenMode): PhaseState<File | File[]>
  getGenerateState(gen: Gen, mode?: SoundGenMode): PhaseState<File | File[]> {
    const startState = this.getStart(gen, mode)?.phase.state
    if (startState != null) {
      if (startState.status === 'running') return startState
      if (startState.status === 'failed' && !(startState.error instanceof Cancelled)) return startState
    }
    return normalizePhaseState(this.getTaskState(gen, mode))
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

  isBusy(gen: Gen, mode?: SoundGenMode) {
    return (
      this.getGenerateState(gen, mode).status === 'running' ||
      this.finishingMap.get(gen.id)?.phase.state.status === 'running'
    )
  }

  canGoPreviousVersion(gen: Gen, mode?: SoundGenMode) {
    if (this.isBusy(gen, mode)) return false
    const { index } = this.getVersions(gen, mode)
    return this.isStartFailed(gen, mode) ? index >= 0 : index > 0
  }

  private clearTransientState(gen: Gen, mode?: SoundGenMode) {
    const start = this.getStart(gen, mode)
    if (start != null) {
      abortController(start, new Cancelled('task cancelled'))
      this.startingMap.delete(gen.id)
    }
    if (gen instanceof CostumeGen || gen instanceof AnimationGen) this.resetFinishState(gen)
  }

  previousVersion(gen: Gen, mode?: SoundGenMode) {
    if (!this.canGoPreviousVersion(gen, mode)) return
    if (this.isStartFailed(gen, mode)) {
      this.startingMap.delete(gen.id)
      return
    }
    if (this.getVersions(gen, mode).previous() != null) this.clearTransientState(gen, mode)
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

  private async runStartGenerate<T extends TaskType, R>(
    gen: Gen,
    store: GenTaskStore<T, R>,
    create: (signal: AbortSignal) => Promise<TaskData<T>>,
    commit: (taskId: string, replaceCurrent: boolean) => void | Promise<void>
  ): Promise<{ completion: Promise<R> }> {
    const prevStart = this.startingMap.get(gen.id)
    if (prevStart != null) {
      abortController(prevStart, new Cancelled('task replaced'))
      this.startingMap.delete(gen.id)
    }
    const prevFinish = this.finishingMap.get(gen.id)
    if (prevFinish != null && prevFinish.phase.state.status !== 'running') {
      prevFinish.extractTask?.dispose()
      this.finishingMap.delete(gen.id)
    }
    const currentTaskId = this.getCurrentTasks(gen).find((task) => task.store === store)?.taskId
    if (currentTaskId != null && store.getState(currentTaskId).status === 'running') {
      void store.cancel(currentTaskId)
    }

    const controller = new AbortController()
    const entry: StartEntry = {
      store,
      phase: new Phase(store.actionName),
      controller,
      pendingTaskId: null
    }
    this.startingMap.set(gen.id, entry)
    const signal = mergeSignals(this.getSignal(), controller.signal)
    const isCurrent = () => this.startingMap.get(gen.id) === entry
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
      const replaceCurrent = currentTaskId != null && store.getState(currentTaskId).status === 'failed'
      await commit(createdTask.id, replaceCurrent)
      signal.throwIfAborted()
    } catch (err) {
      clearHandle()
      if (createdTask != null) await cancelTaskBestEffort(createdTask.id)
      if (isCurrent()) {
        if (err instanceof Cancelled || signal.aborted) this.startingMap.delete(gen.id)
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
    if (isCurrent()) this.startingMap.delete(gen.id)
    return { completion }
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

  private startBackdropTask(
    gen: BackdropGen,
    { name, settings, referenceImage }: BackdropGenSubmitInput,
    runCommit: GenCommitRunner
  ) {
    if (referenceImage != null) validateReferenceImage(referenceImage)
    return this.runStartGenerate(
      gen,
      this.backdropTasks,
      async (signal) => {
        const referenceImageUrl = referenceImage == null ? null : await saveFile(referenceImage, { signal })
        signal.throwIfAborted()
        return createTask(
          TaskType.GenerateBackdrop,
          { settings: { ...settings, name, referenceImageUrl }, n: backdropCandidateCount },
          signal
        )
      },
      (taskId, replaceCurrent) =>
        runCommit(() => {
          if (name !== gen.name) gen.setName(ensureValidBackdropName(name, gen.parent))
          gen.versions.push({ taskId, settings, referenceImage, imageIndex: null }, replaceCurrent)
        })
    )
  }

  private startSoundTask(
    gen: SoundGen,
    input: SoundGenSubmitInput,
    runCommit: GenCommitRunner
  ): Promise<{ completion: Promise<File[]> }> {
    this.setSoundMode(gen, input.mode)
    if (input.mode === 'speech') {
      const { settings } = input
      return this.runStartGenerate(
        gen,
        this.speechTasks,
        (signal) =>
          createTask(
            TaskType.GenerateSpeech,
            { settings: { ...settings, category: SoundCategory.Speech, tone: settings.tone ?? undefined } },
            signal
          ),
        (taskId, replaceCurrent) =>
          runCommit(() => {
            gen.setMode('speech')
            gen.speechVersions.push({ taskId, settings }, replaceCurrent)
          })
      )
    }
    const { settings } = input
    return this.runStartGenerate(
      gen,
      this.soundTasks,
      (signal) =>
        createTask(TaskType.GenerateSound, { settings: toSoundGenSettings(settings), n: soundCandidateCount }, signal),
      (taskId, replaceCurrent) =>
        runCommit(() => {
          gen.setMode('sound')
          gen.soundVersions.push({ taskId, settings, soundIndex: null }, replaceCurrent)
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
  startGenerate(gen: BackdropGen, input: BackdropGenSubmitInput, runCommit?: GenCommitRunner): Promise<void>
  startGenerate(gen: SoundGen, input: SoundGenSubmitInput, runCommit?: GenCommitRunner): Promise<void>
  async startGenerate(
    gen: Gen,
    input?: CostumeGenSubmitInput | AnimationGenSubmitInput | BackdropGenSubmitInput | SoundGenSubmitInput,
    runCommit: GenCommitRunner = (commit) => commit()
  ) {
    const { completion } =
      gen instanceof BackdropGen
        ? await this.startBackdropTask(gen, input as BackdropGenSubmitInput, runCommit)
        : gen instanceof SoundGen
          ? await this.startSoundTask(gen, input as SoundGenSubmitInput, runCommit)
          : await this.startGenerateTask(gen, input as CostumeGenSubmitInput | AnimationGenSubmitInput, runCommit)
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
  async cancel(gen: Gen) {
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

    const mediaCancels =
      pendingTaskId != null
        ? [cancelTaskBestEffort(pendingTaskId)]
        : this.getCurrentTasks(gen).map(({ store, taskId }) => store.cancel(taskId))
    await Promise.all([...mediaCancels, extractTask?.tryCancel()])
  }

  async cancelSprite(sprite: Sprite) {
    await Promise.all([
      ...sprite.costumeGens.map((g) => this.cancel(g)),
      ...sprite.animationGens.map((g) => this.cancel(g))
    ])
  }

  async cancelSpriteGen(spriteGen: SpriteGen) {
    await Promise.all([
      ...spriteGen.costumes.map((g) => this.cancel(g)),
      ...spriteGen.animations.map((g) => this.cancel(g))
    ])
  }

  private genPosProviderMap = shallowReactive(new Map<AssetType, GenPosProvider<AssetType>[]>())
  registerGenPosProvider<T extends AssetType>(type: T, provider: GenPosProvider<T>) {
    const providers = this.genPosProviderMap.get(type) ?? []
    this.genPosProviderMap.set(type, [...providers, provider])
    return () => {
      this.genPosProviderMap.set(
        type,
        (this.genPosProviderMap.get(type) ?? []).filter((p) => p !== provider)
      )
    }
  }
  /**
   * Retrieves the position for the given generation.
   * Acts as a consumer of positions, returning the result from a registered provider
   * for the generation's asset type, or null if no providers are available.
   */
  async getGenPos<T extends AssetType>(assetType: T, gen: AssetGenModel<T>) {
    const providers = this.genPosProviderMap.get(assetType) ?? []
    const provider = providers.at(-1)
    return provider != null ? provider(gen) : null
  }
}
