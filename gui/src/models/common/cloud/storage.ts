import dayjs from 'dayjs'
import { markRaw, shallowReactive, shallowRef } from 'vue'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import {
  addProject,
  getProject,
  isSupportedProjectType,
  updateProject,
  Visibility,
  type ProjectRecordData
} from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { ActionException, Cancelled, capture, DefaultException, type Exception } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import type { SignedIn } from '@/stores/user'
import type { ProjectMetadata, ProjectSerialized } from '../../project'
import { createAIDescriptionFiles, extractAIDescription } from '../'
import { createFileWithUniversalUrl, getFiles, saveFile, saveFiles } from './file'
import { LocalBackup, type LocalBackupData } from './local-backup'

/** Creates a semver release name for a cloud project. */
export function generateReleaseName() {
  const timeStr = dayjs().tz('UTC').format('YYYYMMDDHHmmss')
  const build = `${timeStr}.${Math.random().toString(16).slice(2, 8)}`
  return `v0.0.0+${build}`
}

/** Project metadata and file URLs as stored in the cloud, excluding record identity and storage state. */
type ProjectData = Pick<
  ProjectRecordData,
  'type' | 'displayName' | 'description' | 'instructions' | 'extraSettings' | 'files' | 'thumbnail'
>

/** Uploads project files and the thumbnail as needed to obtain their cloud URLs. */
async function toCloudProject({ metadata, files }: ProjectSerialized, signal?: AbortSignal): Promise<ProjectData> {
  const { type, displayName, description, instructions, extraSettings, thumbnail } = metadata
  if (!displayName) throw new DefaultException({ en: 'project display name not specified', zh: '未指定项目显示名' })
  const [{ fileCollection }, thumbnailUrl] = await Promise.all([
    saveFiles({ ...files, ...createAIDescriptionFiles(metadata) }, signal),
    thumbnail == null ? '' : saveFile(thumbnail, { signal })
  ])
  signal?.throwIfAborted()
  return { type, displayName, description, instructions, extraSettings, files: fileCollection, thumbnail: thumbnailUrl }
}

async function fromCloudProject({
  files: collection,
  thumbnail: url,
  ...fields
}: ProjectData): Promise<ProjectSerialized> {
  const files = getFiles(collection)
  const thumbnail = url === '' ? null : createFileWithUniversalUrl(url)
  const { aiDescription, aiDescriptionHash } = await extractAIDescription(files)
  const metadata: ProjectMetadata = { ...fields, thumbnail, aiDescription, aiDescriptionHash }
  return { metadata, files }
}

function isRevisionConflict(error: unknown): error is ApiException {
  return error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch
}

type ProjectVersion = 'current' | 'published' | 'publishedOrCurrent'

/** Only files and thumbnail are versioned. Other fields always come from the project record. */
export function selectProjectData(
  recordData: ProjectRecordData,
  version: ProjectVersion = 'publishedOrCurrent'
): ProjectData {
  const published = recordData.visibility === Visibility.Public ? recordData.latestRelease : null
  if (version === 'published' && published == null) {
    throw new DefaultException({ en: 'The project is not published', zh: '项目尚未发布' })
  }
  const { files, thumbnail } = version === 'current' ? recordData : published ?? recordData
  const { type, displayName, description, instructions, extraSettings } = recordData
  return { type, displayName, description, instructions, extraSettings, files, thumbnail }
}

type ReadOptions = {
  /** The cloud project version to read. Defaults to 'publishedOrCurrent'. */
  version?: ProjectVersion
}

type ReadWithLocalBackupOptions = {
  /** The cloud project version to read if no local backup is restored. Defaults to 'publishedOrCurrent'. */
  version?: ProjectVersion
  onOtherProjectBackup: (backup: { owner: string; name: string }) => Promise<'discard' | 'cancel'>
  onStaleBackup: () => Promise<'discard' | 'restore'>
}

function validateProject(data: ProjectRecordData) {
  if (!isSupportedProjectType(data.type)) {
    throw new DefaultException({ en: 'Unsupported project type: ' + data.type, zh: '不支持的项目类型：' + data.type })
  }
  return data
}

