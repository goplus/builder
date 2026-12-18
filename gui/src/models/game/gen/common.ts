import { computed, markRaw, reactive, shallowRef, toValue, type ComputedRef, type ShallowRef } from 'vue'
import { ActionException, Cancelled, capture, DefaultException, Exception } from '@/utils/exception'
import { Disposable, mergeSignals, promiseForSignal } from '@/utils/disposable'
import type { LocaleMessage } from '@/utils/i18n'
import { ProgressReporter } from '@/utils/progress'
import { ArtStyle, Perspective, SpriteCategory } from '@/apis/common'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import * as aigcApis from '@/apis/aigc'
import {
  isTerminalTaskStatus,
  TaskErrorReason,
  TaskEventType,
  TaskStatus,
  TaskType,
  type ProjectSettings,
  type SpriteSettings,
  type Task as TaskData,
  type TaskError,
  type TaskParams,
  type TaskResult
} from '@/apis/aigc'
import type { GameProject } from '../project'
import type { Sprite } from '../sprite'

export function getProjectSettings(project: GameProject): ProjectSettings {
  return {
    name: project.name ?? '',
    description: project.description ?? '',
    // TODO: consider saving inferred settings to project extraSettings?
    artStyle: project.extraSettings?.artStyle ?? inferProjectArtStyle(project),
    perspective: project.extraSettings?.perspective ?? inferProjectPerspective(project)
  }
}

/** Infers the project's art style by finding the majority art style among all sprites and backdrops. */
function inferProjectArtStyle(project: GameProject): ArtStyle {
  const assetArtStyles = [...project.sprites, ...project.stage.backdrops]
    .map((a) => a.assetMetadata?.extraSettings?.artStyle)
    .filter((as) => as != null)
  return majorityOf(assetArtStyles) ?? ArtStyle.Unspecified
}

/** Infers the project's perspective by finding the majority perspective among all sprites and backdrops. */
function inferProjectPerspective(project: GameProject): Perspective {
  const assetPerspectives = [...project.sprites, ...project.stage.backdrops]
    .map((a) => a.assetMetadata?.extraSettings?.perspective)
    .filter((p) => p != null)
  return majorityOf(assetPerspectives) ?? Perspective.Unspecified
}

export type StoredGenVersions<SV> = {
  items: SV[]
  /** Present only in older saves; the viewed version is transient and no longer exported. */
  index?: number
}

/** Ordered list of generation snapshots with a selectable current index. */
export class GenVersions<V> {
  items: V[] = []
  index = -1

  constructor(items: V[] = [], index = -1) {
    this.items = [...items]
    this.index = this.items.length === 0 ? -1 : Math.min(Math.max(Math.trunc(index), 0), this.items.length - 1)
    return reactive(this) as this
  }

  get current(): V | null {
    return this.items[this.index] ?? null
  }

  updateCurrent(updates: Partial<V>) {
    if (this.current != null) Object.assign(this.current, updates)
  }

  /**
   * Appends a new version after truncating any redo branch.
   * When `replaceCurrent` is true (e.g. retrying after a failed version), truncates from `index`
   * so failed attempts do not remain in version history.
   */
  push(version: V, replaceCurrent = false) {
    const cutAt = replaceCurrent ? this.index : this.index + 1
    this.items.splice(Math.max(0, cutAt))
    this.items.push(version)
    this.index = this.items.length - 1
  }

  /** Removes the currently selected version and steps back to the previous one if present. */
  popCurrent() {
    if (this.index < 0) return
    this.items.splice(this.index, 1)
    this.index = Math.min(this.index - 1, this.items.length - 1)
  }

  private select(index: number): V | null {
    const version = this.items[index]
    if (version == null) return null
    this.index = index
    return version
  }

  previous(): V | null {
    return this.select(this.index - 1)
  }

  next(): V | null {
    return this.select(this.index + 1)
  }

  discard(): V | null {
    const initial = this.items[0]
    if (initial == null) return null
    this.index = -1
    this.items.splice(0)
    return initial
  }

