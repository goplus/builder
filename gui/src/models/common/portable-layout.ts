import { isEqual, pick } from 'lodash'
import { stripExt } from '@/utils/path'
import { getExtFromMime } from '@/utils/file'
import { DefaultException } from '@/utils/exception'
import { isSupportedProjectType, type ProjectType } from '@/apis/project'
import { defaultProjectMetadata, type ProjectMetadata, type ProjectSerialized } from '../project'
import type { Files } from './file'
import { addFiles, readConfig, writeConfig, type ConfigFile } from './source'
import { aiDescriptionFileName, aiDescriptionHashFileName, createAIDescriptionFiles, extractAIDescription } from './'

export const metadataFileName = 'builder-meta.json'
export const thumbnailFileName = 'builder-thumbnail'

// The type identifies how to load the content, and its display fields and settings travel with it.
// Cloud identity, revision, visibility, and release state belong to the destination project.
const portableFields = ['type', 'displayName', 'description', 'instructions', 'extraSettings'] as const

/** Original portable files for an XBP or embedded game. They never supply cloud identity. */
export type MetadataSource = {
  config: ConfigFile<Partial<ProjectMetadata>> | null
  thumbnailPath: string | null
  initial: Pick<ProjectMetadata, 'thumbnail' | 'aiDescription' | 'aiDescriptionHash'>
  aiFiles: Files
}

/** Older XBP archives and embedded games may omit the project type. */
export async function fromPortableLayout(input: Files, fallbackType?: ProjectType): Promise<ProjectSerialized> {
  const files = { ...input }
  const file = files[metadataFileName]
  delete files[metadataFileName]
  const source = file == null ? null : await readConfig<Partial<ProjectMetadata>>(file)
  const raw = source?.config ?? {}
  const metadata = pick(raw, portableFields)
  for (const field of portableFields) {
    if (metadata[field] == null) delete metadata[field]
  }
  // An empty title is equivalent to an omitted one. An XBP can then keep the destination title.
  if (metadata.displayName === '') delete metadata.displayName
  const type = metadata.type ?? fallbackType
  if (type == null || !isSupportedProjectType(type)) {
    throw new DefaultException({
      en: `The project type "${type}" is not supported.`,
      zh: `该项目类型暂不支持：${type}。`
    })
  }
  const thumbnails = Object.keys(files).filter((path) => stripExt(path) === thumbnailFileName)
  if (thumbnails.length > 1) throw new Error('Multiple project thumbnails')
  const thumbnailPath = thumbnails[0] ?? null
  const thumbnail = thumbnailPath == null ? null : files[thumbnailPath] ?? null
  if (thumbnailPath != null) delete files[thumbnailPath]
  const ai = await extractAIDescription(files)
  const initial = { ...defaultProjectMetadata, ...metadata, type, thumbnail, ...ai }
  // Exclude cloud fields from older archives even when no portable field changed.
  const config =
    source?.bind({
      ...pick(raw, [
        'owner',
        'name',
        'id',
        'revision',
        'visibility',
        'createdAt',
        'updatedAt',
        'remixedFrom',
        'latestRelease',
        'releaseCount',
        'likeCount',
        'viewCount',
        'remixCount',
        'files',
        'thumbnail',
        'aiDescription',
        'aiDescriptionHash'
      ]),
      ...pick(initial, portableFields)
    }) ?? null
  return {
    metadata: initial,
    files,
    metadataSource: {
      config,
      thumbnailPath,
      initial: { thumbnail, ...ai },
      aiFiles: pick(input, [aiDescriptionFileName, aiDescriptionHashFileName])
    }
  }
}

/** Encode one project root, without reading any file bytes. */
export function toPortableLayout({ metadata, files, metadataSource: source }: ProjectSerialized): Files {
  const config = pick(metadata, portableFields)
  const output = createAIDescriptionFiles(metadata)
  // Keep a legacy embedded game without a metadata file until a field needs to be stored.
  if (source == null || source.config != null || !isEqual(config, pick(defaultProjectMetadata, portableFields))) {
    output[metadataFileName] = writeConfig<Partial<ProjectMetadata>>(metadataFileName, config, source?.config)
  }
  if (metadata.thumbnail != null) {
    const path = thumbnailPathFor(metadata.thumbnail, source)
    output[path] = metadata.thumbnail
  }
  if (source != null) {
    for (const [path, file] of Object.entries(source.aiFiles)) {
      const key = path === aiDescriptionHashFileName ? 'aiDescriptionHash' : 'aiDescription'
      if (metadata[key] === source.initial[key]) output[path] = file
    }
  }
  return addFiles(output, files)
}

export function thumbnailPathFor(thumbnail: NonNullable<ProjectMetadata['thumbnail']>, source?: MetadataSource) {
  if (source?.initial.thumbnail === thumbnail && source.thumbnailPath) return source.thumbnailPath
  return thumbnailFileName + '.' + (getExtFromMime(thumbnail.type) ?? 'jpg')
}