/**
 * One opened cloud record, usable from a detail page without an editor. Serialize all writes
 * on this handle so each uses the preceding commit's revision. The caller owns the working
 * copy and decides when to save, retry or discard changes.
 */
export class CloudRecord {
  protected static async fetch(owner: string, name: string, signal?: AbortSignal) {
    return validateProject(await getProject(owner, name, signal))
  }

  static async open(signedIn: SignedIn, owner: string, name: string, signal?: AbortSignal) {
    return new CloudRecord(signedIn, await CloudRecord.fetch(owner, name, signal))
  }

  static async create(
    signedIn: SignedIn,
    project: ProjectSerialized,
    name: string,
    visibility: Visibility,
    signal?: AbortSignal
  ) {
    if (!name) throw new DefaultException({ en: 'project name not specified', zh: '未指定项目名' })
    if (project.metadata.type == null)
      throw new DefaultException({ en: 'project type not specified', zh: '未指定项目类型' })
    const projectData = await toCloudProject(project, signal)
    const recordData = await addProject({ ...projectData, name, visibility }, signal)
    return new CloudRecord(signedIn, validateProject(recordData))
  }

  /** Last known server state. Read editable fields from the working copy while editing. */
  readonly data: ProjectRecordData
  private readonly mutationMutex = new Mutex()
  protected readonly conflictRef = shallowRef<Exception | null>(null)

  protected constructor(
    private readonly signedIn: SignedIn,
    data: ProjectRecordData
  ) {
    markRaw(this)
    this.data = shallowReactive({ ...data })
  }

  get isOwnedByCurrentUser() {
    const { username } = this.signedIn
    return username != null && username === this.data.owner
  }

  /**
   * Decode the current data without refetching the project. Individual files may be downloaded.
   * By default, read the public release if available, otherwise the current version of this record.
   */
  async read({ version }: ReadOptions = {}): Promise<ProjectSerialized> {
    return fromCloudProject(selectProjectData(this.data, version))
  }

  get conflict() {
    return this.conflictRef.value
  }

  /** Adopt the full server state, including revision, without reloading any working copy. */
  refresh() {
    return this.mutationMutex.runExclusive(async () => {
      const { owner, name, id } = this.data
      const data = await CloudRecord.fetch(owner, name)
      // A deleted or renamed project's old path can be reused.
      if (data.id !== id) throw new DefaultException({ en: 'The project has changed', zh: '该路径已指向其他项目' })
      if (data.revision !== this.data.revision) {
        // Expected on a details page, but an editor could now save a stale draft against the
        // new revision and overwrite someone else's changes. To inspect the latest version
        // while editing, use cloudStorage.open() to get a separate record.
        console.warn('CloudRecord.refresh: project revision changed', {
          expected: this.data.revision,
          actual: data.revision
        })
      }
      Object.assign(this.data, data)
    })
  }

