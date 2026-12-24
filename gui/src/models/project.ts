import dayjs from 'dayjs'
import { cloneDeep } from 'lodash'
import type { ProjectData, ProjectType } from '@/apis/project'
import type { File, Files } from './common/file'

/** Editable metadata. A snapshot supplies every field so undo can clear absent values. */
export type ProjectMetadata = Pick<
  ProjectData,
  'type' | 'displayName' | 'description' | 'instructions' | 'extraSettings'
> & {
  thumbnail: File | null
  /** Cloud storage and XBP preserve both fields for all project types. */
  aiDescription: string | null
  aiDescriptionHash: string | null
}

export type PartialMetadata = Partial<ProjectMetadata>

/** A project in storage or transit, independent of its cloud location. */
export type ProjectSerialized = {
  metadata: ProjectMetadata
  files: Files
}

export function projectMetadata(type: ProjectType, metadata: PartialMetadata): ProjectMetadata {
  return {
    type,
    displayName: metadata.displayName ?? '',
    description: metadata.description ?? '',
    instructions: metadata.instructions ?? '',
    extraSettings: cloneDeep(metadata.extraSettings ?? {}),
    thumbnail: metadata.thumbnail ?? null,
    aiDescription: metadata.aiDescription || null,
    aiDescriptionHash: metadata.aiDescriptionHash || null
  }
}

export type ProjectExportOptions = {
  updateThumbnail?: boolean
  /** Publication also refreshes a previously generated description when the game changed. */
  ensureAIDescription?: boolean | 'refresh'
}

export interface IProject {
  readonly type: ProjectType

  /** Current project metadata. */
  readonly metadata: Readonly<PartialMetadata>

  /** Set metadata fields of the project. */
  setMetadata(metadata: PartialMetadata): void

  /** Synchronous editable state, stable until the project changes. */
  snapshot(): ProjectSerialized

  /** Load project content from files. */
  loadFiles(files: Files, signal?: AbortSignal): Promise<void>

  /** Memoized content files, including any embedded project in its portable layout. */
  exportFiles(): Files

  /** Load a stored project or an editable snapshot. */
  load(serialized: ProjectSerialized, signal?: AbortSignal): Promise<void>

  /** Prepare a copy for storage. The active editor serializes this with its edits. */
  export(signal?: AbortSignal, options?: ProjectExportOptions): Promise<ProjectSerialized>
}

/** Capture the current state without sharing mutable settings with the editor. */
export function serializeProject(project: IProject): ProjectSerialized {
  const metadata = projectMetadata(project.type, project.metadata)
  return { metadata, files: project.exportFiles() }
}

/** Keep live model instances intact for a metadata-only undo. */
export async function restoreSnapshot(project: IProject, snapshot: ProjectSerialized) {
  const current = project.snapshot()
  if (current === snapshot) return
  const metadata = projectMetadata(snapshot.metadata.type, snapshot.metadata)
  if (current.files === snapshot.files) project.setMetadata(metadata)
  else await project.load({ ...snapshot, metadata })
}

/** Creates a semver release name for a user-initiated publication. */
export function generateReleaseName() {
  const timeStr = dayjs().tz('UTC').format('YYYYMMDDHHmmss')
  const build = `${timeStr}.${Math.random().toString(16).slice(2, 8)}`
  return `v0.0.0+${build}`
}
