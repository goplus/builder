import localforage from 'localforage'
import { isSupportedProjectType, ProjectType } from '@/apis/project'
import { DefaultException } from '@/utils/exception'
import { projectMetadata, type PartialMetadata, type ProjectSerialized } from '../project'
import type { CloudProjectRecord } from './cloud'

import { File, type Files, type Metadata as FileMetadata } from './file'

export type CachedDraft = {
  project: ProjectSerialized
  record: Partial<Pick<CloudProjectRecord, 'owner' | 'name' | 'revision'>>
}

const storage = localforage.createInstance({
  name: 'spx-gui',
  storeName: 'project'
})

/** Helpers for local storage (IndexedDB based) of project data. */
export class LocalHelpers {
  load(key: string, signal?: AbortSignal): Promise<CachedDraft | null> {
    return load(key, signal)
  }
  save(
    key: string,
    { project: { metadata, files }, record: { owner, name, revision } }: CachedDraft,
    signal?: AbortSignal
  ) {
    return save(key, { ...metadata, owner, name, revision }, files, signal)
  }

  /** Clear data in local storage with given storage key. */
  async clear(key: string) {
    await clear(key)
  }
}

export const localHelpers = new LocalHelpers()

type MetadataEx = Omit<PartialMetadata, 'thumbnail'> &
  CachedDraft['record'] & {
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

async function getMetadataEx(key: string) {
  const metadataEx = await storage.getItem(key)
  if (metadataEx == null) return null
  return metadataEx as MetadataEx
}

async function setMetadataEx(key: string, metadataEx: MetadataEx) {
  await storage.setItem(key, metadataEx)
}

async function removeMetadataEx(key: string) {
  await storage.removeItem(key)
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

async function readFile(key: string, path: string): Promise<File> {
  const rawFile = await storage.getItem(`${key}/${path}`)
  if (rawFile == null) throw new Error('file not found in storage')
  return fromRawFile(rawFile as RawFile)
}

async function writeFile(key: string, path: string, file: File, signal?: AbortSignal) {
  const rawFile = await toRawFile(file, signal)
  await storage.setItem(`${key}/${path}`, rawFile)
}

async function removeFile(key: string, path: string) {
  await storage.removeItem(`${key}/${path}`)
}

async function clear(key: string) {
  const metadataEx = await getMetadataEx(key)
  if (metadataEx == null) return
  await Promise.all([removeMetadataEx(key), ...metadataEx.files.map((path) => removeFile(key, path))])
}

async function load(key: string, signal?: AbortSignal) {
  // TODO: check project owner & name
  const metadataEx = await getMetadataEx(key)
  signal?.throwIfAborted()
  if (metadataEx == null) return null
  const { files: fileList, thumbnail: rawThumbnail, owner, name, revision, ...metadata } = metadataEx
  if (metadata.type == null) metadata.type = ProjectType.Game // Default to Game type for backward compatibility
  if (!isSupportedProjectType(metadata.type)) {
    throw new DefaultException({
      en: `The project type "${metadata.type}" is not supported.`,
      zh: `该项目类型暂不支持：${metadata.type}。`
    })
  }
  const files: Files = {}
  await Promise.all(
    fileList.map(async (path) => {
      files[path] = await readFile(key, path)
      signal?.throwIfAborted()
    })
  )
  let thumbnail: File | null = null
  if (rawThumbnail != null) thumbnail = fromRawFile(rawThumbnail)
  return {
    project: { metadata: projectMetadata(metadata.type, { ...metadata, thumbnail }), files },
    record: { owner, name, revision }
  }
}

async function save(
  key: string,
  { thumbnail, ...metadata }: PartialMetadata & CachedDraft['record'],
  files: Files,
  signal?: AbortSignal
) {
  await clear(key)
  const fileList = Object.keys(files)
  let rawThumbnail: RawFile | null = null
  if (thumbnail != null) rawThumbnail = await toRawFile(thumbnail, signal)
  const metadataEx: MetadataEx = { ...metadata, thumbnail: rawThumbnail, files: fileList }
  await Promise.all([
    setMetadataEx(key, metadataEx),
    ...fileList.map((path) => writeFile(key, path, files[path]!, signal))
  ])
}
