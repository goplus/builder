import { computed, reactive, toRaw } from 'vue'
import { Disposable } from '@/utils/disposable'
import { type ProjectExtraSettings, ProjectType } from '@/apis/project'
import { FS, FSScope, type IFS, type FileEntry, fixedFile } from './common/fs'
import { aiDescriptionFileName, aiDescriptionHashFileName } from './common'
import { metadataFileName, thumbnailPathFor, toPortableLayout, type MetadataSource } from './common/portable-layout'
import type { File, Files } from './common/file'

/**
 * Editable metadata. A snapshot supplies every field so undo can clear absent values.
 * Cloud storage and XBP preserve the AI description and its hash for all project types.
 */
export type ProjectMetadata = {
  /** Project kind, fixed for the lifetime of the model. */
  type: ProjectType
  /** Title shown to users. Changing it leaves the cloud URL unchanged. */
  displayName: string
  /** Author's introduction to the project. */
  description: string
  /** Author's instructions for using or playing the project. */
  instructions: string
  /** Settings such as art style and perspective. Snapshots share this value, so replace it as a whole. */
  extraSettings: ProjectExtraSettings
  /** Project cover image, or null when no cover is available. */
  thumbnail: File | null
  /** Game description used by AI Interaction. An empty string means no description is available. */
  aiDescription: string
  /** Hash of the game files used to generate aiDescription. Restore both fields together. */
  aiDescriptionHash: string
}

/**
 * The complete editable snapshot shared by history, change tracking and storage.
 * Cloud identity, revision and release state stay with the storage record.
 */
export type ProjectSerialized = {
  metadata: ProjectMetadata
  files: Files
  /** Retain the original portable files across edits and history, outside cloud metadata. */
  metadataSource?: MetadataSource
}

export const defaultProjectMetadata: Readonly<ProjectMetadata> = {
  type: ProjectType.Game,
  displayName: '',
  description: '',
  instructions: '',
  extraSettings: {},
  thumbnail: null,
  aiDescription: '',
  aiDescriptionHash: ''
}

/** Stable across renames and revisions of the same cloud project. */
export function cloudKey(id: string) {
  return `project:${id}`
}

/**
 * One project model, usable without an editor or storage. An embedded game is a project too.
 * During editing the caller holds the session lock for mutations and consistent reads.
 * Model methods must not acquire it themselves, including when loading an embedded project.
 */
export interface IProject {
  /**
   * Identifies the project to features that keep data for it, such as runstate.
   * Null when no stable identity is available. Loading a snapshot never changes this key.
   */
  readonly key: string | null
  readonly type: ProjectType

  readonly displayName: string
  setDisplayName(displayName: string): void

  readonly description: string
  setDescription(description: string): void

  readonly instructions: string
  setInstructions(instructions: string): void

  readonly extraSettings: ProjectExtraSettings
  setExtraSettings(settings: ProjectExtraSettings): void

  readonly thumbnail: File | null
  setThumbnail(thumbnail: File | null): void

  readonly aiDescription: string
  readonly aiDescriptionHash: string
  setAIDescription(description: string, hash: string): void

  /**
   * Read current data synchronously, without preparing assets or waiting for edits.
   * Treat the result as immutable. History and dirty tracking compare snapshots by reference,
   * so keep the same reference until metadata or files change. Metadata-only changes
   * must preserve the files reference for consumers that watch just the content.
   */
  export(): ProjectSerialized

  /** Load a stored project or an editable snapshot. */
  load(serialized: ProjectSerialized, signal?: AbortSignal): Promise<void>
}

/** Common editable fields and snapshot lifecycle. Subclasses own their file format. */
export abstract class Project extends Disposable implements IProject {
  abstract readonly type: ProjectType

  /** Title shown to users, independent of the cloud path. */
  displayName = defaultProjectMetadata.displayName
  setDisplayName(displayName: string) {
    this.displayName = displayName
  }

  /** Author's introduction to the project. */
  description = defaultProjectMetadata.description
  setDescription(description: string) {
    this.description = description
  }

  /** Author's instructions for using or playing the project. */
  instructions = defaultProjectMetadata.instructions
  setInstructions(instructions: string) {
    this.instructions = instructions
  }

