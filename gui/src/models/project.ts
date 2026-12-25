import dayjs from 'dayjs'
import type { Prettify } from '@/utils/types'
import type Mutex from '@/utils/mutex'
import type { ProjectData, ProjectType } from '@/apis/project'
import type { File, Files } from './common/file'

export type Metadata = Prettify<
  Omit<ProjectData, 'latestRelease' | 'files' | 'thumbnail'> & {
    thumbnail: File | null
    // Cloud storage and XBP preserve the description and hash for any project type when present.
    // TODO: Consider relocating them from project metadata (to project files?) if they are not applicable to other project types.
    // Refer to https://github.com/goplus/builder/pull/1932#discussion_r2266234375 before implementing this change.
    /** AI description of the project. GameProject generates it from game content. */
    aiDescription: string | null
    /** Hash of the project files used by GameProject to decide whether to regenerate the description. */
    aiDescriptionHash: string | null
  }
>

export type PartialMetadata = Partial<Metadata>

export type ProjectSerialized<M extends PartialMetadata = PartialMetadata> = {
  metadata: M
  files: Files
}

/** Optional work performed when exporting a game. Both options default to true. */
export type ProjectExportOptions = {
  /** Finish any pending thumbnail update before exporting. */
  updateThumbnail?: boolean
  /** Generate a missing AI description if the game uses AI interaction. */
  ensureAIDescription?: boolean
}

export interface IProject {
  readonly type: ProjectType

  /**
   * Mutex for transaction operations on the project.
   * Use this to ensure transactional operations atomicity.
   *
   * For example, when a project is processing time-cost changes (e.g., loading from a xbp file),
   * we want to ensure that the project is not saved in the middle of loading, which may cause incomplete
   * or corrupted content to be saved. By acquiring the mutex during loading, we can prevent saving until loading is complete.
   */
  mutex: Mutex

  /** Username of the project owner. */
  owner?: string

  /** Name of the project. */
  name?: string

  /** Cloud revision the project state is based on, if available. */
  readonly revision?: number

  /** Current project metadata. */
  readonly metadata: Readonly<PartialMetadata>

  /** Set metadata fields of the project. */
  setMetadata(metadata: PartialMetadata): void

  /** Load project content from files. */
  loadFiles(files: Files, signal?: AbortSignal): Promise<void>

  /**
   * Export project content to files.
   *
   * The result is expected to be memoized and will only be re-computed when the project content changes.
   * By observing the result of this method, the caller can be notified when the project content is updated.
   *
   * NOTE: This method may return intermediate results during transactional edits.
   *
   * TODO:
   * - Consider migrating most callers of this method to alternative methods that ensure atomicity.
   * - The implementation of this method may introduce additional complexity and potential bugs; we may need to remove or redesign it in the future.
   */
  exportFiles(): Files

  /**
   * Load project from metadata and files.
   *
   * Typically done in two steps: 1) set metadata via `setMetadata`, 2) load project content via `loadFiles`.
   * Implementations may combine them to ensure transactional loading, control ordering, or perform
   * additional work before, during, or after loading.
   */
  load(serialized: ProjectSerialized, signal?: AbortSignal): Promise<void>

  /**
   * Export project to metadata and files for saving.
   *
   * Typically done in two steps: 1) collect metadata, 2) export project content via `exportFiles`.
   * Implementations may combine them to ensure transactional exporting, control ordering, or perform
   * additional work before, during, or after exporting.
   */
  export(signal?: AbortSignal, options?: ProjectExportOptions): Promise<ProjectSerialized>
}

/** Creates a semver release name for a user-initiated publication. */
export function generateReleaseName() {
  const timeStr = dayjs().tz('UTC').format('YYYYMMDDHHmmss')
  const build = `${timeStr}.${Math.random().toString(16).slice(2, 8)}`
  return `v0.0.0+${build}`
}