  export<SV>(exportItem: (item: V, index: number) => SV): StoredGenVersions<SV> {
    return { items: this.items.map((item, i) => exportItem(item, i)) }
  }

  static load<V, SV>(stored: StoredGenVersions<SV> | null | undefined, loadItem: (item: SV) => V): GenVersions<V> {
    if (stored == null || !Array.isArray(stored.items)) return new GenVersions()
    const items = stored.items.map((item) => loadItem(item))
    // The viewed version is transient browsing state; honor older saves, otherwise start from the latest.
    const index = typeof stored.index === 'number' && Number.isFinite(stored.index) ? stored.index : items.length - 1
    return new GenVersions(items, index)
  }
}

export function getSpriteSettings(sprite: Sprite): SpriteSettings {
  const extraSettings = sprite.assetMetadata?.extraSettings ?? null
  return {
    name: sprite.name ?? '',
    category: (extraSettings?.category as SpriteCategory | undefined) ?? SpriteCategory.Unspecified,
    description: sprite.assetMetadata?.description ?? '',
    artStyle: extraSettings?.artStyle ?? ArtStyle.Unspecified,
    perspective: extraSettings?.perspective ?? Perspective.Unspecified
  }
}

export type PhaseState<R> =
  | {
      status: 'initial'
      result?: null
      error?: null
      timeLeft?: null
    }
  | {
      status: 'running'
      result?: null
      error?: null
      /** Estimated time left in milliseconds, derived from task progress reports. `null` if unknown. */
      timeLeft: number | null
    }
  | {
      status: 'finished'
      result: R
      error?: null
      timeLeft?: null
    }
  | {
      status: 'failed'
      result?: null
      error: Exception
      timeLeft?: null
    }

// Note: it's not the Phase's responsibility to ensure the `result` in state is serializable.
// The caller should handle the serialization when necessary.
export type PhaseSerialized<R> = {
  state: PhaseState<R>
  actionName: LocaleMessage
}

/** Maps the `result` in given serialized `Phase` using the given function. */
export function mapPhaseResult<R, T>(serialized: PhaseSerialized<R>, fn: (input: R) => T): PhaseSerialized<T> {
  const { state, actionName } = serialized
  if (state.status !== 'finished') return { state, actionName }
  return { state: { ...state, result: fn(state.result) }, actionName }
}

export const initialPhaseState: PhaseState<never> = { status: 'initial' }

/** `Phase` tracks the state of an asynchronous process. */
export class Phase<R> {
  private exportedState: ComputedRef<PhaseState<R>>
  private runId = 0

  constructor(
    /**
     * The name of the action being tracked, used for error messages.
     * For example, "generate video" or "extract frames".
     */
    private actionName: LocaleMessage,
    public state: PhaseState<R> = initialPhaseState
  ) {
    const reactiveThis = reactive(this) as this
    // Memoize the exported state so transient transitions (`initial` / `running` / `failed`) keep returning the same
    // `initialPhaseState` reference; otherwise passive task recovery settling to `failed` would trigger export
    // watchers and falsely mark a viewer's `EditingMode.EffectFree` session dirty.
    this.exportedState = computed(() => {
      const { state } = reactiveThis
      if (
        // It is complex to serialize the error (exception) object, so we choose not to save the failed state.
        // Using `initial` state instead to allow users to retry the action.
        state.status === 'failed' ||
        // We also opt not to save the running state, as it is not feasible for Phase to resume the running process (for example, calling an API).
        // Instead, we save it as the `initial` state, allowing the caller to determine whether to recover the process,
        // which will then set the phase state back to `running`.
        state.status === 'running' ||
        state.status === 'initial'
      ) {
        return initialPhaseState
      }
      return state
    })
    return reactiveThis
  }
  reset() {
    this.runId++
    this.state = initialPhaseState
  }
  /** Sets the phase directly to a finished state, discarding any in-flight run. */
  setResult(result: R) {
    this.runId++
    this.state = { status: 'finished', result }
  }
  /** Sets the phase directly to a failed state, discarding any in-flight run. */
  fail(err: unknown) {
    this.runId++
    this.handleError(err)
  }
  private handleError(err: unknown) {
    if (err instanceof Cancelled) {
      this.state = { status: 'failed', error: err }
    } else if (err instanceof TaskInaccessibleException) {
      this.state = {
        status: 'failed',
        error: new DefaultException({
          zh: `${this.actionName.zh}中断，请重试。`,
          en: `Could not continue to ${this.actionName.en}. Please try again.`
        })
      }
    } else {
      const ae = new ActionException(err, {
        zh: `${this.actionName.zh}失败`,
        en: `Failed to ${this.actionName.en}`
      })
      this.state = { status: 'failed', error: ae }
      capture(err)
    }
  }
  private async _track(promise: Promise<R>, currentRun: number): Promise<R> {
    try {
      const result = await promise
      if (currentRun === this.runId) this.state = { status: 'finished', result }
      return result
    } catch (err) {
      if (currentRun === this.runId) this.handleError(err)
      throw err
    }
  }

