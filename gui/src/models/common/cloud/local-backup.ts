import { nanoid } from 'nanoid'
import { openDB, type IDBPObjectStore } from 'idb'
import { isSupportedProjectType, type ProjectRecordData } from '@/apis/project'
import { DefaultException } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { defaultProjectMetadata, type ProjectMetadata, type ProjectSerialized } from '../../project'
import { fromPortableLayout, toPortableLayout } from '../portable-layout'
import { File, type Files, type Metadata as FileMetadata } from '../file'

// All cloud projects and tabs share one backup.
const key = 'XBUILDER_CACHED_PROJECT'

export type LocalBackupData = {
  project: ProjectSerialized
  record: Partial<Pick<ProjectRecordData, 'owner' | 'name' | 'revision'>>
}

// Keep the database and store used by localForage so existing backups remain readable.
type Store = IDBPObjectStore<unknown, ['project'], 'project', 'readwrite'>

// Only await IndexedDB requests in the callback. A transaction can commit while waiting for other work.
async function transaction<T>(run: (store: Store) => Promise<T>) {
  const db = await openDB('spx-gui', undefined, {
    upgrade(db) {
      db.createObjectStore('project')
    }
  })
  const tx = db.transaction('project', 'readwrite')
  db.close() // The connection closes once the transaction finishes.
  try {
    const [result] = await Promise.all([run(tx.store), tx.done])
    return result
  } catch (error) {
    // A synchronous error (e.g. DataCloneError) does not automatically abort earlier requests.
    try {
      tx.abort()
    } catch {
      // The transaction already finished.
    }
    throw error
  }
}

type StoredMetadata = Partial<Omit<ProjectMetadata, 'thumbnail' | 'aiDescription' | 'aiDescriptionHash'>> &
  LocalBackupData['record'] & {
    // Old drafts used null for absent AI files.
    aiDescription?: string | null
    aiDescriptionHash?: string | null
    backupId?: string
    // Portable imports retain the original config and its extension fields across recovery.
    portable?: boolean
    files: string[]
    // `?`(`undefined`) for compatibility with legacy data
    thumbnail?: RawFile | null
  }

type RawFile = {
  name: string
  type: string
  lastModified: number
  content: ArrayBuffer
  meta?: FileMetadata
}

function fromRawFile({ name, content, ...options }: RawFile): File {
  return new File(name, async () => content, options)
}

async function toRawFile(file: File, signal?: AbortSignal): Promise<RawFile> {
  const content = await file.arrayBuffer(signal)
  return {
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    meta: file.meta,
    content
  }
}

async function removeEntry(store: Store, stored: StoredMetadata) {
  await Promise.all(stored.files.map((path) => store.delete(key + '/' + path)))
  await store.delete(key)
}

/**
 * One handle to the single IndexedDB backup shared across tabs. The mutex orders this
 * handle's operations, including file preparation. A transaction checks backupId before
 * changing or clearing an entry another tab may have replaced. The cloud record decides
 * whether an entry is recoverable and which revision it belongs to.
 */
export class LocalBackup {
  private readonly mutex = new Mutex()
  private backupId: string | null = null
  private canUpdate = false

  load(signal?: AbortSignal): Promise<LocalBackupData | null> {
    return this.mutex.runExclusive(async () => {
      const entry = await transaction(async (store) => {
        const stored: StoredMetadata | undefined = await store.get(key)
        signal?.throwIfAborted()
        if (!stored) return null
        // Assign an identity to a legacy backup before showing a recovery prompt.
        if (!stored.backupId) {
          stored.backupId = nanoid()
          await store.put(stored, key)
        }
        const { backupId, files: paths, thumbnail, owner, name, revision, ...metadata } = stored
        const type = metadata.type ?? defaultProjectMetadata.type
        if (!isSupportedProjectType(type)) {
          throw new DefaultException({
            en: 'Unsupported project type: ' + type,
            zh: '该项目类型暂不支持：' + type
          })
        }
        const files: Files = Object.create(null)
        await Promise.all(
          paths.map(async (path) => {
            const raw: RawFile | undefined = await store.get(key + '/' + path)
            if (!raw) throw new Error('file not found in storage')
            files[path] = fromRawFile(raw)
          })
        )
        signal?.throwIfAborted()
        return {
          backupId,
          portable: stored.portable,
          project: {
            metadata: {
              type,
              displayName: metadata.displayName ?? defaultProjectMetadata.displayName,
              description: metadata.description ?? defaultProjectMetadata.description,
              instructions: metadata.instructions ?? defaultProjectMetadata.instructions,
              extraSettings: metadata.extraSettings ?? defaultProjectMetadata.extraSettings,
              thumbnail: thumbnail == null ? null : fromRawFile(thumbnail),
              aiDescription: metadata.aiDescription ?? defaultProjectMetadata.aiDescription,
              aiDescriptionHash: metadata.aiDescriptionHash ?? defaultProjectMetadata.aiDescriptionHash
            },
            files
          },
          record: { owner, name, revision }
        }
      })
      // Decode outside the transaction. File reads may allow IndexedDB to commit.
      const project = entry?.portable
        ? await fromPortableLayout(entry.project.files, entry.project.metadata.type)
        : entry?.project
      signal?.throwIfAborted()
      this.backupId = entry?.backupId ?? null
      this.canUpdate = entry != null
      return entry && project ? { project, record: entry.record } : null
    })
  }

  save({ project, record }: LocalBackupData, signal?: AbortSignal) {
    return this.mutex.runExclusive(async () => {
      signal?.throwIfAborted()
      // If replacement fails, we can still clear the old backup but must not advance its revision.
      this.canUpdate = false
      const { thumbnail, ...metadata } = project.metadata
      const portable = project.metadataSource != null
      const files = portable ? toPortableLayout(project) : project.files
      const paths = Object.keys(files)
      // Resolve lazy files before the transaction, so cancellation or a failed download preserves the previous backup.
      const rawFiles = await Promise.all(paths.map((path) => toRawFile(files[path]!, signal)))
      const rawThumbnail = portable || thumbnail == null ? null : await toRawFile(thumbnail, signal)
      const backupId = nanoid()
      const stored: StoredMetadata = {
        ...metadata,
        ...record,
        backupId,
        portable,
        thumbnail: rawThumbnail,
        files: paths
      }
      await transaction(async (store) => {
        const old: StoredMetadata | undefined = await store.get(key)
        signal?.throwIfAborted()
        if (old) await removeEntry(store, old)
        await Promise.all(paths.map((path, i) => store.put(rawFiles[i], key + '/' + path)))
        await store.put(stored, key)
      })

      this.backupId = backupId
      this.canUpdate = true
    })
  }

  updateRecord(record: LocalBackupData['record']) {
    return this.mutex.runExclusive(async () => {
      if (!this.canUpdate) return
      await this.changeOwnedBackup((store, stored) => store.put({ ...stored, ...record }, key))
    })
  }

  clear(signal?: AbortSignal) {
    return this.mutex.runExclusive(async () => {
      signal?.throwIfAborted()
      await this.changeOwnedBackup(removeEntry, signal)
      this.backupId = null
      this.canUpdate = false
    })
  }

  private async changeOwnedBackup(
    change: (store: Store, stored: StoredMetadata) => Promise<unknown>,
    signal?: AbortSignal
  ) {
    if (!this.backupId) return
    await transaction(async (store) => {
      const stored: StoredMetadata | undefined = await store.get(key)
      signal?.throwIfAborted()
      if (stored?.backupId === this.backupId) await change(store, stored)
    })
  }
}
