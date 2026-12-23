import { z } from 'zod'

import { UniversalUrlScheme } from '@/utils/universal-url'
import type { UniversalUrl } from '@/apis/common'
import { createFileWithUniversalUrl, getFiles, saveFile, saveFiles } from '@/models/common/cloud'
import { ProjectType, type ProjectData } from '@/apis/project'
import type { ProjectSerialized, Metadata } from '@/models/project'
import { fromConfig, toText } from '@/models/common/file'

/**
 * Schema of the universal URL of a Project Snapshot.
 * Only Kodo URLs are accepted, so Feedback always refers to a Project Snapshot saved in Builder's storage.
 */
export const projectSnapshotUrlSchema = z.string().startsWith(`${UniversalUrlScheme.Kodo}://`)

type ProjectSnapshot = ProjectSerialized<Pick<Metadata, 'type'>>
type ProjectSnapshotData = Pick<ProjectData, 'type' | 'files'>

const projectSnapshotFileName = 'project-snapshot.json'

/** Saves project files as a Project Snapshot in Kodo. */
export async function saveProjectSnapshot(
  { metadata, files }: ProjectSnapshot,
  signal?: AbortSignal
): Promise<UniversalUrl> {
  const { fileCollection } = await saveFiles(files, signal)
  const snapshot: ProjectSnapshotData = { type: metadata.type, files: fileCollection }
  return saveFile(fromConfig(projectSnapshotFileName, snapshot), { signal, inlineable: false })
}

/** Loads the project files saved in a Project Snapshot. */
export async function loadProjectSnapshot(url: UniversalUrl, signal?: AbortSignal): Promise<ProjectSnapshot> {
  const text = await toText(createFileWithUniversalUrl(url, projectSnapshotFileName), signal)
  const snapshot: ProjectSnapshotData = JSON.parse(text)
  // Snapshots predating lesson support only contain Game files.
  const type = z.nativeEnum(ProjectType).default(ProjectType.Game).parse(snapshot.type)
  return { metadata: { type }, files: getFiles(snapshot.files) }
}
