import { type WatchSource, markRaw, shallowReadonly, shallowReactive, shallowRef } from 'vue'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import {
  addProject,
  getPublishedContent,
  getProject,
  isSupportedProjectType,
  updateProject,
  Visibility,
  type ProjectData
} from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { ActionException, Cancelled, capture, DefaultException, type Exception } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { generateReleaseName, projectMetadata, type ProjectSerialized } from '../../project'
import { createAIDescriptionFiles, extractAIDescription } from '../'
import { createFileWithUniversalUrl, getFiles, saveFile, saveFiles } from './file'
import { nanoid } from 'nanoid'
import { timeout, until } from '@/utils/utils'
import {
  updateIndexedDBRecord,
  clearIndexedDB,
  loadFromIndexedDB,
  saveToIndexedDB,
  type IndexedDBEntry
} from './indexed-db'

async function prepareProjectWrite({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
  const { displayName, description, instructions, extraSettings, thumbnail } = metadata
  if (!displayName) throw new DefaultException({ en: 'project display name not specified', zh: '未指定项目显示名' })
  const [{ fileCollection }, thumbnailUrl] = await Promise.all([
    saveFiles({ ...files, ...createAIDescriptionFiles(metadata) }, signal),
    thumbnail == null ? '' : saveFile(thumbnail, { signal })
  ])
  signal?.throwIfAborted()
  return { displayName, description, instructions, extraSettings, files: fileCollection, thumbnail: thumbnailUrl }
}

function isRevisionConflict(error: unknown): error is ApiException {
  return error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch
}

export type RecoveryOptions = {
  confirmDiscardOtherBackup: (targetName: string, backupName: string) => Promise<boolean>
  confirmDiscardStaleBackup: () => Promise<boolean>
  openProject: (owner: string, name: string) => void
}

type AutoSaveOptions = {
  isOnline: WatchSource<boolean>
  signal: AbortSignal
  onSaved: (snapshot: ProjectSerialized) => void
}

type PendingSave = {
  snapshot: ProjectSerialized
  controller: AbortController
  backup?: Promise<void>
  upload?: Promise<void>
  error?: unknown
}

const localBackupKey = 'XBUILDER_CACHED_PROJECT'

/** App-wide entry point. Each open or creation returns an independent cloud project. */
export class CloudStorage {
  async open(owner: string, name: string, signal?: AbortSignal) {
    const data = await getProject(owner, name, signal)
    if (!isSupportedProjectType(data.type)) {
      throw new DefaultException({ en: 'Unsupported project type: ' + data.type, zh: '不支持的项目类型：' + data.type })
    }
    return new CloudProject(data)
  }

  async create(
    project: ProjectSerialized,
    target: Pick<ProjectData, 'owner' | 'name' | 'visibility'>,
    signal?: AbortSignal
  ) {
    const { owner, name, visibility } = target
    const { type } = project.metadata
    if (owner == null) throw new Error('owner expected')
    if (!name) throw new DefaultException({ en: 'project name not specified', zh: '未指定项目名' })
    if (type == null) throw new DefaultException({ en: 'project type not specified', zh: '未指定项目类型' })
    const params = await prepareProjectWrite(project, signal)
    return new CloudProject(await addProject({ ...params, name, type, visibility }, signal))
  }
}

export const cloudStorage = new CloudStorage()

/** One opened cloud project. Separate opens keep independent revision and conflict state. */
export class CloudProject {
  /** Last known cloud state, independent of the editable draft. */
  readonly projectData: Readonly<ProjectData>
  private readonly data: ProjectData
  private readonly writes = new Mutex()
  private readonly conflictRef = shallowRef<Exception | null>(null)

  constructor(data: ProjectData) {
    markRaw(this)
    this.data = shallowReactive({ ...data })
    this.projectData = shallowReadonly(this.data)
  }

  /** Decode the current data without refetching the project. Individual files may be downloaded. */
  async getProject({ preferPublished = false } = {}): Promise<ProjectSerialized> {
    const data = { ...this.projectData }
    const content = (preferPublished && getPublishedContent(data)) || data
    const files = getFiles(content.files)
    const thumbnail = content.thumbnail === '' ? null : createFileWithUniversalUrl(content.thumbnail)
    const { aiDescription, aiDescriptionHash } = await extractAIDescription(files)
    const metadata = projectMetadata(data.type, { ...data, thumbnail, aiDescription, aiDescriptionHash })
    return { metadata, files }
  }

  get conflict() {
    return this.conflictRef.value
  }

  async refreshLikeCount() {
    const { likeCount } = await getProject(this.data.owner, this.data.name)
    this.data.likeCount = likeCount
  }

  private write(fn: () => Promise<void>, signal?: AbortSignal) {
    return this.writes.runExclusive(async () => {
      signal?.throwIfAborted()
      if (this.conflict != null) throw this.conflict
      try {
        await fn()
      } catch (error) {
        if (isRevisionConflict(error)) this.conflictRef.value = error
        throw error
      }
    })
  }

  private autoSave: AutoSaveOptions | null = null
  private readonly pending = shallowRef<PendingSave | null>(null)

  startSaving(options: AutoSaveOptions) {
    options.signal.throwIfAborted()
    if (this.autoSave) throw new Error('Already editing this cloud project')
    this.autoSave = options
    options.signal.addEventListener(
      'abort',
      () => {
        this.cancelSaving()
        this.autoSave = null
      },
      { once: true }
    )
  }

  isSaving(snapshot: ProjectSerialized) {
    const current = this.pending.value
    return current?.snapshot === snapshot && current.upload != null
  }

  getSavingError(snapshot: ProjectSerialized) {
    const current = this.pending.value
    return this.conflict ?? (current?.snapshot === snapshot ? current.error : null)
  }

  cancelSaving() {
    this.pending.value?.controller.abort(new Cancelled('Save superseded'))
    this.pending.value = null
  }

  scheduleSave(snapshot: ProjectSerialized) {
    const options = this.autoSave
    if (!options) throw new Error('Saving is unavailable')
    if (this.pending.value?.snapshot === snapshot) return
    this.cancelSaving()
    const current = shallowReactive<PendingSave>({ snapshot, controller: new AbortController() })
    this.pending.value = current
    const { signal } = current.controller
    void timeout(1000, signal)
      .then(() => this.backUp(current))
      .catch((e) => capture(e, 'Failed to save local backup'))
    if (!this.conflict)
      void this.autoUpload(signal, options.isOnline).catch((e) => capture(e, 'Failed to auto-save project'))
  }

  private async autoUpload(signal: AbortSignal, isOnline: WatchSource<boolean>) {
    await timeout(1500, signal)
    while (!signal.aborted && !this.conflict) {
      await until(isOnline, signal)
      signal.throwIfAborted()
      try {
        await this.flushSaving()
        return
      } catch (error) {
        if (signal.aborted || this.conflict) return
        capture(error, 'Failed to save project to cloud')
        await timeout(5000, signal)
      }
    }
  }

  flushSaving(): Promise<void> {
    const current = this.pending.value
    if (!current) return Promise.resolve()
    if (current.upload) return current.upload
    current.error = null
    current.upload = this.save(current.snapshot, current.controller.signal)
      .catch(async (error) => {
        if (current !== this.pending.value) return
        current.error = error
        if (this.conflict) await this.backUp(current).catch((e) => capture(e, 'Failed to save local backup'))
        throw error
      })
      .finally(() => {
        current.upload = undefined
      })
    return current.upload
  }

  private backUp(current: PendingSave) {
    return (current.backup ??= this.saveLocalBackup(current.snapshot, current.controller.signal))
  }

  private commit(data: Partial<ProjectData> & { revision: number }, saved?: ProjectSerialized) {
    Object.assign(this.data, data)
    const current = this.pending.value
    if (current && current.snapshot === saved) {
      this.cancelSaving()
      this.autoSave?.onSaved(current.snapshot)
      void this.clearLocalBackup().catch((e) => capture(e, 'Failed to clear local backup'))
      return
    }
    if (saved && !current) return
    // When A commits before B's timer, back up B now. Otherwise update only our own record.
    if (current && !current.backup && saved) {
      void this.backUp(current).catch((e) => capture(e, 'Failed to save local backup'))
    } else {
      const backup = current?.backup
      void this.backupWrites
        .runExclusive(async () => {
          // A failed replacement leaves the previous backup on its original revision.
          if (backup) await backup
          if (this.backupId) await updateIndexedDBRecord(localBackupKey, this.backupId, this.backupRecord())
        })
        .catch((e) => capture(e, 'Failed to refresh local backup'))
    }
  }

  save(project: ProjectSerialized, signal?: AbortSignal) {
    const lifetime = this.autoSave?.signal
    return this.write(async () => {
      const params = await prepareProjectWrite(project, signal)
      const { owner, name, revision, visibility } = this.data
      // Once sent, an update may commit even if another edit supersedes this snapshot.
      const saved = await updateProject(owner, name, { ...params, visibility, expectedRevision: revision })
      lifetime?.throwIfAborted()
      this.commit(saved, project)
    }, signal)
  }

  private async update(changes: { name: string } | { visibility: Visibility }) {
    this.commit(
      await updateProject(this.data.owner, this.data.name, { ...changes, expectedRevision: this.data.revision })
    )
  }

  rename(name: string) {
    return this.write(() => this.update({ name }))
  }

  unpublish() {
    return this.write(() => this.update({ visibility: Visibility.Private }))
  }

  publish(description: string, signal?: AbortSignal) {
    return this.write(async () => {
      const makePublic = this.data.visibility === Visibility.Private
      if (makePublic) await this.update({ visibility: Visibility.Public })
      const release = await createProjectRelease(
        this.data.owner,
        this.data.name,
        {
          name: generateReleaseName(),
          description,
          expectedProjectRevision: this.data.revision
        },
        signal
      ).catch((error) => {
        if (!makePublic || isRevisionConflict(error)) throw error
        throw new ActionException(error, {
          en: 'The project is public, but we couldn’t confirm whether this version was published',
          zh: '项目已公开，但无法确认本次发布是否成功'
        })
      })
      this.commit({
        revision: release.projectRevision,
        releaseCount: this.data.releaseCount + 1,
        latestRelease: release
      })
    }, signal)
  }

  private readonly backupWrites = new Mutex()
  private backupId: string | null = null
  private staleBase: IndexedDBEntry['record'] | null = null

  /** Only editing sessions recover unsaved work. Other readers use getProject directly. */
  async loadForEditing(options: RecoveryOptions, preferPublished: boolean, signal: AbortSignal) {
    const backup = await this.loadLocalBackup(signal)
    signal.throwIfAborted()
    if (backup?.kind === 'other') {
      const discard = await options.confirmDiscardOtherBackup(this.data.name, backup.name)
      signal.throwIfAborted()
      if (!discard) {
        options.openProject(backup.owner, backup.name)
        throw new Cancelled('Open another project')
      }
      await this.clearLocalBackup(signal)
    } else if (backup?.kind === 'draft') {
      if (!backup.stale || !(await options.confirmDiscardStaleBackup())) {
        return { project: backup.project, dirty: true }
      }
      await this.clearLocalBackup(signal)
    }
    signal.throwIfAborted()
    return { project: await this.getProject({ preferPublished }), dirty: false }
  }

  async loadLocalBackup(signal: AbortSignal) {
    const backup = await loadFromIndexedDB(localBackupKey, signal).catch((error) => {
      signal.throwIfAborted()
      if (error instanceof Cancelled) throw error
      capture(error, 'Failed to load local backup')
      return null
    })
    signal.throwIfAborted()
    if (!backup) return null
    this.backupId = backup.backupId
    const { owner, name, revision } = backup.record
    if (!name || owner !== this.data.owner) {
      await this.clearLocalBackup(signal)
      return null
    }
    if (name !== this.data.name) return { kind: 'other' as const, owner, name }
    if (revision !== this.data.revision) {
      // A retained older draft, including one without a revision, must never overwrite the cloud.
      this.staleBase = backup.record
      this.conflictRef.value = new DefaultException({
        en: 'The local version differs from the cloud version',
        zh: '本地版本与云端版本不一致'
      })
    }
    // Legacy backups may lack a title.
    const { project } = backup
    project.metadata.displayName ||= this.data.displayName
    return { kind: 'draft' as const, stale: this.staleBase != null, project }
  }

  private backupRecord() {
    const { owner, name, revision } = this.data
    return this.staleBase ?? { owner, name, revision }
  }

  saveLocalBackup(project: ProjectSerialized, signal: AbortSignal) {
    return this.backupWrites.runExclusive(async () => {
      signal.throwIfAborted()
      const backupId = nanoid()
      await saveToIndexedDB(localBackupKey, { backupId, project, record: this.backupRecord() }, signal)
      this.backupId = backupId
    })
  }

  clearLocalBackup(signal?: AbortSignal) {
    return this.backupWrites.runExclusive(async () => {
      signal?.throwIfAborted()
      if (this.staleBase) {
        this.staleBase = null
        this.conflictRef.value = null
      }
      if (this.backupId) await clearIndexedDB(localBackupKey, this.backupId)
      this.backupId = null
    })
  }
}