  /** Snapshots share these settings. Always replace the whole value. */
  extraSettings = defaultProjectMetadata.extraSettings
  setExtraSettings(settings: ProjectExtraSettings) {
    this.extraSettings = settings
  }

  /** Cover image. During editing it may lag behind the game content. */
  thumbnail = defaultProjectMetadata.thumbnail
  setThumbnail(thumbnail: File | null) {
    if (thumbnail == null) {
      this.cover?.release()
      this.cover = null
    } else {
      const path = thumbnailPathFor(thumbnail, this.metadataSource)
      if (this.cover) this.cover.moveTo(path).setSource(thumbnail)
      else this.cover = fixedFile(this.metaScope, path, thumbnail, false)
    }
    this.thumbnail = thumbnail
  }

  /** Generated description and the hash of its input files change together. */
  aiDescription = defaultProjectMetadata.aiDescription
  aiDescriptionHash = defaultProjectMetadata.aiDescriptionHash
  setAIDescription(description: string, hash: string) {
    this.aiDescription = description
    this.aiDescriptionHash = hash
  }

  private metadataSource?: MetadataSource
  readonly export: () => ProjectSerialized

  /** Live portable root shared with child models and embedded projects. */
  readonly scope: FSScope
  private metaScope!: FSScope
  private cover: FileEntry | null = null

  protected constructor(
    fs: IFS,
    readonly key: string | null = null
  ) {
    super()
    this.scope = new FSScope(fs)
    this.addDisposer(() => this.scope.dispose())
    this.bindMetadata()
    this.export = this.createExport()
  }

  private bindMetadata() {
    const project = reactive(this) as this
    this.metaScope = new FSScope(this.scope)
    this.cover = null
    const layout = computed(() =>
      toPortableLayout({ metadata: project.snapshotMetadata(), metadataSource: project.metadataSource, files: {} })
    )
    for (const path of [metadataFileName, aiDescriptionFileName, aiDescriptionHashFileName]) {
      fixedFile(this.metaScope, path, () => layout.value[path], false)
    }
  }

  protected resetFiles(files: Files | FSScope) {
    FS.replace(this.scope, files)
    this.bindMetadata()
  }

  private snapshotMetadata(): ProjectMetadata {
    return {
      type: this.type,
      displayName: this.displayName,
      description: this.description,
      instructions: this.instructions,
      thumbnail: this.thumbnail,
      extraSettings: toRaw(this.extraSettings),
      aiDescription: this.aiDescription,
      aiDescriptionHash: this.aiDescriptionHash
    }
  }

  /** Cache each export independently, sharing the same metadata rules. */
  protected createExport(exclude?: (owner: FSScope) => boolean, prepare?: (files: Files) => Files) {
    const project = reactive(this) as this
    // Cache files independently so metadata edits keep the same file references.
    const files = computed<Files>((previous) => {
      const current = project.exportFiles(exclude)
      if (
        previous &&
        Object.keys(previous).length === Object.keys(current).length &&
        Object.keys(current).every((path) => previous[path] === current[path])
      )
        return previous
      return current
    })
    const prepared = prepare ? computed(() => prepare({ ...files.value })) : files
    const snapshot = computed<ProjectSerialized>(() => ({
      metadata: project.snapshotMetadata(),
      metadataSource: project.metadataSource,
      files: prepared.value
    }))
    return () => snapshot.value
  }

  async load({ metadata, files, metadataSource }: ProjectSerialized, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (metadata.type !== this.type) throw new Error(`Expected ${this.type} project, received ${metadata.type}`)
    // A metadata-only undo must preserve live sprites, media and editor selections.
    if (!this.metaScope.hasEntries || files !== this.export().files) await this.loadFiles(files, signal)
    this.metadataSource = metadataSource
    this.setDisplayName(metadata.displayName)
    this.setDescription(metadata.description)
    this.setInstructions(metadata.instructions)
    this.setThumbnail(metadata.thumbnail)
    this.setExtraSettings(metadata.extraSettings)
    this.setAIDescription(metadata.aiDescription, metadata.aiDescriptionHash)
  }

  protected exportFiles(exclude?: (owner: FSScope) => boolean): Files {
    return this.scope.toFiles((owner) => owner === this.metaScope || !!exclude?.(owner))
  }
  protected abstract loadFiles(files: Files, signal?: AbortSignal): Promise<void>
}