  /** Separate from the session mutex so editing can continue during uploads. */
  private runMutation(fn: () => Promise<void>, signal?: AbortSignal) {
    return this.mutationMutex.runExclusive(async () => {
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

  /** Advance the record for every successful write. Only a draft upload acknowledges a snapshot. */
  protected commit(data: Partial<ProjectRecordData> & { revision: number }, _written?: ProjectSerialized) {
    Object.assign(this.data, data)
  }

  /** Write exactly the supplied draft. Success confirms this snapshot, even if the editor has moved on. */
  write(project: ProjectSerialized, signal?: AbortSignal) {
    return this.runMutation(async () => {
      const { type: _type, ...params } = await toCloudProject(project, signal)
      const { owner, name, revision, visibility } = this.data
      // Once sent, an update may commit even if another edit supersedes this upload.
      const updated = await updateProject(owner, name, { ...params, visibility, expectedRevision: revision })
      this.commit(updated, project)
    }, signal)
  }

  private async update(changes: { name: string } | { visibility: Visibility }) {
    this.commit(
      await updateProject(this.data.owner, this.data.name, {
        ...changes,
        expectedRevision: this.data.revision
      })
    )
  }

  /** Change the cloud path. The editable displayName travels with the draft instead. */
  rename(name: string) {
    return this.runMutation(() => this.update({ name }))
  }

  /** Change visibility independently of any unsaved edits. */
  unpublish() {
    return this.runMutation(() => this.update({ visibility: Visibility.Private }))
  }

  /**
   * Release the saved cloud version. The editor must prepare and save its draft first.
   * Making a project public and creating the release are separate commits and can fail independently.
   */
  publish(releaseDescription: string, signal?: AbortSignal) {
    return this.runMutation(async () => {
      const makePublic = this.data.visibility === Visibility.Private
      if (makePublic) await this.update({ visibility: Visibility.Public })
      const release = await createProjectRelease(
        this.data.owner,
        this.data.name,
        {
          name: generateReleaseName(),
          description: releaseDescription,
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
}

/**
 * Adds recovery and keeps the backup aligned with cloud commits. LocalBackup owns the
 * IndexedDB operations. Only the cloud write determines whether write() succeeds.
 */
export class CloudRecordWithLocalBackup extends CloudRecord {
  static async openWithLocalBackup(signedIn: SignedIn, owner: string, name: string, signal?: AbortSignal) {
    return new CloudRecordWithLocalBackup(signedIn, await this.fetch(owner, name, signal))
  }

  private readonly localBackup = new LocalBackup()

  /** Latest draft submitted for backup. Only a commit of this same snapshot can clear it. */
  private pendingWrite: { project: ProjectSerialized; backupFailed: boolean } | null = null

  override async write(project: ProjectSerialized, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (this.pendingWrite?.project !== project || this.pendingWrite.backupFailed) {
      const pending = { project, backupFailed: false }
      this.pendingWrite = pending
      void this.localBackup.save({ project, record: this.backupRecord() }, signal).catch((error) => {
        pending.backupFailed = true
        capture(error, 'Failed to save local backup')
      })
    }
    await super.write(project, signal)
  }

  protected override commit(data: Partial<ProjectRecordData> & { revision: number }, written?: ProjectSerialized) {
    super.commit(data)
    if (written && written === this.pendingWrite?.project) {
      this.pendingWrite = null
      void this.localBackup.clear().catch((error) => capture(error, 'Failed to clear local backup'))
    } else {
      // A newer draft, or a rename / visibility / release change, needs the committed base.
      void this.localBackup
        .updateRecord(this.backupRecord())
        .catch((error) => capture(error, 'Failed to refresh local backup'))
    }
  }

  private staleBase: LocalBackupData['record'] | null = null

  /**
   * Ask the caller to resolve competing or stale backups before falling back to read().
   * Report the source via isBackup. The caller owns prompts, navigation and dirty tracking.
   */
  async readWithLocalBackup(options: ReadWithLocalBackupOptions, signal: AbortSignal) {
    const backup = await this.localBackup.load(signal).catch((error) => {
      signal.throwIfAborted()
      if (error instanceof Cancelled) throw error
      capture(error, 'Failed to load local backup')
      return null
    })
    signal.throwIfAborted()
    if (backup) {
      if (await this.shouldRestore(backup.record, options, signal)) {
        // Legacy backups may lack a title.
        backup.project.metadata.displayName ||= this.data.displayName
        return { project: backup.project, isBackup: true }
      }
      await this.localBackup.clear(signal)
    }
    signal.throwIfAborted()
    const project = await this.read({ version: options.version })
    signal.throwIfAborted()
    return { project, isBackup: false }
  }

  private async shouldRestore(
    record: LocalBackupData['record'],
    options: ReadWithLocalBackupOptions,
    signal: AbortSignal
  ) {
    const { owner, name, revision } = record
    if (!name || owner !== this.data.owner) return false
    if (name !== this.data.name) {
      const decision = await options.onOtherProjectBackup({ owner, name })
      signal.throwIfAborted()
      if (decision === 'cancel') throw new Cancelled('Project load cancelled')
      return false
    }
    if (revision === this.data.revision) return true
    const decision = await options.onStaleBackup()
    signal.throwIfAborted()
    if (decision === 'discard') return false
    // A retained draft must keep its original base, even if the revision was unknown.
    this.staleBase = record
    this.conflictRef.value = new DefaultException({
      en: 'The local version differs from the cloud version',
      zh: '本地版本与云端版本不一致'
    })
    return true
  }

  private backupRecord() {
    const { owner, name, revision } = this.data
    return this.staleBase ?? { owner, name, revision }
  }
}
