/** Portable Layout shared by XBP archives and local project directories. */
import { stripExt } from '@/utils/path'
import { getExtFromMime } from '@/utils/file'
import { DefaultException } from '@/utils/exception'
import { isSupportedProjectType, ProjectType } from '@/apis/project'
import { fromConfig, toConfig, type File, type Files } from './file'
import type { PartialMetadata } from '../project'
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

/** Read the portable metadata file alone, for example when choosing an editor. */
export async function readPortableMetadata(meta?: File, fallbackType?: ProjectType) {
  const config = meta ? ((await toConfig(meta)) as PartialMetadata | null) : null
  const metadata = pickPortableMetadata(config ?? {})
  const type = metadata.type ?? fallbackType
  if (type == null || !isSupportedProjectType(type)) {
    throw new DefaultException({
      en: `The project type "${type}" is not supported.`,
      zh: `该项目类型暂不支持：${type}。`
    })
  }
  return { ...metadata, type }
}

/** Decode portable files. Legacy archives and embedded games may omit the project type. */
export async function readPortableProject(input: Files, fallbackType?: ProjectType) {
  const files = { ...input }
  const metadata = await readPortableMetadata(files[metadataFileName], fallbackType)
  delete files[metadataFileName]
  let thumbnail: File | undefined
  for (const path of Object.keys(files)) {
    if (stripExt(path) !== thumbnailFileName) continue
    thumbnail = files[path]
    delete files[path]
  }
  return {
    metadata: {
      ...metadata,
      description: metadata.description ?? '',
      instructions: metadata.instructions ?? '',
      extraSettings: metadata.extraSettings ?? {},
      thumbnail: thumbnail ?? null,
      ...(await extractAIDescription(files))
    },
    files
  }
}

/** Assemble the portable metadata and project content without performing I/O. */
export function writePortableProject(metadata: PartialMetadata, files: Files): Files {
  const layout: Files = { [metadataFileName]: fromConfig(metadataFileName, pickPortableMetadata(metadata)) }
  if (metadata.thumbnail != null) {
    const ext = getExtFromMime(metadata.thumbnail.type) ?? 'jpg'
    layout[`${thumbnailFileName}.${ext}`] = metadata.thumbnail
  }
  return { ...layout, ...createAIDescriptionFiles(metadata), ...files }
}
