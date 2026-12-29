import { ref, toValue, type WatchSource, watch, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { Disposable, getCleanupSignal, promiseForSignal, type Disposer } from '@/utils/disposable'
import type { ProgressReporter } from '@/utils/progress'
import { Cancelled, capture } from '@/utils/exception'
import { timeout, until } from '@/utils/utils'
import Mutex from '@/utils/mutex'
import type { IProject, ProjectSerialized } from '@/models/project'
import type { CloudRecordWithLocalBackup } from '@/models/common/cloud/storage'
import { useConfirmDialogWithResult } from '@/components/ui'
import { getProjectEditorRoute } from '@/apps/xbuilder/router'
import { History } from '../history'

export type AutoUpdateContext = { isInit: boolean; signal: AbortSignal }

/** Editor-owned automatic work. Start or schedule a round synchronously. Only flush waits for it. */
export interface IAutoUpdater {
  /** Called once on initialization and after each edit. Check signal under the session lock before writing. */
  update(ctx: AutoUpdateContext): void
  /** Skip any debounce and await this round. Do not start a new round or flush the session recursively. */
  flush(): Promise<void>
}

export enum SavingState {
  Pending,
  InProgress,
  Completed,
  Failed
}

/** Observe a save without depending on its storage or controlling its lifecycle. */
export interface ISaving {
  readonly state: SavingState
  readonly error: unknown
}

/** One snapshot's save attempts. Only CloudEditing drives the task's lifecycle. */
class Saving implements ISaving {
  private stateRef = ref(SavingState.Pending)
  get state() {
    return this.cloudRecord.conflict == null ? this.stateRef.value : SavingState.Failed
  }

  private errorRef = shallowRef<unknown | null>(null)
  get error() {
    return this.cloudRecord.conflict ?? this.errorRef.value
  }

  private readonly controller = new AbortController()

  constructor(
    readonly project: ProjectSerialized,
    private cloudRecord: CloudRecordWithLocalBackup,
    private isOnline: WatchSource<boolean>
  ) {}

  async start() {
    await timeout(1500, this.controller.signal)
    await this.saveToCloudWithRetry()
  }

  private async saveToCloudOnce(): Promise<void> {
    const { signal } = this.controller
    signal.throwIfAborted()
    this.errorRef.value = null
    this.stateRef.value = SavingState.InProgress
    try {
      await this.cloudRecord.write(this.project, signal)
      signal.throwIfAborted()
      this.stateRef.value = SavingState.Completed
    } catch (error) {
      this.errorRef.value = error
      this.stateRef.value = SavingState.Failed
      throw error
    }
  }

  private saveToCloudPromise: Promise<void> | null = null

  private saveToCloud(): Promise<void> {
    if (this.stateRef.value === SavingState.Completed) return Promise.resolve()
    return (this.saveToCloudPromise ??= this.saveToCloudOnce().finally(() => (this.saveToCloudPromise = null)))
  }

  private async saveToCloudWithRetry(): Promise<void> {
    const { signal } = this.controller
    while (true) {
      const online = toValue(this.isOnline)
      try {
        // The first attempt also protects offline and conflicted drafts.
        await this.saveToCloud()
        return
      } catch (error) {
        if (signal.aborted || this.cloudRecord.conflict != null) return
        if (online) {
          capture(error, 'Failed to save project to cloud')
          await timeout(5000, signal)
        }
        await until(this.isOnline, signal)
      }
    }
  }

  flush() {
    return this.saveToCloud()
  }

  cancel() {
    this.controller.abort(new Cancelled('Save superseded'))
  }
}

export enum EditingMode {
  /**
   * Updates will be saved automatically.
   * The default mode.
   */
  AutoSave,
  /**
   * Edits still participate in history and dirty tracking, but are not written back.
   * Typically when editing a project that is not owned by the user.
   */
  EffectFree
}

type LoadProjectContext = { reporter: ProgressReporter; signal: AbortSignal }

/**
 * One working copy, shared by the root editor and its embedded editors.
 * The session coordinates edits, registered updaters and persistence of the root.
 * Editors supply project-specific work. Storage handles how each snapshot is written.
 */
export interface IEditing {
  /**
   * Serialize project mutations and reads that require a consistent working copy, such as
   * taking a snapshot for saving. Even a synchronous write can interrupt an async edit.
   * Use history.doAction for undoable changes and mutex.runExclusive for other writes and
   * consistent reads. Never reacquire the lock within a transaction.
   *
   * UI decisions that can use the current state, such as checking dirty before prompting
   * the user to leave, read it directly without waiting for pending edits.
   *
   * Keep transactions short. Wait for user input, network requests and expensive work
   * outside the lock. Recheck that the result still applies under the lock before writing it.
   */
  readonly mutex: Mutex
  /** Use doAction for undoable edits. One step restores the root, including embedded projects. */
  readonly history: History
  readonly mode: EditingMode
  /** The current snapshot differs from the session baseline, including in EffectFree mode. */
  readonly dirty: boolean
  /** Observe the current snapshot's task. Use flushSaving() to request a save. */
  readonly saving: ISaving | null
  /** Initialize the root before tracking changes. Preloaded working copies may skip this. */
  loadProject(ctx: LoadProjectContext): Promise<void>
  /** Initialize once after loading. A recovered draft starts dirty. */
  init(): void
  /** Register for initialization and subsequent edits. Unregister when the editor goes away. */
  registerUpdater(updater: IAutoUpdater): Disposer
  /** Wait for queued transactions, then flush the entire session outside the lock. */
  flushEdits(): Promise<void>
  /** Finish edits and immediately persist the root in AutoSave mode. Call outside transactions. */
  flushSaving(): Promise<void>
  /** Accept the current snapshot as the baseline without a write, e.g. after Save As in EffectFree mode. */
  resetDirty(): void
  dispose(): void
}

/** Schedule, retry and supersede saves. CloudRecord owns revisions, conflicts and backup consistency. */
export class CloudEditing extends Disposable implements IEditing {
  /** See {@link IEditing.mutex} for when to acquire the session lock. */
  readonly mutex = new Mutex()
  readonly history: History

  constructor(
    private readonly project: IProject,
    private isOnline: WatchSource<boolean>,
    private uiHelpers: ReturnType<typeof useUIHelpersForLoadingProject>,
    private readonly cloudRecord: CloudRecordWithLocalBackup | null = null
  ) {
    super()
    this.history = new History(project, this.mutex)
    this.addDisposable(this.history)
    this.addDisposer(() => {
      for (const round of this.updaters.values()) round?.abort(new Cancelled('Editing disposed'))
      this.updaters.clear()
    })
  }

  private readonly updaters = new Map<IAutoUpdater, AbortController | null>()

  registerUpdater(updater: IAutoUpdater) {
    this.getSignal().throwIfAborted()
    if (this.updaters.has(updater)) throw new Error('Updater already registered')
    this.updaters.set(updater, null)
    if (this.initialized) this.startUpdate(updater, true)
    return () => {
      this.updaters.get(updater)?.abort(new Cancelled('Updater unregistered'))
      this.updaters.delete(updater)
    }
  }

  // Called under the history lock. Schedule each updater without waiting for its work.
  private onEdit() {
    for (const updater of this.updaters.keys()) this.startUpdate(updater, false)
  }

  private startUpdate(updater: IAutoUpdater, isInit: boolean) {
    this.updaters.get(updater)?.abort(new Cancelled('Edit superseded'))
    const round = new AbortController()
    this.updaters.set(updater, round)
    try {
      updater.update({ isInit, signal: round.signal })
    } catch (error) {
      capture(error, 'Failed to start automatic update')
    }
  }

  async flushEdits() {
    const signal = this.getSignal()
    await this.mutex.runExclusive(() => signal.throwIfAborted())
    // Updaters acquire this same lock to apply results. Start them together after releasing it.
    const tasks = Array.from(this.updaters.keys(), async (updater) => {
      let round
      while ((round = this.updaters.get(updater))) {
        try {
          await Promise.race([updater.flush(), promiseForSignal(round.signal)])
          if (round === this.updaters.get(updater)) return
        } catch (error) {
          if (!round.signal.aborted) {
            capture(error, 'Failed to complete automatic update')
            return
          }
        }
      }
    })
    await Promise.allSettled(tasks)
    signal.throwIfAborted()
  }

  get mode() {
    return this.cloudRecord?.isOwnedByCurrentUser ? EditingMode.AutoSave : EditingMode.EffectFree
  }

  /** Warm lazy files for later reads. This never changes the snapshot or gates a save. */
  private startAutoPreload() {
    this.addDisposer(
      watch(
        () => this.project.export().files,
        (files, _, onCleanup) => {
          const signal = getCleanupSignal(onCleanup)
          Object.values(files).forEach((file) => {
            if (file == null) return
            file.arrayBuffer(signal).catch((e) => {
              capture(e, 'Failed to preload file ' + file.name)
            })
          })
        },
        { immediate: true }
      )
    )
  }

  // A local draft is already dirty on open, before a clean snapshot exists.
  private saved = shallowRef<ProjectSerialized | 'unsaved' | null>(null)
  private initialized = false

  get dirty() {
    return this.saved.value != null && this.saved.value !== this.project.export()
  }

  resetDirty() {
    this.saved.value = this.project.export()
  }

  private savingRef = shallowRef<Saving | null>(null)

  get saving(): ISaving | null {
    const saving = this.savingRef.value
    return saving?.project === this.project.export() ? saving : null
  }

  async flushSaving() {
    if (!this.initialized || this.mode !== EditingMode.AutoSave) throw new Cancelled('Saving is unavailable')
    await this.flushEdits()
    // Recheck after each write, including changes the Vue watcher hasn't observed yet.
    while (true) {
      const saving = await this.mutex.runExclusive(() => {
        this.getSignal().throwIfAborted()
        if (this.mode !== EditingMode.AutoSave) throw new Cancelled('Saving is unavailable')
        return this.scheduleSaving()
      })
      if (saving == null) return
      try {
        await saving.flush()
      } catch (error) {
        if (this.saving === saving) throw error
      }
    }
  }

  private cancelSaving() {
    this.savingRef.value?.cancel()
    this.savingRef.value = null
  }

  // Called under the editing mutex. Only take the snapshot here, never wait for I/O.
  private scheduleSaving() {
    if (this.isDisposed || this.mode !== EditingMode.AutoSave || !this.dirty) return null
    if (this.saving != null) return this.savingRef.value
    this.cancelSaving()
    const saving = new Saving(this.project.export(), this.cloudRecord!, this.isOnline)
    this.savingRef.value = saving
    // Save without waiting for flushEdits(): slow maintenance (e.g. AI generation) would
    // also delay the local backup. Maintenance writes naturally schedule another save.
    // TODO: Revisit waiting for maintenance to reduce uploads if we can bound the delay
    // and avoid superseding this save with the maintenance changes it requested.
    void saving.start().catch((e) => capture(e, 'Failed to auto-save project'))
    return saving
  }

  private startAutoSave() {
    this.addDisposer(() => this.cancelSaving())
    this.addDisposer(
      watch(
        () => this.savingRef.value?.state,
        (state) => {
          if (state === SavingState.Completed) this.saved.value = this.savingRef.value!.project
        },
        { flush: 'sync' }
      )
    )
    this.addDisposer(
      watch(
        [() => this.project.export(), () => this.mode],
        ([, mode]) => {
          if (mode !== EditingMode.AutoSave) return this.cancelSaving()
          void this.mutex.runExclusive(() => this.scheduleSaving()).catch((e) => capture(e, 'Failed to schedule save'))
        },
        { immediate: true }
      )
    )
  }

  async loadProject({ reporter, signal }: LoadProjectContext) {
    const { cloudRecord } = this
    if (cloudRecord == null) return
    reporter.startAutoReport(1000, { signal })
    const { project: data, isBackup } = await cloudRecord.readWithLocalBackup(
      {
        version: this.mode === EditingMode.EffectFree ? 'publishedOrCurrent' : 'current',
        onOtherProjectBackup: async ({ owner, name }) => {
          const discard = await this.uiHelpers.confirmDiscardOtherBackup(cloudRecord.data.name, name)
          signal.throwIfAborted()
          if (discard) return 'discard'
          this.uiHelpers.openProject(owner, name)
          return 'cancel'
        },
        onStaleBackup: async () => ((await this.uiHelpers.confirmDiscardStaleBackup()) ? 'discard' : 'restore')
      },
      signal
    )
    signal.throwIfAborted()
    await this.project.load(data, signal)
    signal.throwIfAborted()
    reporter.report(1)
    if (isBackup) this.saved.value = 'unsaved'
  }

  init() {
    if (this.initialized) throw new Error('Editing already initialized')
    this.initialized = true
    // Updater writes change the snapshot but do not trigger another history action.
    this.history.on('action', () => this.onEdit())
    if (this.saved.value == null) this.resetDirty()
    for (const updater of this.updaters.keys()) this.startUpdate(updater, true)
    this.startAutoPreload()
    this.startAutoSave()
  }
}

/** A preloaded project without cloud data is edited without writing to a local backup or the cloud. */
export function useCreateEditing(isOnline: WatchSource<boolean> = useNetwork().isOnline) {
  const uiHelpers = useUIHelpersForLoadingProject()

  return (project: IProject, cloudRecord: CloudRecordWithLocalBackup | null = null) =>
    new CloudEditing(project, isOnline, uiHelpers, cloudRecord)
}

function useUIHelpersForLoadingProject() {
  const { t } = useI18n()
  const confirm = useConfirmDialogWithResult()
  const router = useRouter()

  function confirmDiscardOtherBackup(targetName: string, backupName: string) {
    return confirm({
      title: t({
        en: `Open project ${targetName}?`,
        zh: `打开项目 ${targetName}？`
      }),
      content: t({
        en: `There are unsaved changes for project ${backupName}. The changes will be discarded if you continue to open project ${targetName}. Are you sure to continue?`,
        zh: `项目 ${backupName} 存在未保存的变更，若继续打开项目 ${targetName}，项目 ${backupName} 的变更将被丢弃。确定继续吗？`
      }),
      cancelText: t({
        en: `Open project ${backupName}`,
        zh: `打开项目 ${backupName}`
      })
    })
  }

  function confirmDiscardStaleBackup() {
    return confirm({
      title: t({ en: 'Open the cloud version?', zh: '打开云端版本？' }),
      content: t({
        en: 'The local draft differs from the cloud version and cannot be saved to the cloud or published. Opening the cloud version discards the draft.',
        zh: '本地草稿与云端版本不一致，无法保存到云端或发布。打开云端版本会丢弃本地草稿。'
      }),
      cancelText: t({ en: 'Open local draft', zh: '打开本地草稿' }),
      confirmText: t({ en: 'Open cloud version', zh: '打开云端版本' })
    })
  }

  return {
    confirmDiscardOtherBackup,
    confirmDiscardStaleBackup,
    openProject(owner: string, name: string) {
      void router.push(getProjectEditorRoute(owner, name))
    }
  }
}