  /** Tracks the state of the given promise without progress reporting. */
  async track(promise: Promise<R>): Promise<R> {
    const currentRun = ++this.runId
    this.state = { status: 'running', timeLeft: null }
    return this._track(promise, currentRun)
  }

  /**
   * Runs given function and tracks its state.
   * The function receives a `ProgressReporter` which updates `state.timeLeft`.
   */
  async run(fn: (reporter: ProgressReporter) => Promise<R>): Promise<R> {
    const currentRun = ++this.runId
    const reporter = new ProgressReporter((p) => {
      if (currentRun === this.runId && this.state.status === 'running' && p.timeLeft != null) {
        // Mutate the existing state object to avoid triggering unnecessary reactivity
        this.state.timeLeft = p.timeLeft
      }
    })
    this.state = { status: 'running', timeLeft: null }
    return this._track(fn(reporter), currentRun)
  }

  static load<R>(serialized: PhaseSerialized<R>): Phase<R> {
    return new Phase(serialized.actionName, serialized.state)
  }

  export(): PhaseSerialized<R> {
    return { state: toValue(this.exportedState), actionName: this.actionName }
  }
}

const taskErrorMessages: Record<TaskErrorReason, LocaleMessage> = {
  [TaskErrorReason.InvalidInput]: {
    en: 'The input provided is invalid',
    zh: '提供的输入无效'
  },
  [TaskErrorReason.ContentPolicyViolation]: {
    en: 'The generated content violates our content policy',
    zh: '生成的内容违反了我们的内容政策'
  },
  [TaskErrorReason.GenerationFailed]: {
    en: 'The content generation failed',
    zh: '内容生成失败'
  },
  [TaskErrorReason.Timeout]: {
    en: 'The content generation timed out',
    zh: '内容生成超时'
  },
  [TaskErrorReason.ServiceUnavailable]: {
    en: 'The service is currently unavailable',
    zh: '服务当前不可用'
  },
  [TaskErrorReason.InternalError]: {
    en: 'An internal error occurred',
    zh: '发生内部错误'
  }
}

export class TaskException extends Exception {
  name = 'TaskException'
  userMessage: LocaleMessage | null
  taskId: string
  reason: TaskErrorReason

  constructor(taskId: string, { message, reason }: TaskError) {
    super(`[ID=${taskId}][${reason}] ${message}`)
    this.taskId = taskId
    this.reason = reason
    this.userMessage = taskErrorMessages[reason] ?? null
  }
}

export class TaskInaccessibleException extends Exception {
  name = 'TaskInaccessibleException'
  userMessage: LocaleMessage = {
    en: 'Task was interrupted. Please try again.',
    zh: '任务已中断，请重试。'
  }

  constructor(public taskId: string) {
    super(`[ID=${taskId}] task inaccessible`)
  }
}

