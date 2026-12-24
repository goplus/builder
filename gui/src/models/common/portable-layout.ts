import { stripExt } from '@/utils/path'
import { getExtFromMime } from '@/utils/file'
import { DefaultException } from '@/utils/exception'
import { isSupportedProjectType, type ProjectType } from '@/apis/project'
import { projectMetadata, type PartialMetadata, type ProjectSerialized } from '../project'
import { fromConfig, toConfig, type File, type Files } from './file'
import { createAIDescriptionFiles, extractAIDescription } from './'

export const metadataFileName = 'builder-meta.json'
const thumbnailFileName = 'builder-thumbnail'

// The type identifies how to load the content, and its display fields and settings travel with it.
// Cloud identity, revision, visibility, and release state belong to the destination project.
function pickPortableMetadata({ type, displayName, description, instructions, extraSettings }: PartialMetadata) {
  const portable = { type, displayName, description, instructions, extraSettings }
  for (const field of Object.keys(portable) as Array<keyof typeof portable>) {
    if (portable[field] === undefined) delete portable[field]
  }
  return portable
}

/** Read the metadata file alone, for example when selecting an editor. */
export async function readPortableMetadata(file?: File, fallbackType?: ProjectType) {
  const config = file == null ? null : ((await toConfig(file)) as PartialMetadata | null)
  const metadata = pickPortableMetadata(config ?? {})
  // An empty title is equivalent to an omitted one. An XBP can then keep the destination title.
  if (metadata.displayName === '') delete metadata.displayName
  const type = metadata.type ?? fallbackType
  if (type == null || !isSupportedProjectType(type)) {
    throw new DefaultException({
      en: `The project type "${type}" is not supported.`,
      zh: `该项目类型暂不支持：${type}。`
    })
  }
  return { ...metadata, type }
}

/** Older XBP archives and embedded games may omit the project type. */
export async function readPortableProject(input: Files, fallbackType?: ProjectType) {
  const files = { ...input }
  const metadata = await readPortableMetadata(files[metadataFileName], fallbackType)
  delete files[metadataFileName]
  let thumbnail: File | null = null
  for (const [path, file] of Object.entries(files)) {
    if (stripExt(path) !== thumbnailFileName) continue
    thumbnail = file ?? null
    delete files[path]
  }
  return {
    metadata: projectMetadata(metadata.type, { ...metadata, thumbnail, ...(await extractAIDescription(files)) }),
    files
  }
}

/** Encode one project root, without reading any file bytes. */
export function writePortableProject({ metadata, files }: ProjectSerialized): Files {
  const layout: Files = {
    ...files,
    [metadataFileName]: fromConfig(metadataFileName, pickPortableMetadata(metadata)),
    ...createAIDescriptionFiles(metadata)
  }
  if (metadata.thumbnail != null) {
    const ext = getExtFromMime(metadata.thumbnail.type) ?? 'jpg'
    layout[`${thumbnailFileName}.${ext}`] = metadata.thumbnail
  }
  return layout
}
