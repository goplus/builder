import { nextTick, watchEffect, type WatchSource, watch, ref, shallowRef } from 'vue'
import { Disposable, getCleanupSignal } from '@/utils/disposable'
import { ProgressCollector, type ProgressReporter } from '@/utils/progress'
import { timeout, until } from '@/utils/utils'
import { Cancelled, capture, DefaultException, type Exception } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import type { ProjectData } from '@/apis/project'
import type { IProject, PartialMetadata, ProjectSerialized } from '@/models/project'
import { getPublishedContent, type CloudHelpers as RawCloudHelpers } from '@/models/common/cloud'
import type { SignedIn } from '@/stores/user'

export enum SavingState {
  Pending,
  InProgress,
  Completed,
  Failed
}

export interface ILocalCache {
  load(signal?: AbortSignal): Promise<ProjectSerialized | null>
  save(serialized: ProjectSerialized, signal?: AbortSignal): Promise<void>
  clear(): Promise<void>
}

export type CloudHelpers = Pick<RawCloudHelpers, 'load' | 'save'>

export class Saving {
  private stateRef = ref(SavingState.Pending)
  get state() {
    return this.editing.conflict == null ? this.stateRef.value : SavingState.Failed
  }

  private errorRef = shallowRef<unknown | null>(null)
  get error() {
    return this.editing.conflict ?? this.errorRef.value
  }

  constructor(
    private project: IProject,
    private cloudHelper: CloudHelpers,
    private editing: Editing,
    private isOnline: WatchSource<boolean>,
    private signal: AbortSignal
  ) {}

  async start() {
    timeout(1000, this.signal)
      .then(() => {
        if (this.stateRef.value !== SavingState.Completed) return this.saveToLocalCache()
      })
      .catch((e) => capture(e, 'Failed to save to local cache'))
    if (this.editing.conflict != null) return
    await timeout(1500, this.signal)
    await until(this.isOnline, this.signal) // Wait until online
    await this.saveToCloudWithRetry()
  }

  private saveToLocalCachePromise: Promise<void> | null = null

  private saveToLocalCache() {
    return (this.saveToLocalCachePromise ??= this.editing.saveLocalCache(this.signal))
  }

  refreshLocalCache() {
    if (this.stateRef.value === SavingState.Completed) return
    this.saveToLocalCachePromise = this.editing.saveLocalCache(this.signal)
    this.saveToLocalCachePromise.catch((e) => capture(e, 'Failed to refresh local cache'))
  }

  private async saveToCloudOnce(): Promise<void> {
    const signal = this.signal
    await this.editing.writeToCloud(async () => {
      signal.throwIfAborted()
      this.errorRef.value = null
      this.stateRef.value = SavingState.InProgress
      const serialized = await this.project.export(signal)
      const { metadata } = await this.cloudHelper.save(serialized, signal)
      if (signal.aborted) {
        // A superseded save can still commit. Pass its revision to the next save.
        const { owner, name, revision, updatedAt } = metadata
        this.editing.applyWriteMetadata({ owner, name, revision, updatedAt })
        return
      }
      this.project.setMetadata(metadata)
      this.stateRef.value = SavingState.Completed
      void this.editing.clearLocalCache(signal).catch((e) => capture(e, 'Failed to clear local cache'))
    })
  }

  private saveToCloudPromise: Promise<void> | null = null

  private saveToCloud(): Promise<void> {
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
        await timeout(5000, this.signal)
      }
    }
  }

  flush() {
    return this.saveToCloud()
  }
}

export enum EditingMode {
  /**
   * Updates will be saved to cloud automatically.
   * The default mode.
   */
  AutoSave,
  /**
   * Updates will not be saved to cloud.
   * Typically when editing a project that is not owned by the user.
   */
  EffectFree
}

export type UIHelpersForLoadingProject = {
  confirmOpenTargetWithAnotherInCache: (targetName: string, cachedName: string) => Promise<boolean>
  confirmDiscardStaleCache: () => Promise<boolean>
  openProject: (owner: string, name: string) => void
}

/**
 * `Editing` manages the lifecycle of editing a project, including:
 * - Determining the editing mode (AutoSave vs EffectFree) based on user ownership
 * - Loading the project from cloud/local cache on initialization
 * - Monitoring dirty state and triggering auto-saves
 * - Pre-loading project files for performance
 *
 * Note: `Editing` operates on the full project (including gen state via `GameProjectWithGens`).
 * `History` (undo/redo) is intentionally kept separate in `EditorState` and operates only on
 * the base `GameProject` files, so that gen-state changes do not affect the undo/redo stack.
 *
 * TODO: Since history in not included in `Editing` now, which is counterintuitive, consider
 * renaming it with a more accurate name.
 */
export class Editing extends Disposable {
  private readonly cloudWrites = new Mutex()
  private readonly localWrites = new Mutex()
  private conflictRef = shallowRef<Exception | null>(null)

  get conflict() {
    return this.conflictRef.value
  }

  constructor(
    private project: IProject,
    private cloudHelpers: CloudHelpers,
    private localCacheHelper: ILocalCache,
    private isOnline: WatchSource<boolean>,
    private signedIn: Pick<SignedIn, 'username'>
  ) {
    super()
  }

  get mode() {
    const username = this.signedIn.username
    if (username == null || this.project.owner == null || username !== this.project.owner) return EditingMode.EffectFree
    return EditingMode.AutoSave
  }

  saveLocalCache(signal: AbortSignal) {
    return this.localWrites.runExclusive(async () => {
      signal.throwIfAborted()
      const serialized = await this.project.export(signal)
      signal.throwIfAborted()
      await this.localCacheHelper.save(serialized, signal)
    })
  }