function isTaskInaccessible(err: unknown) {
  return (
    err instanceof ApiException &&
    (err.code === ApiExceptionCode.errorNotFound || err.code === ApiExceptionCode.errorUnauthorized)
  )
}

function applyTaskEvent<T extends TaskType>(data: TaskData<T>, event: aigcApis.TaskEvent) {
  switch (event.type) {
    case TaskEventType.Snapshot:
      Object.assign<TaskData<T>, TaskData<T>>(data, event.data as TaskData<T>)
      break
    case TaskEventType.Completed:
      data.status = TaskStatus.Completed
      data.result = event.data.result as TaskResult<T>
      break
    case TaskEventType.Failed:
      data.status = TaskStatus.Failed
      data.error = event.data.error
      break
    case TaskEventType.Cancelling:
      data.status = TaskStatus.Cancelling
      break
    case TaskEventType.Cancelled:
      data.status = TaskStatus.Cancelled
      break
  }
}

function reportTaskProgress(type: TaskType, createdAt: string, reporter: ProgressReporter, signal: AbortSignal) {
  const elapsed = Date.now() - new Date(createdAt).getTime()
  const taskDurationMs = taskDurations[type] * 1000
  const timeLeft = Math.max(1000, taskDurationMs - elapsed)
  // startAutoReport reports percentage: 0 synchronously, so Phase.run sets state.timeLeft immediately
  reporter.startAutoReport(timeLeft, { signal })
}

function resolveTerminalTask<T extends TaskType>(data: TaskData<T>): TaskResult<T> {
  if (data.status === TaskStatus.Completed) return data.result!
  if (data.status === TaskStatus.Failed) throw new TaskException(data.id, data.error!)
  if (data.status === TaskStatus.Cancelled) throw new Cancelled('task cancelled')
  throw new Error('unexpected task status: ' + data.status)
}

/** Runs `fn` raced against `signal` so aborting rejects immediately even if underlying work ignores the signal. */
export async function runWithSignal<T>(signal: AbortSignal, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  signal.throwIfAborted()
  return Promise.race([fn(signal), promiseForSignal(signal)])
}

/** Cancels a task on the backend without throwing; returns true if the server reported it inaccessible. */
export async function cancelTaskBestEffort(
  taskId: string,
  apis: Pick<TaskApis, 'cancelTask'> = aigcApis
): Promise<boolean> {
  try {
    await apis.cancelTask(taskId)
    return false
  } catch (err) {
    if (isTaskInaccessible(err)) return true
    capture(err, `failed to cancel task ${taskId}`)
    return false
  }
}

/** Estimated duration (in seconds) for each task type. null means duration is unknown. */
export const taskDurations: Record<TaskType, number> = {
  [TaskType.RemoveBackground]: 5,
  [TaskType.GenerateCostume]: 15,
  [TaskType.GenerateAnimationVideo]: 180,
  [TaskType.ExtractVideoFrames]: 12,
  [TaskType.GenerateBackdrop]: 15
}

export type TaskApis = Pick<typeof aigcApis, 'createTask' | 'cancelTask' | 'subscribeTaskEvents'>

export type TaskSerialized<T extends TaskType> = {
  type: T
  data: TaskData<T> | null
}

/** `Task` manages the lifecycle and state of an AIGC task. */
export class Task<T extends TaskType> extends Disposable {
  /** Runtime flag set when the task is inaccessible on the server (e.g. expired or owned by another user). */
  private inaccessible = false

  constructor(
    private type: T,
    public data: TaskData<T> | null = null,
    private apis: TaskApis = aigcApis
  ) {
    super()
  }

  async untilCompleted(reporter?: ProgressReporter) {
    const ctrl = new AbortController()
    const signal = mergeSignals(this.getSignal(), ctrl.signal)
    try {
      return await runWithSignal(signal, (s) => this.waitForCompletion(s, reporter))
    } finally {
      ctrl.abort()
    }
  }

