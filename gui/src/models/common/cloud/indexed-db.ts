import { nanoid } from 'nanoid'
import { openDB, type IDBPObjectStore } from 'idb'
import { isSupportedProjectType, ProjectType, type ProjectData } from '@/apis/project'
import { DefaultException } from '@/utils/exception'
import { projectMetadata, type ProjectMetadata, type ProjectSerialized } from '../../project'
import { File, type Files, type Metadata as FileMetadata } from '../file'

export type IndexedDBEntry = {
  backupId: string
  project: ProjectSerialized
  record: Partial<Pick<ProjectData, 'owner' | 'name' | 'revision'>>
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

type StoredMetadata = Partial<Omit<ProjectMetadata, 'thumbnail'>> &
  IndexedDBEntry['record'] & {
    backupId?: string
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

async function removeEntry(store: Store, key: string, stored: StoredMetadata) {
  await Promise.all(stored.files.map((path) => store.delete(key + '/' + path)))
  await store.delete(key)
}

// The identity check and the change must share a transaction across tabs.
export function clearIndexedDB(key: string, backupId: string) {
  return transaction(async (store) => {
    const stored: StoredMetadata | undefined = await store.get(key)
    if (stored?.backupId === backupId) await removeEntry(store, key, stored)
  })
}

export function updateIndexedDBRecord(key: string, backupId: string, record: IndexedDBEntry['record']) {
  return transaction(async (store) => {
    const stored: StoredMetadata | undefined = await store.get(key)
    if (stored?.backupId === backupId) await store.put({ ...stored, ...record }, key)
  })
}

export function loadFromIndexedDB(key: string, signal?: AbortSignal): Promise<IndexedDBEntry | null> {
  return transaction(async (store) => {
    const stored: StoredMetadata | undefined = await store.get(key)
    signal?.throwIfAborted()
    if (!stored) return null
    // Assign an identity to a legacy backup before showing a recovery prompt.
    if (!stored.backupId) {
      stored.backupId = nanoid()
      await store.put(stored, key)
    }
    const { backupId, files: paths, thumbnail, owner, name, revision, ...metadata } = stored
    const type = metadata.type ?? ProjectType.Game
    if (!isSupportedProjectType(type)) {
      throw new DefaultException({
        en: 'Unsupported project type: ' + type,
        zh: '该项目类型暂不支持：' + type
      })
    }
    const files: Files = {}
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
      project: {
        metadata: projectMetadata(type, { ...metadata, thumbnail: thumbnail && fromRawFile(thumbnail) }),
        files
      },
      record: { owner, name, revision }
    }
  })
}

export async function saveToIndexedDB(
  key: string,
  { backupId, project, record }: IndexedDBEntry,
  signal?: AbortSignal
) {
  const {
    metadata: { thumbnail, ...metadata },
    files
  } = project
  const paths = Object.keys(files)
  // Resolve lazy files before the transaction, so cancellation or a failed download preserves the previous backup.
  const rawFiles = await Promise.all(paths.map((path) => toRawFile(files[path]!, signal)))
  const rawThumbnail = thumbnail == null ? null : await toRawFile(thumbnail, signal)
  const stored: StoredMetadata = { ...metadata, ...record, backupId, thumbnail: rawThumbnail, files: paths }
  await transaction(async (store) => {
    const old: StoredMetadata | undefined = await store.get(key)
    signal?.throwIfAborted()
    if (old) await removeEntry(store, key, old)
    await Promise.all(paths.map((path, i) => store.put(rawFiles[i], key + '/' + path)))
    await store.put(stored, key)
  })
}