  clearLocalCache(signal: AbortSignal) {
    return this.localWrites.runExclusive(() => {
      signal.throwIfAborted()
      return this.localCacheHelper.clear()
    })
  }

  /** Apply committed metadata and refresh any pending local draft when its base revision advances. */
  applyWriteMetadata(metadata: PartialMetadata & { revision: number }) {
    const revision = this.project.revision
    this.project.setMetadata(metadata)
    if (metadata.revision !== revision) this.saving?.refreshLocalCache()
  }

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

  private dirtyRef = shallowRef(false)
  private dirtyTriggerRef = ref(0)

  get dirty() {
    return this.dirtyRef.value
  }

  /** Mark the project as having unsaved changes to be persisted to cloud. */
  markDirty() {
    this.dirtyRef.value = true
    this.dirtyTriggerRef.value++
  }

  /** Clear the dirty flag without changing the project content. */
  resetDirty() {
    this.dirtyRef.value = false
  }

  private startDirtyMonitoring() {
    this.addDisposer(
      watch(
        () => this.project.exportFiles(),
        () => (this.dirtyRef.value = true)
      )
    )
    this.addDisposer(
      watch(
        () => this.saving?.state,
        (state) => {
          if (state === SavingState.Completed) {
            this.dirtyRef.value = false
          }
        }
      )
    )
  }

  private savingRef = shallowRef<Saving | null>(null)

  get saving() {
    return this.savingRef.value
  }

  async flushSaving() {
    // Wait for pending dirty and auto-save watchers to schedule `this.saving`.
    await nextTick()
    while (this.dirty && this.saving != null) {
      const saving = this.saving
      try {
        await saving.flush()
      } catch (error) {
        if (this.saving === saving) throw error
      }
      if (this.saving === saving) return
      // Wait for the auto-save watcher to create the replacement `Saving`.
      await nextTick()
    }
  }

  private startAutoSave() {
    this.addDisposer(
      watch(
        [() => this.project.exportFiles(), () => this.dirtyTriggerRef.value, () => this.mode],
        ([, , mode], __, onCleanup) => {
          if (mode === EditingMode.EffectFree || !this.dirty) return

          const signal = getCleanupSignal(onCleanup)
          const saving = new Saving(this.project, this.cloudHelpers, this, this.isOnline, signal)

          this.savingRef.value = saving
          signal.addEventListener('abort', () => (this.savingRef.value = null))
          void saving.start().catch((e) => capture(e, 'Failed to auto-save project'))
        },
        { immediate: true }
      )
    )
  }

  async loadProject(
    ownerInput: string,
    projectNameInput: string,
    helpers: UIHelpersForLoadingProject,
    reporter: ProgressReporter,
    signal: AbortSignal
  ) {
    const collector = ProgressCollector.collectorFor(reporter)
    const loadFromCloudReporter = collector.getSubReporter(
      { en: 'Loading project from cloud...', zh: '从云端加载项目中...' },
      5
    )
    const loadFromLocalCacheReporter = collector.getSubReporter(
      { en: 'Reading local cache...', zh: '读取本地缓存中...' },
      1
    )
    const projectLoadReporter = collector.getSubReporter({ en: 'Loading project...', zh: '加载项目中...' }, 5)

    let loadedPublished = false
    const preferPublished = async (projectData: ProjectData) => {
      const ownedBySignedInUser = this.signedIn.username === projectData.owner
      loadedPublished = !ownedBySignedInUser && getPublishedContent(projectData) != null
      return !ownedBySignedInUser
    }
    loadFromCloudReporter.startAutoReport(1000, { signal })
    const cloudData = await this.cloudHelpers.load(ownerInput, projectNameInput, preferPublished, signal)
    signal.throwIfAborted()
    loadFromCloudReporter.report(1)

    // For details about local-cache saving & restoring
    // https://github.com/goplus/builder/issues/259
    // https://github.com/goplus/builder/issues/393
    let localData: ProjectSerialized | null = null
    try {
      localData = await this.localCacheHelper.load(signal)
    } catch (e) {
      if (e instanceof Cancelled) throw e
      capture(e, 'Failed to load local cache')
      this.localCacheHelper.clear().catch((e) => capture(e, 'Failed to clear local cache'))
    }
    if (localData != null) {
      const { owner: localOwner, name: localName } = localData.metadata
      const { owner: cloudOwner, name: cloudName } = cloudData.metadata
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
    let finalData: ProjectSerialized = cloudData
    if (localData != null) {
      const staleCache = cloudData.metadata.revision !== localData.metadata.revision
      if (staleCache && (await helpers.confirmDiscardStaleCache())) {
        signal.throwIfAborted()
        this.localCacheHelper.clear().catch((e) => capture(e, 'Failed to clear local cache'))
      } else {
        finalData = localData
        restoredFromLocalCache = true
        if (staleCache) this.conflictRef.value = staleProject()
      }
    }
    if (loadedPublished && !restoredFromLocalCache) {
      this.conflictRef.value = staleProject()
      finalData = { ...finalData, metadata: { ...finalData.metadata, revision: undefined } }
    }
    signal.throwIfAborted()
    projectLoadReporter.startAutoReport(1000, { signal })
    await this.project.load(finalData, signal)
    signal.throwIfAborted()
    projectLoadReporter.report(1)
    if (restoredFromLocalCache) this.dirtyRef.value = true
  }

  startEditing() {
    this.startDirtyMonitoring()
    this.startAutoPreload()
    this.startAutoSave()
  }
}

function staleProject() {
  return new DefaultException({
    en: 'The local version differs from the cloud version',
    zh: '本地版本与云端版本不一致'
  })
}