  private async waitForCompletion(signal: AbortSignal, reporter?: ProgressReporter) {
    const data = this.data
    if (data == null) throw new Error('task not started')
    if (this.inaccessible) throw new TaskInaccessibleException(data.id)
    if (reporter != null && !isTerminalTaskStatus(data.status)) {
      reportTaskProgress(this.type, data.createdAt, reporter, signal)
    }
    if (!isTerminalTaskStatus(data.status)) {
      try {
        for await (const event of this.apis.subscribeTaskEvents(data.id, signal)) {
          applyTaskEvent(data, event)
          if (isTerminalTaskStatus(data.status)) break
        }
      } catch (err) {
        if (isTaskInaccessible(err)) {
          this.inaccessible = true
          throw new TaskInaccessibleException(data.id)
        }
        throw err
      }
    }
    reporter?.report(1)
    return resolveTerminalTask(data)
  }

  /** Start task with given parameters. */
  async start(params: TaskParams<T>) {
    const signal = this.getSignal()
    this.inaccessible = false
    this.data = await this.apis.createTask(this.type, params, signal)
  }

  /**
   * Cancel the task if cancelable (started while not in terminal state).
   * Note:
   * - The cancellation request will not be aborted even if this task instance is disposed.
   * - No exception will be thrown even if the cancellation request fails.
   */
  async tryCancel() {
    if (this.data == null || isTerminalTaskStatus(this.data.status) || this.inaccessible) return
    // We are not using `this.getSignal()` here to avoid aborting the "task cancellation" request itself when task is disposed.
    // It is usual to call `dispose()` right after calling `tryCancel()` and we should not increase the burden of the caller.
    if (await cancelTaskBestEffort(this.data.id, this.apis)) {
      this.inaccessible = true
    }
  }

  static load<T extends TaskType>(serialized: TaskSerialized<T>, apis: TaskApis = aigcApis): Task<T> {
    return new Task(serialized.type, serialized.data, apis)
  }

  export(): TaskSerialized<T> {
    return { type: this.type, data: this.data }
  }
}

type GenTaskEntry<R> = {
  taskId: string
  phase: Phase<R>
  watchers: number
  terminal: boolean
  controller: AbortController | null
}

const activeTaskStores = new Set<{ clear(): void }>()

/** Clears all session-level generation task caches. Intended for test isolation. */
export function clearGenTaskCache() {
  for (const store of activeTaskStores) store.clear()
}

/**
 * Session-level reactive store mapping `taskId` to its runtime `Phase<R>`.
 * Keeps task progress and results out of History-managed models so Undo/Redo and
 * version switching read results immediately without mutating exported files.
 */
export class GenTaskStore<T extends TaskType, R> {
  private entries = new Map<string, GenTaskEntry<R>>()

  constructor(
    private type: T,
    readonly actionName: LocaleMessage,
    private extractResult: (result: TaskResult<T>) => R,
    readonly apis: TaskApis = aigcApis
  ) {
    activeTaskStores.add(this)
  }

  /** Registers a newly created task and starts streaming its events in the background. */
  register(data: TaskData<T>): Promise<R> {
    const previous = this.entries.get(data.id)
    previous?.controller?.abort(new Cancelled('task replaced'))

    const controller = new AbortController()
    const entry: GenTaskEntry<R> = {
      taskId: data.id,
      phase: new Phase(this.actionName),
      watchers: previous?.watchers ?? 0,
      terminal: false,
      controller
    }
    this.entries.set(data.id, entry)
    return this.streamKnownTask(entry, { ...data }, controller.signal)
  }

  /**
   * Acquires the reactive `Phase<R>` for `taskId`.
   * Returns cached state immediately on hit; on cold load probes the server silently
   * so already-completed tasks transition directly to `finished` without flashing `running`.
   */
  acquire(taskId: string): Phase<R> {
    const existing = this.entries.get(taskId)
    if (existing != null) {
      existing.watchers++
      return existing.phase
    }
    const controller = new AbortController()
    const entry: GenTaskEntry<R> = {
      taskId,
      phase: new Phase(this.actionName),
      watchers: 1,
      terminal: false,
      controller
    }
    this.entries.set(taskId, entry)
    void this.probeTask(entry, controller.signal)
    return entry.phase
  }

