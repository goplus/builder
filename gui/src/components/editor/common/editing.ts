import { shallowReactive, watchEffect, type WatchSource, watch, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { Disposable, getCleanupSignal } from '@/utils/disposable'
import { ProgressCollector, type ProgressReporter } from '@/utils/progress'
import { timeout, until } from '@/utils/utils'
import { Cancelled, capture, DefaultException, type Exception } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import type { IProject, ProjectSerialized } from '@/models/project'
import {
  cloudHelpers,
  type CloudHelpers as RawCloudHelpers,
  type CloudProjectData,
  type CloudProjectRecord
} from '@/models/common/cloud'
import { localHelpers, type CachedDraft } from '@/models/common/local'
import { useSignedIn, type SignedIn } from '@/stores/user'
import { useConfirmDialogWithResult } from '@/components/ui'
import { getProjectEditorRoute } from '@/apps/xbuilder/router'

export enum SavingState {
  Pending,
  InProgress,
  Completed,
  Failed
}

export interface ILocalCache {
  load(signal?: AbortSignal): Promise<CachedDraft | null>
  save(serialized: CachedDraft, signal?: AbortSignal): Promise<void>
  clear(): Promise<void>
}

export type CloudHelpers = Pick<RawCloudHelpers, 'load' | 'save'>

export interface Saving {
  readonly state: SavingState
  readonly error: unknown
}

class CloudSaving extends Disposable implements Saving {
  private stateRef = ref(SavingState.Pending)
  get state() {
    return this.editing.conflict == null ? this.stateRef.value : SavingState.Failed
  }

  private errorRef = shallowRef<unknown | null>(null)
  get error() {
    return this.editing.conflict ?? this.errorRef.value
  }

  constructor(
    readonly snapshot: ProjectSerialized,
    private cloudHelper: CloudHelpers,
    private editing: CloudEditing,
    private isOnline: WatchSource<boolean>
  ) {
    super()
  }

  async start() {
    timeout(1000, this.getSignal())
      .then(() => {
        if (this.stateRef.value !== SavingState.Completed) return this.saveToLocalCache()
      })
      .catch((e) => capture(e, 'Failed to save to local cache'))
    if (this.editing.conflict != null) return
    await timeout(1500, this.getSignal())
    await until(this.isOnline, this.getSignal()) // Wait until online
    await this.saveToCloudWithRetry()
  }

  private saveToLocalCachePromise: Promise<void> | null = null

  private saveToLocalCache() {
    return (this.saveToLocalCachePromise ??= this.editing.saveLocalCache(this.getSignal()))
  }

  refreshLocalCache() {
    if (this.stateRef.value === SavingState.Completed) return
    this.saveToLocalCachePromise = this.editing.saveLocalCache(this.getSignal())
    this.saveToLocalCachePromise.catch((e) => capture(e, 'Failed to refresh local cache'))
  }

  private async saveToCloudOnce(): Promise<void> {
    const signal = this.getSignal()
    await this.editing.writeToCloud(async () => {
      signal.throwIfAborted()
      this.errorRef.value = null
      this.stateRef.value = SavingState.InProgress
      const { project, mutex } = this.editing
      const serialized = await mutex.runExclusive(() => project.export(signal, { updateThumbnail: false }))
      signal.throwIfAborted()
      const record = await this.cloudHelper.save(serialized, { ...this.editing.requireRecord() }, signal)
      if (this.editing.isDisposed) return
      // An already dispatched write can commit after a newer edit supersedes it.
      if (signal.aborted || project.snapshot() !== this.snapshot) {
        this.editing.applyWriteMetadata(record)
        return
      }
      this.stateRef.value = SavingState.Completed
      this.editing.resetDirty()
      this.editing.applyWriteMetadata(record)
      void this.editing.clearLocalCache(signal).catch((e) => capture(e, 'Failed to clear local cache'))
    })
  }

  private saveToCloudPromise: Promise<void> | null = null

  private saveToCloud(): Promise<void> {
    if (this.state === SavingState.Completed) return Promise.resolve()
    if (this.saveToCloudPromise != null) return this.saveToCloudPromise
    const promise = this.saveToCloudOnce()
      .catch(async (error) => {
        if (this.editing.conflict != null) {
          await this.saveToLocalCache().catch((e) => capture(e, 'Failed to save to local cache'))
        } else if (!(error instanceof Cancelled)) {
          this.errorRef.value = error
          this.stateRef.value = SavingState.Failed
        }
        throw error
      })
      .finally(() => (this.saveToCloudPromise = null))
    this.saveToCloudPromise = promise
    return promise
  }

  private async saveToCloudWithRetry(): Promise<void> {
    while (true) {
      try {
        await this.saveToCloud()
        return
      } catch (err) {
        if (err instanceof Cancelled || this.editing.conflict != null) return
        capture(err, 'Failed to save project to cloud')
        await timeout(5000, this.getSignal())
      }
    }
  }

  flush() {
    return this.saveToCloud()
  }
}

export enum EditingMode {
  /**
   * Updates will be saved automatically.
   * The default mode.
   */
  AutoSave,
  /**
   * Updates stay in this editor.
   * Typically when editing a project that is not owned by the user.
   */
  EffectFree
}

export type UIHelpersForLoadingProject = {
  confirmOpenTargetWithAnotherInCache: (targetName: string, cachedName: string) => Promise<boolean>
  confirmDiscardStaleCache: () => Promise<boolean>
  openProject: (owner: string, name: string) => void
}

export type LoadProjectContext = { reporter: ProgressReporter; signal: AbortSignal }

/** One editor session, shared with its embedded editors. */
export interface Editing {
  readonly project: IProject
  /** Serializes edits and consistent reads. Never reacquire this inside a history action. */
  readonly mutex: Mutex
  readonly mode: EditingMode
  readonly dirty: boolean
  readonly saving: Saving | null
  loadProject(ctx: LoadProjectContext): Promise<void>
  startEditing(): void
  flushSaving(): Promise<void>
  resetDirty(): void
  getSignal(): AbortSignal
  dispose(): void
}

export class CloudEditing extends Disposable implements Editing {
  private readonly cloudWrites = new Mutex()
  private readonly localWrites = new Mutex()
  // A retained stale draft still belongs to its original revision, including a missing legacy revision.
  private staleBase: CachedDraft['record'] | null = null
  private conflictRef = shallowRef<Exception | null>(null)

  get conflict() {
    return this.conflictRef.value
  }

  constructor(
    readonly project: IProject,
    private cloudHelpers: CloudHelpers,
    private localCacheHelper: ILocalCache,
    private isOnline: WatchSource<boolean>,
    private signedIn: Pick<SignedIn, 'username'> | null,
    private uiHelpers: UIHelpersForLoadingProject,
    private cloudData: CloudProjectData | null = null
  ) {
    super()
    this.record = cloudData && shallowReactive({ ...cloudData.record })
  }

  /** Absent for preloaded games in effect-free editors. */
  readonly record: CloudProjectRecord | null

  requireRecord() {
    if (!this.record) throw new Error('Expected a cloud project')
    return this.record
  }

  readonly mutex = new Mutex()

  get mode() {
    const username = this.signedIn?.username
    if (username == null || username !== this.record?.owner) return EditingMode.EffectFree
    return EditingMode.AutoSave
  }

  saveLocalCache(signal: AbortSignal) {
    return this.localWrites.runExclusive(async () => {
      signal.throwIfAborted()
      const serialized = await this.mutex.runExclusive(() =>
        this.project.export(signal, { updateThumbnail: false, ensureAIDescription: false })
      )
      signal.throwIfAborted()
      await this.localCacheHelper.save(
        { project: serialized, record: { ...(this.staleBase ?? this.requireRecord()) } },
        signal
      )
    })
  }

  clearLocalCache(signal: AbortSignal) {
    return this.localWrites.runExclusive(() => {
      signal.throwIfAborted()
      return this.localCacheHelper.clear()
    })
  }

  /** Apply committed metadata and refresh any pending local draft when its base revision advances. */
  applyWriteMetadata(metadata: Partial<CloudProjectRecord> & { revision: number }) {
    const record = this.requireRecord()
    const revision = record.revision
    Object.assign(record, metadata)
    if (metadata.revision !== revision && this.dirty) this.saving?.refreshLocalCache()
  }

  /** Serialize writes against the latest revision. Flush before entering this queue. */
  writeToCloud<T>(write: () => Promise<T>) {
    return this.cloudWrites.runExclusive(async () => {
      this.getSignal().throwIfAborted()
      if (this.mode !== EditingMode.AutoSave) throw new Cancelled('Project is no longer owned by the signed-in user')
      if (this.conflict != null) throw this.conflict
      try {
        return await write()
      } catch (error) {
        if (error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch) {
          this.conflictRef.value = error
        }
        throw error
      }
    })
  }

  private startAutoPreload() {
    this.addDisposer(
      watchEffect((onCleanup) => {
        const signal = getCleanupSignal(onCleanup)
        const files = this.project.exportFiles()
        Object.values(files).forEach((file) => {
          if (file == null) return
          file.arrayBuffer(signal).catch((e) => {
            capture(e, 'Failed to preload file ' + file.name)
          })
        })
      })
    )
  }

  // A local draft is already dirty on open, before a clean snapshot exists.
  private saved = shallowRef<ProjectSerialized | 'unsaved' | null>(null)
  private started = false

  get dirty() {
    return this.saved.value != null && this.saved.value !== this.project.snapshot()
  }

  resetDirty() {
    this.saved.value = this.project.snapshot()
  }

  private savingRef = shallowRef<CloudSaving | null>(null)

  get saving() {
    return this.savingRef.value
  }

  private updateSaving() {
    const snapshot = this.project.snapshot()
    if (this.mode === EditingMode.AutoSave && this.saving?.snapshot === snapshot) return
    this.saving?.dispose()
    this.savingRef.value = null
    if (!this.dirty || this.mode === EditingMode.EffectFree) return
    const saving = new CloudSaving(snapshot, this.cloudHelpers, this, this.isOnline)
    this.savingRef.value = saving
    void saving.start().catch((e) => capture(e, 'Failed to auto-save project'))
  }

  /** Wait for edits already queued, including changes the Vue watcher hasn't observed yet. */
  async flushSaving() {
    while (true) {
      const saving = await this.mutex.runExclusive(() => {
        this.getSignal().throwIfAborted()
        if (!this.started || this.mode !== EditingMode.AutoSave) throw new Cancelled('Saving is unavailable')
        if (this.conflict != null) throw this.conflict
        if (!this.dirty) return null
        this.updateSaving()
        return this.saving
      })
      if (saving == null) return
      try {
        await saving.flush()
      } catch (error) {
        if (this.saving === saving) throw error
      }
    }
  }

  async loadProject({ reporter, signal }: LoadProjectContext) {
    const cloudData = this.cloudData
    if (cloudData == null) return
    const helpers = this.uiHelpers
    const collector = ProgressCollector.collectorFor(reporter)
    const loadFromLocalCacheReporter = collector.getSubReporter(
      { en: 'Reading local cache...', zh: '读取本地缓存中...' },
      1
    )
    const projectLoadReporter = collector.getSubReporter({ en: 'Loading project...', zh: '加载项目中...' }, 5)

    // For details about local-cache saving & restoring
    // https://github.com/goplus/builder/issues/259
    // https://github.com/goplus/builder/issues/393
    let localData: CachedDraft | null = null
    try {
      localData = await this.localCacheHelper.load(signal)
    } catch (e) {
      if (e instanceof Cancelled) throw e
      capture(e, 'Failed to load local cache')
      this.localCacheHelper.clear().catch((e) => capture(e, 'Failed to clear local cache'))
    }
    if (localData != null) {
      const { owner: localOwner, name: localName } = localData.record
      const { owner: cloudOwner, name: cloudName } = cloudData.record
      // If no owner/name info or owner mismatch, ignore & clear the cached data
      if (localOwner == null || localName == null || localOwner !== cloudOwner) {
        localData = null
        this.localCacheHelper.clear().catch((e) => capture(e, 'Failed to clear local cache'))
      } else if (localName !== cloudName) {
        // If project name mismatch, ask user whether to open the cached project or not, to avoid potential data loss by clearing cache
        const stillOpenTarget = await helpers.confirmOpenTargetWithAnotherInCache(cloudName, localName)
        signal.throwIfAborted()
        if (stillOpenTarget) {
          localData = null
          this.localCacheHelper.clear().catch((e) => capture(e, 'Failed to clear local cache'))
        } else {
          helpers.openProject(localOwner, localName)
          throw new Cancelled('Open another project')
        }
      }
    }
    signal.throwIfAborted()
    loadFromLocalCacheReporter.report(1)

    let restoredFromLocalCache = false
    let finalData = cloudData.project
    if (localData != null) {
      const staleCache = cloudData.record.revision !== localData.record.revision
      if (staleCache && (await helpers.confirmDiscardStaleCache())) {
        signal.throwIfAborted()
        this.localCacheHelper.clear().catch((e) => capture(e, 'Failed to clear local cache'))
      } else {
        finalData = localData.project
        // Legacy drafts may lack a title. The cloud requires a nonempty one.
        if (!finalData.metadata.displayName) {
          finalData = {
            ...finalData,
            metadata: { ...finalData.metadata, displayName: cloudData.project.metadata.displayName }
          }
        }
        restoredFromLocalCache = true
        if (staleCache) {
          this.staleBase = localData.record
          this.conflictRef.value = staleProject()
        }
      }
    }
    // Published files can carry the current draft's revision. Using that revision to save could overwrite the draft.
    // The editor only loads releases for effect-free viewers and reloads the project when the signed-in user changes.
    signal.throwIfAborted()
    projectLoadReporter.startAutoReport(1000, { signal })
    await this.project.load(finalData, signal)
    signal.throwIfAborted()
    projectLoadReporter.report(1)
    if (restoredFromLocalCache) this.saved.value = 'unsaved'
  }

  startEditing() {
    if (this.started) throw new Error('Editing already started')
    this.started = true
    if (this.saved.value == null) this.resetDirty()
    this.startAutoPreload()
    this.addDisposer(() => this.saving?.dispose())
    this.addDisposer(
      watch([() => this.project.snapshot(), () => this.mode], () => this.updateSaving(), { immediate: true })
    )
  }
}

function staleProject() {
  return new DefaultException({
    en: 'The local version differs from the cloud version',
    zh: '本地版本与云端版本不一致'
  })
}

/** A preloaded project without cloud data is edited without writing to the cache or cloud. */
export function useCreateEditing() {
  const signedIn = useSignedIn()
  const { isOnline } = useNetwork()
  const uiHelpers = useUIHelpersForLoadingProject()

  const localCacheKey = 'XBUILDER_CACHED_PROJECT'
  const cache: ILocalCache = {
    load: (signal) => localHelpers.load(localCacheKey, signal),
    save: (serialized, signal) => localHelpers.save(localCacheKey, serialized, signal),
    clear: () => localHelpers.clear(localCacheKey)
  }

  return (project: IProject, cloudData: CloudProjectData | null = null) =>
    new CloudEditing(project, cloudHelpers, cache, isOnline, cloudData == null ? null : signedIn, uiHelpers, cloudData)
}

function useUIHelpersForLoadingProject() {
  const { t } = useI18n()
  const confirm = useConfirmDialogWithResult()
  const router = useRouter()

  function confirmOpenTargetWithAnotherInCache(targetName: string, cachedName: string) {
    return confirm({
      title: t({
        en: `Open project ${targetName}?`,
        zh: `打开项目 ${targetName}？`
      }),
      content: t({
        en: `There are unsaved changes for project ${cachedName}. The changes will be discarded if you continue to open project ${targetName}. Are you sure to continue?`,
        zh: `项目 ${cachedName} 存在未保存的变更，若继续打开项目 ${targetName}，项目 ${cachedName} 的变更将被丢弃。确定继续吗？`
      }),
      cancelText: t({
        en: `Open project ${cachedName}`,
        zh: `打开项目 ${cachedName}`
      })
    })
  }

  function confirmDiscardStaleCache() {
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
    confirmOpenTargetWithAnotherInCache,
    confirmDiscardStaleCache,
    openProject(owner: string, name: string) {
      void router.push(getProjectEditorRoute(owner, name))
    }
  }
}
