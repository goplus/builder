import { DefaultException } from '@/utils/exception'
import {
  isSupportedProjectType,
  Visibility,
  addProject,
  getProject,
  type ProjectRecordData,
  type UpdateProjectParams,
  updateProject
} from '@/apis/project'
import type { Metadata, PartialMetadata, ProjectSerialized } from '../project'
import { createAIDescriptionFiles, extractAIDescription } from './'
import type { Files } from './file'
import { createFileWithUniversalUrl, getFiles, saveFile, saveFiles } from './cloud/file'

export type PreferPublishedContent = boolean | ((project: ProjectRecordData) => boolean | Promise<boolean>)

/** Helpers for cloud storage of project data. */
export class CloudHelpers {
  load(
    owner: string,
    name: string,
    preferPublishedContent: PreferPublishedContent = false,
    signal?: AbortSignal
  ): Promise<ProjectSerialized<Metadata>> {
    return load(owner, name, preferPublishedContent, signal)
  }
  save({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
    return save(metadata, files, signal)
  }
}

export const cloudHelpers = new CloudHelpers()

async function load(
  owner: string,
  name: string,
  preferPublishedContent: PreferPublishedContent = false,
  signal?: AbortSignal
) {
  let projectData = await getProject(owner, name, signal)
  const shouldPreferPublishedContent =
    typeof preferPublishedContent === 'function' ? await preferPublishedContent(projectData) : preferPublishedContent
  if (shouldPreferPublishedContent) {
    const published = getPublishedContent(projectData)
    if (published != null) {
      projectData = {
        ...projectData,
        thumbnail: published.thumbnail,
        files: published.files
      }
    }
  }
  if (!isSupportedProjectType(projectData.type)) {
    throw new DefaultException({
      en: `The project type "${projectData.type}" is not supported.`,
      zh: `该项目类型暂不支持：${projectData.type}。`
    })
  }
  return parseProjectData(projectData)
}

export function getPublishedContent(project: ProjectRecordData) {
  // "published content" is the latest release of a public project
  if (project.visibility === Visibility.Public && project.latestRelease != null) return project.latestRelease
  return null
}

async function save(metadata: PartialMetadata, files: Files, signal?: AbortSignal) {
  const { owner, name, displayName, id, type, revision } = metadata
  if (owner == null) throw new Error('owner expected')
  if (!name) throw new DefaultException({ en: 'project name not specified', zh: '未指定项目名' })
  if (!displayName) throw new DefaultException({ en: 'project display name not specified', zh: '未指定项目显示名' })
  if (type == null) throw new DefaultException({ en: 'project type not specified', zh: '未指定项目类型' })

  const aiDescriptionFiles = createAIDescriptionFiles(metadata)
  const filesToSave = { ...files, ...aiDescriptionFiles }

  const [{ fileCollection }, thumbnailUniversalUrl] = await Promise.all([
    saveFiles(filesToSave, signal),
    metadata.thumbnail == null ? '' : await saveFile(metadata.thumbnail, { signal })
  ])
  signal?.throwIfAborted()

  const visibility = metadata.visibility ?? Visibility.Private
  const {
    files: _files,
    thumbnail,
    ...savedMetadata
  } = await (id != null
    ? (() => {
        if (revision == null) throw new Error('project revision expected')
        const updateParams: UpdateProjectParams = {
          visibility,
          files: fileCollection,
          displayName,
          description: metadata.description,
          instructions: metadata.instructions,
          extraSettings: metadata.extraSettings,
          thumbnail: thumbnailUniversalUrl,
          expectedRevision: revision
        }
        // Once sent, the update may commit even if this save is superseded.
        return updateProject(owner, name, updateParams)
      })()
    : addProject(
        {
          name,
          displayName,
          visibility,
          thumbnail: thumbnailUniversalUrl,
          files: fileCollection,
          type
        },
        signal
      ))

  const savedProjectMetadata = {
    ...savedMetadata,
    thumbnail: metadata.thumbnail
  }
  return { metadata: savedProjectMetadata, files }
}

async function parseProjectData({
  files: fileCollection,
  thumbnail: thumbnailUniversalUrl,
  ...extra
}: ProjectRecordData) {
  const files = getFiles(fileCollection)
  const thumbnail = thumbnailUniversalUrl === '' ? null : createFileWithUniversalUrl(thumbnailUniversalUrl)
  const { aiDescription, aiDescriptionHash } = await extractAIDescription(files)

  const metadata: Metadata = { ...extra, thumbnail, aiDescription, aiDescriptionHash }
  return { metadata, files }
}