  /** Releases one observer of `taskId`, stopping active SSE streams once no observer remains. */
  release(taskId: string) {
    const entry = this.entries.get(taskId)
    if (entry == null) return
    entry.watchers = Math.max(0, entry.watchers - 1)
    if (entry.watchers === 0 && !entry.terminal) {
      entry.controller?.abort(new Cancelled('task released'))
      entry.controller = null
      this.entries.delete(taskId)
    }
  }

  /** Cancels a running task on the server and aborts its local stream. */
  async cancel(taskId: string) {
    const entry = this.entries.get(taskId)
    if (entry?.terminal) return
    if (entry != null) {
      const reason = new Cancelled('task cancelled')
      entry.terminal = true
      entry.controller?.abort(reason)
      entry.controller = null
      if (entry.phase.state.status === 'running' || entry.phase.state.status === 'initial') {
        entry.phase.fail(reason)
      }
    }
    await cancelTaskBestEffort(taskId, this.apis)
  }

  clear() {
    const reason = new Cancelled('task cache cleared')
    for (const entry of this.entries.values()) {
      entry.controller?.abort(reason)
      entry.controller = null
    }
    this.entries.clear()
  }

  private async nextEvent(iterator: AsyncIterator<aigcApis.TaskEvent>, taskId: string, signal: AbortSignal) {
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
    iterator: AsyncIterator<aigcApis.TaskEvent>,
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
        entry.terminal = true
        entry.controller = null
      }
      throw err
    } finally {
      await iterator.return?.(undefined).catch(() => {})
    }
  }

  private streamKnownTask(entry: GenTaskEntry<R>, data: TaskData<T>, signal: AbortSignal): Promise<R> {
    const iterator = this.apis.subscribeTaskEvents(entry.taskId, signal)[Symbol.asyncIterator]()
    return this.streamFromIterator(entry, data, iterator, signal)
  }

  private async probeTask(entry: GenTaskEntry<R>, signal: AbortSignal): Promise<void> {
    const iterator = this.apis.subscribeTaskEvents(entry.taskId, signal)[Symbol.asyncIterator]()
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
      // A probe failure (offline, expired or inaccessible task) is not a terminal task state:
      // drop the entry so a later acquire re-probes instead of serving a stale failure.
      this.entries.delete(entry.taskId)
    } finally {
      if (!handedOff) await iterator.return?.(undefined).catch(() => {})
    }
  }
}

/**
 * Per-instance lifecycle helper pairing pre-task preparation (`startPhase`, e.g. reference upload
 * and `createTask`) with observing the current version's task in `GenTaskStore`.
 * Marked raw so Vue's `reactive()` wrapper on parent models does not proxy `AbortController`.
 */
export class GenTaskTracker<T extends TaskType, R> {
  private startPhase: Phase<void>
  private startRunId = 0
  private startController: AbortController | null = null
  private pendingTaskId: string | null = null
  private observedTaskId: string | null = null
  private observedTaskPhase: ShallowRef<Phase<R> | null> = shallowRef(null)

  constructor(
    private store: GenTaskStore<T, R>,
    private ownerSignal: AbortSignal
  ) {
    this.startPhase = new Phase(store.actionName)
    return markRaw(this)
  }

  get state(): PhaseState<R> {
    if (this.startPhase.state.status === 'running' || this.startPhase.state.status === 'failed') {
      return this.startPhase.state
    }
    return this.observedTaskPhase.value?.state ?? initialPhaseState
  }

  get isStartFailed() {
    return this.startPhase.state.status === 'failed'
  }

  get isObservedFailed() {
    return this.observedTaskPhase.value?.state.status === 'failed'
  }

  get isObservedRunning() {
    return this.observedTaskId != null && this.observedTaskPhase.value?.state.status === 'running'
  }

