import { pick } from 'lodash'
import { isSupportedProjectType, ProjectType } from '@/apis/project'
import { DefaultException } from '@/utils/exception'
import { getExtFromMime } from '@/utils/file'
import { stripExt } from '@/utils/path'
import type { PartialMetadata, ProjectSerialized } from '../project'
import { createAIDescriptionFiles, extractAIDescription } from './index'
import { type Files } from './file'
import { addFiles, readConfig, writeConfig, supportingFiles, type ConfigFile } from './source'

export const metadataFileName = 'builder-meta.json'
const thumbnailFileName = 'builder-thumbnail'

function portableFields({
  type,
  displayName,
  description,
  instructions,
  extraSettings
}: PartialMetadata): PartialMetadata {
  const portable = { type, displayName, description, instructions, extraSettings }
  for (const field of Object.keys(portable) as Array<keyof typeof portable>) {
    if (portable[field] === undefined) delete portable[field]
  }
  return portable
}

/** Original portable metadata travels separately from the destination's cloud record. */
export type MetadataSource = {
  config: ConfigFile<PartialMetadata>
  thumbnailPath: string | null
  initial: PartialMetadata
  files: Files
}

/** Split a portable root into project metadata and type-specific content. */
export async function readProjectFiles(input: Files, legacyArchive = false): Promise<ProjectSerialized> {
  const files = { ...input }
  const file = files[metadataFileName]
  delete files[metadataFileName]
  const source = file == null ? null : await readConfig<PartialMetadata>(file)
  const raw = source?.config ?? {}
  const type = raw.type ?? (legacyArchive ? ProjectType.Game : null)
  if (type == null) throw new Error('Missing project type in ' + metadataFileName)
  if (!isSupportedProjectType(type)) {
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
  const metadata = {
    ...portableFields(raw),
    type,
    description: raw.description ?? '',
    instructions: raw.instructions ?? '',
    extraSettings: raw.extraSettings ?? {},
    thumbnail,
    ...ai
  }
  const result: ProjectSerialized = { metadata, files }
  if (source != null && raw.type != null) {
    // Cloud record fields from older archives must be removed even when no portable field changed.
    const initial = {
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
      ...portableFields(metadata),
      displayName: metadata.displayName ?? ''
    }
    result.metadataSource = {
      config: source.bind(initial),
      thumbnailPath,
      initial: { thumbnail, ...ai },
      files: supportingFiles(input, files)
    }
  }
  return result
}

/** Assemble a portable directory or XBP without refreshing screenshots or AI descriptions. */
export function exportProjectFiles({ metadata, files, metadataSource: source }: ProjectSerialized): Files {
  const config = portableFields(metadata)
  if (source != null) config.displayName ??= ''
  const output: Files = { [metadataFileName]: writeConfig(metadataFileName, config, source?.config) }
  if (metadata.thumbnail != null) {
    const ext = getExtFromMime(metadata.thumbnail.type) ?? 'jpg'
    const path =
      source?.initial.thumbnail === metadata.thumbnail && source.thumbnailPath != null
        ? source.thumbnailPath
        : `${thumbnailFileName}.${ext}`
    output[path] = metadata.thumbnail
  }
  const ai = createAIDescriptionFiles(metadata)
  for (const [path, file] of Object.entries(ai)) {
    const key = path.endsWith('.hash') ? 'aiDescriptionHash' : 'aiDescription'
    output[path] = source != null && metadata[key] === source.initial[key] ? source.files[path] : file
  }
  return addFiles(output, files)
}