  get isStarting() {
    return this.startController != null
  }

  resetStart() {
    this.startPhase.reset()
  }

  abortStart() {
    this.startRunId++
    this.startController?.abort(new Cancelled('task cancelled'))
    this.startController = null
    this.pendingTaskId = null
  }

  observe(taskId: string | null) {
    if (taskId === this.observedTaskId) return
    const prevTaskId = this.observedTaskId
    // Acquire before releasing so Undo/Redo and version transitions never drop watchers prematurely.
    if (taskId != null) {
      this.observedTaskId = taskId
      this.observedTaskPhase.value = this.store.acquire(taskId)
    } else {
      this.observedTaskId = null
      this.observedTaskPhase.value = null
    }
    if (prevTaskId != null) this.store.release(prevTaskId)
  }

  /**
   * Cancels any running work, runs `create` (e.g. reference upload + `createTask`),
   * registers the created task in the store, invokes `commit` to record the new version,
   * and switches observation to that task.
   */
  async start(
    create: (signal: AbortSignal) => Promise<TaskData<T>>,
    commit: (taskId: string, replaceCurrent: boolean) => void | Promise<void>
  ): Promise<{ completion: Promise<R> }> {
    this.abortStart()
    if (this.isObservedRunning) {
      void this.store.cancel(this.observedTaskId!)
    }

    const runId = ++this.startRunId
    const controller = new AbortController()
    this.startController = controller
    const signal = mergeSignals(this.ownerSignal, controller.signal)

    // Keep the start handle until the created task is registered, so cancellation and disposal
    // can still reach it while `commit` (e.g. a history action) is pending.
    const clearStartHandle = () => {
      if (this.startRunId === runId) {
        this.startController = null
        this.pendingTaskId = null
      }
    }

    let createdTask!: TaskData<T>
    try {
      await this.startPhase.track(
        runWithSignal(signal, async (s) => {
          createdTask = await create(s)
          if (this.startRunId === runId) this.pendingTaskId = createdTask.id
          if (s.aborted) {
            await cancelTaskBestEffort(createdTask.id, this.store.apis)
            s.throwIfAborted()
          }
        })
      )
    } catch (err) {
      clearStartHandle()
      // User-initiated cancellation returns to the initial state instead of surfacing as a failure.
      if (err instanceof Cancelled && signal.aborted) this.startPhase.reset()
      throw err
    }

    const replaceCurrent = this.isObservedFailed
    try {
      await commit(createdTask.id, replaceCurrent)
    } catch (err) {
      clearStartHandle()
      await cancelTaskBestEffort(createdTask.id, this.store.apis)
      if (err instanceof Cancelled) this.startPhase.reset()
      else this.startPhase.fail(err)
      throw err
    }
    clearStartHandle()
    if (signal.aborted) {
      // Cancelled or disposed while `commit` was pending: cancel the created task instead of observing it.
      await cancelTaskBestEffort(createdTask.id, this.store.apis)
      if (this.startRunId === runId) this.startPhase.reset()
      throw signal.reason instanceof Cancelled ? signal.reason : new Cancelled('task cancelled')
    }
    const completion = this.store.register(createdTask)
    this.observe(createdTask.id)
    this.startPhase.reset()
    return { completion }
  }

  async cancel() {
    const pendingTaskId = this.pendingTaskId
    this.abortStart()
    if (pendingTaskId != null) {
      await cancelTaskBestEffort(pendingTaskId, this.store.apis)
    } else if (this.isObservedRunning) {
      await this.store.cancel(this.observedTaskId!)
    }
  }

  dispose() {
    this.abortStart()
    this.observe(null)
  }
}

/** Returns the majority value (appears more than half) in the array, or null if none exists. */
export function majorityOf<T>(values: T[]): T | null {
  const counts = new Map<T, number>()
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  const majorityCount = Math.floor(values.length / 2) + 1
  for (const [v, count] of counts) {
    if (count >= majorityCount) {
      return v
    }
  }
  return null
}
